from __future__ import annotations

import json
from typing import Optional

from app.api.v1.features import require_feature
from app.core import plans as _P
from app.core.auth import (
    ALL_SCHOOL_PERMS,
    codes_from_legacy,
    hash_password,
    legacy_from_codes,
    require_admin_perm,
    require_school_perm,
    school_staff_access,
)
from app.core.staff_vocab import CODE_CATALOG
from app.db.database import get_db
from app.models.auth_models import AuthUser, Role, RolePermission
from app.models.models import AdminTeamMember, School, SchoolStaffMember
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

router = APIRouter(tags=["School Staff & Roles"])

# Legacy flags only (tenant scope) — what the sidebar/nav gating reads.
LEGACY_KEYS = tuple(ALL_SCHOOL_PERMS)


def _vocab(db: Session, school: Optional[School]) -> dict:
    """Category-scoped staff vocabulary: roles + permission wording."""
    from app.core.catalog import staff_vocab

    return staff_vocab(db, (school.business_category if school else None) or "school")


def _permission_rows(vocab: dict) -> list[dict]:
    rows = []
    for code, module, label, group in CODE_CATALOG:
        meta = vocab["permissions"].get(code)
        if not meta:
            continue
        rows.append({
            "code": code,
            "module": module,
            "label": meta.get("label") or label,
            "group": meta.get("group") or group,
        })
    return rows


def _seat_guard(db: Session, school: School) -> None:
    """Block a new staff login when the plan's `staff_seats` is exhausted.

    Seats are an inventory limit (live count), not a per-period meter, so the
    count is passed in rather than consumed.
    """
    from app.core import plans as P

    seats = (
        db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.school_id == school.id, SchoolStaffMember.is_active.is_(True))
        .count()
    )
    # The account owner occupies the first seat, so `staff_seats: 1` means
    # "single user" — no additional staff logins can be created.
    used = 1 + seats
    snap = P.quota_snapshot(db, school.id, "staff_seat", used)
    if not snap["assigned"]:
        raise HTTPException(
            status_code=402,
            detail={"code": "entitlement", "message": "No plan is assigned to this account. Ask the platform team to assign a plan."},
        )
    if not snap["allowed"]:
        raise HTTPException(
            status_code=402,
            detail={
                "code": "entitlement",
                "message": f"Staff seat limit reached ({snap['used']}/{snap['limit']}). Upgrade the plan to add more staff.",
                "limit": snap["limit"],
                "used": snap["used"],
            },
        )


def _detach_auth_user(db: Session, email: str) -> None:
    """Disable the identity record when a staff account is deleted."""
    user = db.query(AuthUser).filter(AuthUser.email == (email or "").strip().lower()).first()
    if user:
        user.is_active = False
        user.staff_member_id = None


def _revive_auth_user(db: Session, email: str, staff_id: int) -> None:
    """Re-inviting or re-activating a staff member clears the old disable flag."""
    user = db.query(AuthUser).filter(AuthUser.email == (email or "").strip().lower()).first()
    if not user:
        return
    user.is_active = True
    user.staff_member_id = staff_id


