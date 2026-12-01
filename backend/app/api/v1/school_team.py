from __future__ import annotations

import json
from typing import Optional

from app.core.auth import (
    ALL_SCHOOL_PERMS,
    SCHOOL_ROLE_PRESETS,
    hash_password,
    parse_school_permissions,
    require_admin_perm,
    require_school_perm,
)
from app.db.database import get_db
from app.models.auth_models import AuthUser
from app.models.models import AdminTeamMember, School, SchoolStaffMember
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(tags=["School Staff & Roles"])


def _detach_auth_user(db: Session, email: str) -> None:
    """Disable the identity record when a staff account is deleted."""
    user = db.query(AuthUser).filter(AuthUser.email == (email or "").strip().lower()).first()
    if user:
        user.is_active = False
        user.staff_member_id = None


def _out(m: SchoolStaffMember, school: Optional[School] = None) -> dict:
    return {
        "id": m.id,
        "school_id": m.school_id,
        "school_name": school.school_name if school else "",
        "name": m.name,
        "email": m.email,
        "phone": m.phone or "",
        "role_label": m.role_label or "teacher",
        "subject": m.subject or "",
        "permissions": parse_school_permissions(m.permissions_json, m.role_label),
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
    role_label: str = "teacher"
    subject: Optional[str] = ""
    permissions: Optional[dict] = None
    is_active: Optional[bool] = True


class StaffUpdateIn(BaseModel):
    school_id: Optional[int] = None
    name: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    phone: Optional[str] = None
    role_label: Optional[str] = None
    subject: Optional[str] = None
    permissions: Optional[dict] = None
    is_active: Optional[bool] = None


class BulkStaffRow(BaseModel):
    name: str
    email: str
    password: Optional[str] = None
    phone: Optional[str] = ""
    subject: Optional[str] = ""


class StaffBulkIn(BaseModel):
    school_id: int
    role_label: str = "teacher"
    permissions: Optional[dict] = None
    is_active: bool = True
    default_password: Optional[str] = "eduvault123"
    members: list[BulkStaffRow] = []


def _clean_role(role: str) -> str:
    role = (role or "teacher").strip().lower()
    return role if role in SCHOOL_ROLE_PRESETS else "teacher"


def _apply_perms(raw_perms: Optional[dict], role_label: str) -> str:
    perms = dict(SCHOOL_ROLE_PRESETS[role_label])
    if isinstance(raw_perms, dict):
        for k in ALL_SCHOOL_PERMS:
            if k in raw_perms:
                perms[k] = bool(raw_perms[k])
    return json.dumps(perms)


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
@router.get("/staff")
def school_list_staff(
    actor: dict = Depends(require_school_perm("manage_staff")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    rows = (
        db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.school_id == school.id)
        .order_by(SchoolStaffMember.created_at.desc())
        .all()
    )
    return {
        "items": [_out(r) for r in rows],
        "presets": SCHOOL_ROLE_PRESETS,
        "perms": list(ALL_SCHOOL_PERMS),
    }


@router.post("/staff")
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

    role = _clean_role(body.role_label)
    row = SchoolStaffMember(
        school_id=school.id,
        name=name,
        email=email,
        phone=(body.phone or "").strip()[:40],
        password_hash=hash_password(body.password),
        role_label=role,
        subject=(body.subject or "").strip()[:80],
        permissions_json=_apply_perms(body.permissions, role),
        is_active=bool(body.is_active if body.is_active is not None else True),
        created_by="school",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _out(row, school)


@router.put("/staff/{staff_id}")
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
    if body.role_label:
        row.role_label = _clean_role(body.role_label)
    if body.permissions is not None:
        row.permissions_json = _apply_perms(body.permissions, row.role_label)
    if body.is_active is not None:
        row.is_active = bool(body.is_active)
    if body.password and body.password.strip():
        if len(body.password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        row.password_hash = hash_password(body.password.strip())
    db.commit()
    db.refresh(row)
    return _out(row, school)


@router.delete("/staff/{staff_id}")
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
    return {
        "items": [_out(r, by_id.get(r.school_id)) for r in rows],
        "schools": [{"id": s.id, "school_name": s.school_name, "board": s.board, "city": s.city} for s in schools],
        "presets": SCHOOL_ROLE_PRESETS,
        "perms": list(ALL_SCHOOL_PERMS),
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

    role = _clean_role(body.role_label)
    row = SchoolStaffMember(
        school_id=school.id,
        name=name,
        email=email,
        phone=(body.phone or "").strip()[:40],
        password_hash=hash_password(body.password),
        role_label=role,
        subject=(body.subject or "").strip()[:80],
        permissions_json=_apply_perms(body.permissions, role),
        is_active=bool(body.is_active if body.is_active is not None else True),
        created_by="super_admin",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _out(row, school)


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
    if body.role_label:
        row.role_label = _clean_role(body.role_label)
    if body.permissions is not None:
        row.permissions_json = _apply_perms(body.permissions, row.role_label)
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
    school = db.query(School).filter(School.id == row.school_id).first()
    return _out(row, school)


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
) -> dict:
    role = _clean_role(role_label)
    perms_json = _apply_perms(permissions, role)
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
            role_label=role,
            subject=(raw.subject or "").strip()[:80],
            permissions_json=perms_json,
            is_active=bool(is_active),
            created_by=created_by,
        )
        db.add(row)
        created.append((row, password))
        seen.add(email)

    db.commit()
    out_rows = []
    for row, password in created:
        db.refresh(row)
        item = _out(row, school)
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
    )
    return {"ok": True, "school_id": school.id, **result}


@router.post("/staff/bulk")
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
    )
    return {"ok": True, "school_id": school.id, **result}