def _out(db: Session, m: SchoolStaffMember, school: Optional[School] = None) -> dict:
    access = school_staff_access(db, m)
    role = db.query(Role).filter(Role.id == m.role_id).first() if getattr(m, "role_id", None) else None
    return {
        "id": m.id,
        "school_id": m.school_id,
        "school_name": school.school_name if school else "",
        "name": m.name,
        "email": m.email,
        "phone": m.phone or "",
        "role_label": m.role_label or "",
        "role_id": m.role_id,
        "role_key": role.slug if role else (m.role_label or ""),
        "role_name": role.name if role else (m.role_label or ""),
        "subject": m.subject or "",
        "permissions": access["permissions"],
        "permission_codes": access["codes"],
        "is_active": bool(m.is_active),
        "created_by": m.created_by or "",
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


class StaffIn(BaseModel):
    school_id: Optional[int] = None
    name: str
    email: str
    password: Optional[str] = None
    phone: Optional[str] = ""
    role_label: str = ""
    role_id: Optional[int] = None
    # Alternate name for `role_label`: the essential-role card key
    # (`website_editor` / `notice_publisher` / `enquiry_desk` / `team_admin`).
    staff_type: Optional[str] = None
    subject: Optional[str] = ""
    permissions: Optional[dict] = None
    permission_codes: Optional[list[str]] = None
    is_active: Optional[bool] = True


class StaffUpdateIn(BaseModel):
    school_id: Optional[int] = None
    name: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    phone: Optional[str] = None
    role_label: Optional[str] = None
    role_id: Optional[int] = None
    staff_type: Optional[str] = None
    subject: Optional[str] = None
    permissions: Optional[dict] = None
    permission_codes: Optional[list[str]] = None
    is_active: Optional[bool] = None


class BulkStaffRow(BaseModel):
    name: str
    email: str
    password: Optional[str] = None
    phone: Optional[str] = ""
    subject: Optional[str] = ""


class StaffBulkIn(BaseModel):
    school_id: int
    role_label: str = ""
    role_id: Optional[int] = None
    permissions: Optional[dict] = None
    permission_codes: Optional[list[str]] = None
    is_active: bool = True
    default_password: Optional[str] = "eduvault123"
    members: list[BulkStaffRow] = []


def _clean_role(role: Optional[str], vocab: dict) -> str:
    """Validate against the category's role presets; never a hardcoded name."""
    keys = {row["key"] for row in vocab["roles"]}
    key = (role or "").strip().lower()
    if key in keys:
        return key
    return vocab["default_role"] or (sorted(keys)[0] if keys else "member")


def _tenant_role_scope(school_id: int):
    """Roles a tenant may see/bind: tenant-facing system roles + its own custom roles.

    Platform roles (e.g. Platform Owner) are never exposed or assignable here.
    """
    return or_(
        and_(Role.is_system.is_(True), Role.slug.notlike("platform_%")),
        Role.school_id == school_id,
    )


def _tenant_role_rows(db: Session, school_id: int, vocab: dict) -> list[Role]:
    """System roles only where the category declares that role key; custom roles always."""
    preset_keys = {row["key"] for row in vocab["roles"]}
    rows = (
        db.query(Role)
        .filter(_tenant_role_scope(school_id))
        .order_by(Role.is_system.desc(), Role.name)
        .all()
    )
    return [r for r in rows if (not r.is_system) or (r.slug in preset_keys)]


def _tenant_role(db: Session, school: School, role_id: Optional[int]) -> Optional[Role]:
    """A role may be a system role or one owned by *this* tenant — never another."""
    if not role_id:
        return None
    role = (
        db.query(Role)
        .filter(Role.id == int(role_id), _tenant_role_scope(school.id))
        .first()
    )
    if not role:
        raise HTTPException(status_code=400, detail="Role not found for this client.")
    return role


def _resolve_access(
    db: Session,
    school: School,
    vocab: dict,
    *,
    role_id: Optional[int] = None,
    role_label: Optional[str] = None,
    staff_type: Optional[str] = None,
    permission_codes: Optional[list] = None,
    permissions: Optional[dict] = None,
) -> tuple[Optional[int], str, list[str], str]:
    """One place that decides a staff member's codes and derived legacy flags.

    Returns (role_id, role_key, codes, permissions_json).
    """
    role = _tenant_role(db, school, role_id)
    allowed = set(vocab["codes"])
    if role is not None:
        role_key = None  # bound role's name wins at render time
    else:
        # A card picked in the UI arrives as `staff_type`; `role_label` stays
        # supported for older clients and for the bulk importer.
        role_key = _clean_role(staff_type or role_label, vocab)
    codes = set(_role_codes(db, role.id)) if role else set()
    if permission_codes is not None:
        codes |= {str(c) for c in permission_codes}
    elif permissions is not None:
        codes |= codes_from_legacy({k: bool(v) for k, v in permissions.items()})
    elif role is None:
        preset = next((r for r in vocab["roles"] if r["key"] == role_key), None)
        codes |= set((preset or {}).get("permissions") or [])
    unknown = sorted(c for c in codes if c not in allowed)
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"Permission not available for this business category: {', '.join(unknown[:6])}",
        )
    legacy = legacy_from_codes(codes)
    perms_json = json.dumps({k: legacy.get(k, False) for k in LEGACY_KEYS})
    return (role.id if role else None), role_key, sorted(codes), perms_json


def _apply_access(db: Session, school: School, row: SchoolStaffMember, vocab: dict, **kwargs) -> None:
    role_id, role_key, codes, perms_json = _resolve_access(db, school, vocab, **kwargs)
    row.role_id = role_id
    row.role_label = role_key or (row.role_label or vocab["default_role"])
    row.permission_codes_json = json.dumps(codes)
    row.permissions_json = perms_json


def _ensure_email_free(db: Session, email: str, ignore_id: Optional[int] = None) -> None:
    if db.query(SchoolStaffMember).filter(SchoolStaffMember.email == email).first() and not (
        ignore_id
        and db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.email == email, SchoolStaffMember.id == ignore_id)
        .first()
    ):
        raise HTTPException(status_code=409, detail="This email is already registered for staff.")
    if db.query(School).filter(School.email == email).first():
        raise HTTPException(status_code=409, detail="This email belongs to a school account.")
    if db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first():
        raise HTTPException(status_code=409, detail="This email belongs to a Super Admin team member.")


# ── School-side staff management (owner or manage_staff) ────────────────────
@router.get("/staff", dependencies=[Depends(require_feature("staff"))])
def school_list_staff(
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    vocab = _vocab(db, school)
    rows = (
        db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.school_id == school.id)
        .order_by(SchoolStaffMember.created_at.desc())
        .all()
    )
    roles = [
        {
            "id": r.id,
            "slug": r.slug,
            "name": r.name,
            "school_id": r.school_id,
            "is_system": bool(r.is_system),
            "permissions": _role_codes(db, r.id),
        }
        for r in _tenant_role_rows(db, school.id, vocab)
    ]
    return {
        "items": [_out(db, r) for r in rows],
        "roles": roles,
        "permissions": _permission_rows(vocab),
        "role_field_label": vocab["role_field_label"],
        "default_role": vocab["default_role"],
        "role_defs": vocab["roles"],
        "minimum_roles": vocab.get("minimum_roles") or [r for r in vocab["roles"] if r.get("tier") == "essential"],
        "presets": {r["key"]: r["permissions"] for r in vocab["roles"]},
        "perms": list(vocab["codes"]),
    }


@router.post("/staff", dependencies=[Depends(require_feature("staff"))])
def school_create_staff(
    body: StaffIn,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    name = (body.name or "").strip()[:140]
    email = (body.email or "").strip().lower()[:160]
    if not name or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid name and email are required.")
    if len(body.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    _ensure_email_free(db, email)
    _seat_guard(db, school)

    vocab = _vocab(db, school)
    row = SchoolStaffMember(
        school_id=school.id,
        name=name,
        email=email,
        phone=(body.phone or "").strip()[:40],
        password_hash=hash_password(body.password),
        subject=(body.subject or "").strip()[:80],
        is_active=bool(body.is_active if body.is_active is not None else True),
        created_by="school",
    )
    _apply_access(
        db, school, row, vocab,
        role_id=body.role_id,
        role_label=body.role_label,
        staff_type=body.staff_type,
        permission_codes=body.permission_codes,
        permissions=body.permissions,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    _revive_auth_user(db, row.email, row.id)
    db.commit()
    return _out(db, row, school)


@router.put("/staff/{staff_id}", dependencies=[Depends(require_feature("staff"))])
def school_update_staff(
    staff_id: int,
    body: StaffUpdateIn,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    row = (
        db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.id == staff_id, SchoolStaffMember.school_id == school.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Staff member not found.")
    if body.name and body.name.strip():
        row.name = body.name.strip()[:140]
    if body.email and body.email.strip().lower() != row.email:
        email = body.email.strip().lower()[:160]
        if "@" not in email:
            raise HTTPException(status_code=400, detail="Valid email is required.")
        _ensure_email_free(db, email, row.id)
        row.email = email
    if body.phone is not None:
        row.phone = (body.phone or "").strip()[:40]
    if body.subject is not None:
        row.subject = (body.subject or "").strip()[:80]
    vocab = _vocab(db, school)
    if (
        body.role_label is not None
        or body.role_id is not None
        or body.permission_codes is not None
        or body.permissions is not None
    ):
        _apply_access(
            db, school, row, vocab,
            role_id=body.role_id if body.role_id is not None else row.role_id,
            role_label=body.role_label,
            staff_type=body.staff_type,
            permission_codes=body.permission_codes,
            permissions=body.permissions,
        )
    if body.is_active is not None:
        row.is_active = bool(body.is_active)
    if body.password and body.password.strip():
        if len(body.password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        row.password_hash = hash_password(body.password.strip())
    db.commit()
    db.refresh(row)
    if row.is_active:
        _revive_auth_user(db, row.email, row.id)
        db.commit()
    return _out(db, row, school)


@router.delete("/staff/{staff_id}", dependencies=[Depends(require_feature("staff"))])
def school_delete_staff(
    staff_id: int,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    row = (
        db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.id == staff_id, SchoolStaffMember.school_id == school.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Staff member not found.")
    _detach_auth_user(db, row.email)
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": staff_id}


# ── Super Admin: grant client-dashboard access with roles ───────────────────
@router.get("/admin/school-staff")
def admin_list_school_staff(
    school_id: Optional[int] = None,
    _: dict = Depends(require_admin_perm("manage_schools")),
    db: Session = Depends(get_db),
):
    q = db.query(SchoolStaffMember)
    if school_id:
        q = q.filter(SchoolStaffMember.school_id == school_id)
    rows = q.order_by(SchoolStaffMember.created_at.desc()).all()
    schools = db.query(School).filter(School.role == "school").order_by(School.school_name.asc()).all()
    by_id = {s.id: s for s in schools}
    focus = by_id.get(int(school_id)) if school_id else None
    vocab = _vocab(db, focus)
    return {
        "items": [_out(db, r, by_id.get(r.school_id)) for r in rows],
        "schools": [{"id": s.id, "school_name": s.school_name, "board": s.board, "city": s.city} for s in schools],
        "roles": [
            {
                "id": r.id,
                "slug": r.slug,
                "name": r.name,
                "school_id": r.school_id,
                "is_system": bool(r.is_system),
                "permissions": _role_codes(db, r.id),
            }
            for r in _tenant_role_rows(db, focus.id if focus else -1, vocab)
        ],
        "permissions": _permission_rows(vocab),
        "role_field_label": vocab["role_field_label"],
        "default_role": vocab["default_role"],
        "role_defs": vocab["roles"],
        "minimum_roles": vocab.get("minimum_roles") or [r for r in vocab["roles"] if r.get("tier") == "essential"],
        "presets": {r["key"]: r["permissions"] for r in vocab["roles"]},
        "perms": list(vocab["codes"]),
    }


@router.post("/admin/school-staff")
def admin_create_school_staff(
    body: StaffIn,
    _: dict = Depends(require_admin_perm("manage_schools")),
    db: Session = Depends(get_db),
):
    if not body.school_id:
        raise HTTPException(status_code=400, detail="Select a client school.")
    school = db.query(School).filter(School.id == int(body.school_id), School.role == "school").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    name = (body.name or "").strip()[:140]
    email = (body.email or "").strip().lower()[:160]
    if not name or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid name and email are required.")
    if len(body.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    _ensure_email_free(db, email)
    _seat_guard(db, school)

    vocab = _vocab(db, school)
    row = SchoolStaffMember(
        school_id=school.id,
        name=name,
        email=email,
        phone=(body.phone or "").strip()[:40],
        password_hash=hash_password(body.password),
        subject=(body.subject or "").strip()[:80],
        is_active=bool(body.is_active if body.is_active is not None else True),
        created_by="super_admin",
    )
    _apply_access(
        db, school, row, vocab,
        role_id=body.role_id,
        role_label=body.role_label,
        staff_type=body.staff_type,
        permission_codes=body.permission_codes,
        permissions=body.permissions,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    _revive_auth_user(db, row.email, row.id)
    db.commit()
    return _out(db, row, school)


@router.put("/admin/school-staff/{staff_id}")
def admin_update_school_staff(
    staff_id: int,
    body: StaffUpdateIn,
    _: dict = Depends(require_admin_perm("manage_schools")),
    db: Session = Depends(get_db),
):
    row = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == staff_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Staff member not found.")
    if body.school_id:
        school = db.query(School).filter(School.id == int(body.school_id), School.role == "school").first()
        if not school:
            raise HTTPException(status_code=404, detail="Client school not found.")
        row.school_id = school.id
    if body.name and body.name.strip():
        row.name = body.name.strip()[:140]
    if body.email and body.email.strip().lower() != row.email:
        email = body.email.strip().lower()[:160]
        if "@" not in email:
            raise HTTPException(status_code=400, detail="Valid email is required.")
        _ensure_email_free(db, email, row.id)
        row.email = email
    vocab = _vocab(db, school)
    if (
        body.role_label is not None
        or body.role_id is not None
        or body.permission_codes is not None
        or body.permissions is not None
    ):
        _apply_access(
            db, school, row, vocab,
            role_id=body.role_id if body.role_id is not None else row.role_id,
            role_label=body.role_label,
            staff_type=body.staff_type,
            permission_codes=body.permission_codes,
            permissions=body.permissions,
        )
    if body.is_active is not None:
        row.is_active = bool(body.is_active)
    if body.phone is not None:
        row.phone = (body.phone or "").strip()[:40]
    if body.subject is not None:
        row.subject = (body.subject or "").strip()[:80]
    if body.password and body.password.strip():
        if len(body.password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        row.password_hash = hash_password(body.password.strip())
    db.commit()
    db.refresh(row)
    if row.is_active:
        _revive_auth_user(db, row.email, row.id)
        db.commit()
    school = db.query(School).filter(School.id == row.school_id).first()
    return _out(db, row, school)


@router.delete("/admin/school-staff/{staff_id}")
def admin_delete_school_staff(
    staff_id: int,
    _: dict = Depends(require_admin_perm("manage_schools")),
    db: Session = Depends(get_db),
):
    row = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == staff_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Staff member not found.")
    _detach_auth_user(db, row.email)
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": staff_id}


# -- Bulk grant (paste / CSV style) -----------------------------------------
def _bulk_create(
    db: Session,
    school: School,
    rows: list,
    role_label: str,
    permissions: Optional[dict],
    default_password: str,
    is_active: bool,
    created_by: str,
    role_id: Optional[int] = None,
    permission_codes: Optional[list] = None,
) -> dict:
    vocab = _vocab(db, school)
    taken_emails = {e for (e,) in db.query(SchoolStaffMember.email).all()}
    taken_emails |= {e for (e,) in db.query(School.email).all()}
    taken_emails |= {e for (e,) in db.query(AdminTeamMember.email).all()}

    created = []
    errors, seen = [], set()
    for index, raw in enumerate(rows, start=1):
        name = (raw.name or "").strip()[:140]
        email = (raw.email or "").strip().lower()[:160]
        password = (raw.password or "").strip() or default_password
        if not name:
            errors.append({"row": index, "email": email, "error": "Name is required."})
            continue
        if not email or "@" not in email:
            errors.append({"row": index, "email": email, "error": "Invalid email."})
            continue
        if email in seen:
            errors.append({"row": index, "email": email, "error": "Duplicate email in this batch."})
            continue
        if email in taken_emails:
            errors.append({"row": index, "email": email, "error": "Email already registered."})
            continue
        if len(password) < 6:
            errors.append({"row": index, "email": email, "error": "Password must be 6+ characters."})
            continue

        row = SchoolStaffMember(
            school_id=school.id,
            name=name,
            email=email,
            phone=(raw.phone or "").strip()[:40],
            password_hash=hash_password(password),
            subject=(raw.subject or "").strip()[:80],
            is_active=bool(is_active),
            created_by=created_by,
        )
        _apply_access(
            db, school, row, vocab,
            role_id=role_id,
            role_label=role_label,
            permission_codes=permission_codes,
            permissions=permissions,
        )
        db.add(row)
        created.append((row, password))
        seen.add(email)

    db.commit()
    out_rows = []
    for row, password in created:
        db.refresh(row)
        item = _out(db, row, school)
        item["temp_password"] = password
        out_rows.append(item)
    return {
        "created": out_rows,
        "errors": errors,
        "created_count": len(out_rows),
        "error_count": len(errors),
    }


@router.post("/admin/school-staff/bulk")
def admin_bulk_school_staff(
    body: StaffBulkIn,
    _: dict = Depends(require_admin_perm("manage_schools")),
    db: Session = Depends(get_db),
):
    school = db.query(School).filter(School.id == int(body.school_id or 0), School.role == "school").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    if not body.members:
        raise HTTPException(status_code=400, detail="Add at least one staff row.")
    result = _bulk_create(
        db,
        school,
        body.members,
        body.role_label,
        body.permissions,
        (body.default_password or "eduvault123").strip(),
        bool(body.is_active),
        "super_admin",
        role_id=body.role_id,
        permission_codes=body.permission_codes,
    )
    return {"ok": True, "school_id": school.id, **result}


@router.post("/staff/bulk", dependencies=[Depends(require_feature("staff"))])
def school_bulk_staff(
    body: StaffBulkIn,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    if not body.members:
        raise HTTPException(status_code=400, detail="Add at least one staff row.")
    result = _bulk_create(
        db,
        school,
        body.members,
        body.role_label,
        body.permissions,
        (body.default_password or "eduvault123").strip(),
        bool(body.is_active),
        "school",
        role_id=body.role_id,
        permission_codes=body.permission_codes,
    )
    return {"ok": True, "school_id": school.id, **result}


# ── Tenant custom roles (owner edits own roles; system roles read-only) ──────

class SchoolRoleIn(BaseModel):
    slug: str
    name: str
    permissions: list[str] = []


def _tenant_catalog(school: Optional[School] = None, db: Optional[Session] = None) -> list[dict]:
    """Permission codes this tenant may grant — from its business category."""
    if db is not None:
        return _permission_rows(_vocab(db, school))
    from app.db.auth_seed import PERMISSION_CATALOG

    return [
        {"code": code, "module": module, "label": label}
        for code, module, label in PERMISSION_CATALOG
        if not code.startswith("platform.")
    ]


def _tenant_codes(school: Optional[School] = None, db: Optional[Session] = None) -> set[str]:
    return {row["code"] for row in _tenant_catalog(school, db)}


def _role_codes(db: Session, role_id: int) -> list[str]:
    return [r[0] for r in db.query(RolePermission.permission_code).filter(RolePermission.role_id == role_id).all()]


@router.get("/school/roles", dependencies=[Depends(require_feature("staff"))])
def list_school_roles(actor: dict = Depends(require_school_perm("manage_staff")), db: Session = Depends(get_db)):
    school = actor["school"]
    vocab = _vocab(db, school)
    rows = _tenant_role_rows(db, school.id, vocab)
    preset_by_key = {r["key"]: r for r in vocab["roles"]}
    items = [
        {
            "id": row.id,
            "slug": row.slug,
            "name": row.name,
            "school_id": row.school_id,
            "is_system": bool(row.is_system),
            "permissions": _role_codes(db, row.id),
            "tier": (preset_by_key.get(row.slug) or {}).get("tier") or "extra",
            "job_title": (preset_by_key.get(row.slug) or {}).get("job_title") or "",
            "caps": (preset_by_key.get(row.slug) or {}).get("caps") or [],
            "staff_count": db.query(SchoolStaffMember)
            .filter(
                SchoolStaffMember.school_id == school.id,
                SchoolStaffMember.role_id == row.id,
                SchoolStaffMember.is_active.is_(True),
            )
            .count(),
        }
        for row in rows
    ]
    return {
        "items": items,
        "catalog": _tenant_catalog(school, db),
        "minimum_roles": vocab.get("minimum_roles") or [r for r in vocab["roles"] if r.get("tier") == "essential"],
    }


@router.post("/school/roles", dependencies=[Depends(require_feature("staff")), Depends(_P.require_entitlement("team_roles"))])
def create_school_role(
    body: SchoolRoleIn,
    request: Request,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    slug = (body.slug or "").strip().lower().replace(" ", "_")[:60]
    name = (body.name or "").strip()[:120]
    if len(slug) < 2 or len(name) < 2:
        raise HTTPException(status_code=400, detail="A role needs a name and a slug.")
    if db.query(Role).filter(Role.slug == slug, Role.school_id == school.id).first():
        raise HTTPException(status_code=409, detail=f"Role '{slug}' already exists.")
    allowed = _tenant_codes(school, db)
    unknown = [c for c in dict.fromkeys(body.permissions) if c not in allowed]
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"Permission not available for this business category: {', '.join(unknown[:6])}",
        )
    codes = [c for c in dict.fromkeys(body.permissions) if c in allowed]
    role = Role(school_id=school.id, slug=slug, name=name, is_system=False)
    db.add(role)
    db.flush()
    for code in codes:
        db.add(RolePermission(role_id=role.id, permission_code=code))
    db.commit()
    return {"id": role.id, "slug": role.slug, "name": role.name, "permissions": codes, "is_system": False}


@router.put("/school/roles/{role_id}", dependencies=[Depends(require_feature("staff")), Depends(_P.require_entitlement("team_roles"))])
def update_school_role(
    role_id: int,
    body: SchoolRoleIn,
    request: Request,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    role = db.query(Role).filter(Role.id == role_id, Role.school_id == school.id).first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found.")
    if role.is_system:
        raise HTTPException(status_code=403, detail="System roles are read-only.")
    if body.name and body.name.strip():
        role.name = body.name.strip()[:120]
    allowed = _tenant_codes(school, db)
    unknown = [c for c in dict.fromkeys(body.permissions) if c not in allowed]
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"Permission not available for this business category: {', '.join(unknown[:6])}",
        )
    codes = [c for c in dict.fromkeys(body.permissions) if c in allowed]
    db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
    for code in codes:
        db.add(RolePermission(role_id=role.id, permission_code=code))
    db.commit()
    return {"id": role.id, "slug": role.slug, "name": role.name, "permissions": codes, "is_system": False}


@router.delete("/school/roles/{role_id}", dependencies=[Depends(require_feature("staff")), Depends(_P.require_entitlement("team_roles"))])
def delete_school_role(
    role_id: int,
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    role = db.query(Role).filter(Role.id == role_id, Role.school_id == school.id).first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found.")
    if role.is_system:
        raise HTTPException(status_code=403, detail="System roles cannot be deleted.")
    db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
    db.query(SchoolStaffMember).filter(
        SchoolStaffMember.school_id == school.id, SchoolStaffMember.role_id == role.id
    ).update({SchoolStaffMember.role_id: None}, synchronize_session=False)
    db.delete(role)
    db.commit()
    return {"ok": True, "deleted": role_id}
