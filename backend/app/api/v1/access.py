"""Unified access control for the Super Admin client canvas.

Four permission layers used to exist independently and were all hardcoded:
L1 platform presets (`ALL_ADMIN_PERMS`), L2 tenant presets (`role_label` +
`permissions_json`), L3 feature modules (`SchoolFeature`) and L4 plan
entitlements (`limits_json`). `Clients > Access` is where all four are assigned
in one place, with the effective result previewed per cell.

Everything here is additive and audited; `core/auth.py` remains the enforcement
point for every other route.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.core.audit import write_audit
from app.core.auth import (
    ALL_ADMIN_PERMS,
    ALL_SCHOOL_PERMS,
    ROLE_PERM_PRESETS,
    SCHOOL_ROLE_PRESETS,
    require_admin_perm,
)
from app.core.catalog import allowed_modules_for_category, apply_module_labels, catalog_rows
from app.core.plans import (
    apply_plan_entitlements,
    catalog_out,
    module_limits_map,
    require_entitlement,
    resolve_limits,
    resolve_plan_modules,
    usage_summary,
)
from app.db.auth_seed import PERMISSION_CATALOG
from app.db.database import get_db
from app.models.auth_models import AuthUser, Permission, Role, RolePermission, UserRole
from app.models.models import (
    AdminTeamMember,
    BillingPlan,
    ClientSubscription,
    FeatureModule,
    School,
    SchoolFeature,
    SchoolStaffMember,
    SchoolWebsite,
)
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

router = APIRouter(tags=["access"])

MANAGE_CLIENTS = require_admin_perm("manage_schools")
MANAGE_TEAM = require_admin_perm("manage_team")


def _audit(db: Session, action: str, request: Request, actor: dict, **kwargs: Any) -> None:
    user = actor.get("user") if isinstance(actor, dict) else None
    write_audit(
        db,
        action,
        actor_user_id=getattr(user, "id", None),
        ip=(request.client.host if request and request.client else "")[:60],
        **kwargs,
    )


def _school_or_404(db: Session, school_id: int) -> School:
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client not found.")
    return school


# ── Permission + role catalog (one call feeds every picker) ──────────────────

@router.get("/admin/access/catalog")
def access_catalog(_: dict = Depends(MANAGE_CLIENTS), db: Session = Depends(get_db)):
    perms = [
        {"code": code, "module": module, "label": label}
        for code, module, label in PERMISSION_CATALOG
    ]
    by_module: Dict[str, List[Dict[str, str]]] = {}
    for row in perms:
        by_module.setdefault(row["module"], []).append({"code": row["code"], "label": row["label"]})

    roles = []
    for slug, (name, codes) in _system_role_map().items():
        roles.append({"slug": slug, "name": name, "permissions": list(codes), "is_system": True})
    for row in db.query(Role).filter(Role.is_system.is_(False)).order_by(Role.school_id, Role.slug).all():
        roles.append(
            {
                "slug": row.slug,
                "name": row.name,
                "school_id": row.school_id,
                "permissions": _role_permission_codes(db, row.id),
                "is_system": False,
            }
        )

    modules = [
        {"module_key": m.module_key, "label": m.label, "group_label": m.group_label, "is_active": bool(m.is_active)}
        for m in db.query(FeatureModule).order_by(FeatureModule.sort_order, FeatureModule.id).all()
    ]
    return {
        "permissions": perms,
        "permissions_by_module": by_module,
        "roles": roles,
        "modules": modules,
        "categories": catalog_rows(db),
        "limits": catalog_out(),
        "legacy": {
            "platform": list(ALL_ADMIN_PERMS),
            "platform_presets": ROLE_PERM_PRESETS,
            "tenant": list(ALL_SCHOOL_PERMS),
            "tenant_presets": SCHOOL_ROLE_PRESETS,
        },
    }


def _system_role_map() -> Dict[str, tuple]:
    from app.db.auth_seed import SYSTEM_ROLES

    return {slug: (name, perms) for slug, (name, perms) in SYSTEM_ROLES.items()}


def _role_permission_codes(db: Session, role_id: int) -> List[str]:
    return [
        r[0]
        for r in db.query(RolePermission.permission_code)
        .filter(RolePermission.role_id == role_id)
        .all()
    ]


# ── Resolved access matrix for one client ──────────────────────────────────

def _resolved_access(db: Session, school: School) -> Dict[str, Any]:
    limits, plan_meta = resolve_limits(db, school.id)
    overrides = {
        r.module_key: bool(r.is_enabled)
        for r in db.query(SchoolFeature).filter(SchoolFeature.school_id == school.id).all()
    }
    modules = db.query(FeatureModule).order_by(FeatureModule.sort_order, FeatureModule.id).all()
    catalogue = catalog_rows(db)
    category_key = (school.business_category or "school").strip().lower()
    category_row = next((c for c in catalogue if c["key"] == category_key), None)
    # Per-industry wording (gym "students" → "Members", tax "fees" → "Invoices").
    cat_labels = dict((category_row or {}).get("module_labels") or {})
    cat_groups = dict((category_row or {}).get("module_groups") or {})
    allowed_keys = set(allowed_modules_for_category(db, category_key))
    builtin_keys = set((category_row or {}).get("modules") or []) & allowed_keys
    # Plan → module entitlement for this vertical. A plan may include the
    # category's built-in set (default) or a custom module bundle.
    # An unassigned tenant is held to the Free floor, the same set the sidebar
    # and API enforce, so the matrix cannot disagree with what the client sees.
    plan_modules, module_meta = resolve_plan_modules(db, school.id, category_key)
    from app.api.v1.features import plan_module_keys

    gated = plan_module_keys(db, school)
    plan_module_set = set(plan_modules) if gated is None else set(gated)
    plan_on = True
    module_caps = module_limits_map(limits)

    module_rows = []
    for m in modules:
        if m.module_key not in allowed_keys:
            continue
        inherited = bool(m.default_enabled)
        override = overrides.get(m.module_key)
        module_on = bool(override if override is not None else inherited)
        plan_included = gated is None or m.module_key in plan_module_set
        module_rows.append(
            {
                "module_key": m.module_key,
                "label": cat_labels.get(m.module_key, m.label),
                "label_global": m.label,
                "group_label": cat_groups.get(m.module_key, m.group_label),
                "description": m.description or "",
                "icon": m.icon or "LayoutGrid",
                "path": m.path or "",
                "is_active": bool(m.is_active),
                "is_core": bool(m.is_core),
                # Category-fit modules are the "built-in plugins" for this vertical.
                "builtin": m.module_key in builtin_keys,
                "recommended": m.module_key in builtin_keys,
                "inherited": inherited,
                "override": override,
                "plan_on": plan_on,
                "plan_included": plan_included,
                # Module-level caps (website → themes allowed / theme edits per month).
                "limits": module_caps.get(m.module_key, {}),
                "module_on": module_on,
                "effective": bool(plan_on and plan_included and m.is_active and module_on),
            }
        )

    staff_roles = []
    for staff in db.query(SchoolStaffMember).filter(SchoolStaffMember.school_id == school.id).all():
        if not staff.is_active:
            continue
        user = db.query(AuthUser).filter(AuthUser.staff_member_id == staff.id).first()
        staff_roles.append(
            {
                "staff_id": staff.id,
                "name": staff.name or staff.email,
                "email": staff.email,
                "role_label": staff.role_label,
                "is_active": bool(staff.is_active),
                "has_login": bool(user),
                "roles": _user_role_slugs(db, user.id) if user else [staff.role_label or "teacher"],
                "permissions": sorted(_user_permission_codes(db, user.id)) if user else [],
            }
        )

    tenant_roles = []
    for row in db.query(Role).filter(Role.school_id.in_([school.id, None]), Role.is_system.is_(True)).all():
        tenant_roles.append({"slug": row.slug, "name": row.name, "permissions": _role_permission_codes(db, row.id)})

    return {
        "client": {
            "id": school.id,
            "name": school.school_name,
            "category": school.business_category or "school",
            "status": getattr(school, "status", "active"),
        },
        "category": {
            "key": category_key,
            "label": (category_row or {}).get("label") or "Schools",
            "short": (category_row or {}).get("short") or "",
            "emoji": (category_row or {}).get("emoji") or "",
            "blurb": (category_row or {}).get("blurb") or "",
            "edu": bool((category_row or {}).get("edu")),
            "builtin_count": sum(1 for r in module_rows if r["builtin"]),
        },
        "plan": {
            **plan_meta,
            "plan_id": plan_meta.get("id"),
            "limits": limits,
            "modules": plan_modules,
            "module_limits": module_caps,
            "modules_explicit": bool(module_meta.get("explicit")),
        },
        "modules": module_rows,
        "roles": tenant_roles,
        "staff": staff_roles,
        "quotas": usage_summary(db, school.id),
        "categories": catalogue,
    }


def _user_role_slugs(db: Session, user_id: int) -> List[str]:
    return [
        r[0]
        for r in db.query(Role.slug).join(UserRole, UserRole.role_id == Role.id).filter(UserRole.user_id == user_id).all()
    ]


def _user_permission_codes(db: Session, user_id: int) -> set:
    rows = (
        db.query(RolePermission.permission_code)
        .join(UserRole, UserRole.role_id == RolePermission.role_id)
        .filter(UserRole.user_id == user_id)
        .all()
    )
    return {r[0] for r in rows}


@router.get("/admin/clients/{school_id}/access")
def client_access(school_id: int, _: dict = Depends(MANAGE_CLIENTS), db: Session = Depends(get_db)):
    school = _school_or_404(db, school_id)
    modules = [
        {"module_key": m.module_key, "is_enabled": bool(m.is_enabled)}
        for m in db.query(SchoolFeature).filter(SchoolFeature.school_id == school_id).all()
    ]
    return {
        "client": {"id": school.id, "name": school.school_name, "category": school.business_category or "school"},
        "modules": modules,
        "matrix": _resolved_access(db, school),
        "category_modules": apply_module_labels(
            db,
            school.business_category,
            [
                {"module_key": m.module_key, "label": m.label, "group_label": m.group_label}
                for m in db.query(FeatureModule).order_by(FeatureModule.sort_order).all()
            ],
        ),
    }


class AccessIn(BaseModel):
    plan_id: Optional[int] = None
    modules: Optional[List[str]] = None
    limits: Optional[Dict[str, Any]] = None
    apply_to_category: bool = False


@router.put("/admin/clients/{school_id}/access")
def set_client_access(
    school_id: int,
    body: AccessIn,
    request: Request,
    actor: dict = Depends(MANAGE_CLIENTS),
    db: Session = Depends(get_db),
):
    """One atomic write for plan + modules + limit overrides (audited)."""
    school = _school_or_404(db, school_id)
    changed: Dict[str, Any] = {}
    plan_changed = False

    if "plan_id" in getattr(body, "model_fields_set", set()):
        # A missing or zero plan id returns the client to Free, matching Billing.
        if body.plan_id:
            plan = db.query(BillingPlan).filter(BillingPlan.id == body.plan_id).first()
            if not plan:
                raise HTTPException(status_code=404, detail="Plan not found.")
        else:
            from app.core.plans import _ensure_entry_plan_row

            plan = _ensure_entry_plan_row(db)
            if plan is None:
                raise HTTPException(status_code=500, detail="Free plan is not configured.")
        sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school_id).first()
        if not sub:
            sub = ClientSubscription(school_id=school_id)
            db.add(sub)
        previous_plan_id = sub.plan_id
        sub.plan_id = plan.id
        sub.plan_name = plan.name
        sub.billing_cycle = (plan.billing_cycle or "monthly") or "monthly"
        sub.price_minor = int(plan.price_minor or 0)
        sub.currency = (plan.currency or "INR") or "INR"
        sub.status = "active"
        if (plan.code or "").strip().lower() == "free":
            sub.limits_json = "{}"
            sub.price_minor = 0
        changed["plan_id"] = sub.plan_id
        plan_changed = True
        # Applying the plan first means an explicit module list sent in the same
        # request wins — the admin's deselection is never silently re-enabled.
        db.commit()
        if previous_plan_id != sub.plan_id:
            try:
                from app.core.orders import record_plan_order

                record_plan_order(
                    db,
                    school_id,
                    plan=plan,
                    status=sub.status or "active",
                    source="admin",
                    started_on=sub.started_on or "",
                    renews_on=sub.renews_on or "",
                    price_minor=int(sub.price_minor or 0),
                    cycle=sub.billing_cycle,
                )
            except Exception:  # noqa: BLE001 - the assignment itself already committed
                db.rollback()
        applied = apply_plan_entitlements(db, school_id, revoke=True)
        changed["modules_applied"] = sorted(applied.get("enabled_modules", []))
        changed["modules_disabled"] = sorted(applied.get("disabled_modules", []))

    if body.limits is not None:
        sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school_id).first()
        if not sub:
            raise HTTPException(status_code=400, detail="Assign a plan before overriding limits.")
        import json as _json

        sub.limits_json = _json.dumps(body.limits, ensure_ascii=False)
        changed["limits"] = body.limits

    if body.modules is not None:
        valid = {m.module_key for m in db.query(FeatureModule).all()}
        allowed = set(allowed_modules_for_category(db, school.business_category or "school"))
        wanted = {k for k in body.modules if k in valid and k in allowed}
        # The toggle can only narrow the plan, never widen it.
        from app.api.v1.features import plan_module_keys

        plan_keys = plan_module_keys(db, school)
        if plan_keys is not None:
            outside = sorted(wanted - plan_keys)
            if outside:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "Not included in this client's plan: "
                        + ", ".join(outside)
                        + ". Add them to the plan first."
                    ),
                )
            wanted &= plan_keys
        existing = {
            r.module_key: r
            for r in db.query(SchoolFeature).filter(SchoolFeature.school_id == school_id).all()
        }
        for key in valid:
            row = existing.get(key)
            if row:
                row.is_enabled = key in wanted
            else:
                db.add(SchoolFeature(school_id=school_id, module_key=key, is_enabled=key in wanted))
        changed["modules"] = sorted(wanted)

    db.commit()
    if plan_changed:
        changed["modules_final"] = sorted(
            r.module_key
            for r in db.query(SchoolFeature).filter(
                SchoolFeature.school_id == school_id, SchoolFeature.is_enabled.is_(True)
            ).all()
        )
    _audit(
        db,
        "access.update",
        request,
        actor,
        school_id=school_id,
        target=f"client:{school_id}",
        meta=changed,
    )
    return {"ok": True, "changed": changed, "matrix": _resolved_access(db, school)}


# ── Custom roles (tenant-scoped, system roles stay read-only) ───────────────

class RoleIn(BaseModel):
    slug: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=120)
    school_id: Optional[int] = None
    permissions: List[str] = []


@router.get("/admin/roles")
def list_roles(_: dict = Depends(MANAGE_TEAM), db: Session = Depends(get_db)):
    items = []
    for row in db.query(Role).order_by(Role.is_system.desc(), Role.school_id, Role.slug).all():
        items.append(
            {
                "id": row.id,
                "slug": row.slug,
                "name": row.name,
                "school_id": row.school_id,
                "is_system": bool(row.is_system),
                "permissions": _role_permission_codes(db, row.id),
            }
        )
    return {"items": items}


@router.post("/admin/roles", dependencies=[Depends(require_entitlement("team_roles"))])
def create_role(body: RoleIn, request: Request, actor: dict = Depends(MANAGE_TEAM), db: Session = Depends(get_db)):
    slug = body.slug.strip().lower().replace(" ", "_")
    exists = (
        db.query(Role)
        .filter(Role.slug == slug, Role.school_id == body.school_id)
        .first()
    )
    if exists:
        raise HTTPException(status_code=409, detail=f"Role '{slug}' already exists.")
    role = Role(school_id=body.school_id, slug=slug, name=body.name, is_system=False)
    db.add(role)
    db.flush()
    for code in body.permissions:
        db.add(RolePermission(role_id=role.id, permission_code=code))
    db.commit()
    _audit(db, "access.role.create", request, actor, school_id=body.school_id, target=f"role:{slug}")
    return {"id": role.id, "slug": role.slug, "name": role.name, "permissions": body.permissions}


@router.put("/admin/roles/{role_id}", dependencies=[Depends(require_entitlement("team_roles"))])
def update_role(
    role_id: int,
    body: RoleIn,
    request: Request,
    actor: dict = Depends(MANAGE_TEAM),
    db: Session = Depends(get_db),
):
    role = db.query(Role).filter(Role.id == role_id).first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found.")
    if role.is_system:
        raise HTTPException(status_code=403, detail="System roles are read-only.")
    role.name = body.name or role.name
    db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
    for code in body.permissions:
        db.add(RolePermission(role_id=role.id, permission_code=code))
    db.commit()
    _audit(db, "access.role.update", request, actor, school_id=role.school_id, target=f"role:{role.slug}")
    return {"id": role.id, "slug": role.slug, "name": role.name, "permissions": body.permissions}


@router.delete("/admin/roles/{role_id}")
def delete_role(role_id: int, request: Request, actor: dict = Depends(MANAGE_TEAM), db: Session = Depends(get_db)):
    role = db.query(Role).filter(Role.id == role_id).first()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found.")
    if role.is_system:
        raise HTTPException(status_code=403, detail="System roles cannot be deleted.")
    db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
    db.query(UserRole).filter(UserRole.role_id == role.id).delete()
    db.delete(role)
    db.commit()
    _audit(db, "access.role.delete", request, actor, school_id=role.school_id, target=f"role:{role.slug}")
    return {"ok": True}


# ── Client control summary + activity ──────────────────────────────────────

@router.get("/admin/clients/{school_id}/control")
def client_control(school_id: int, _: dict = Depends(MANAGE_CLIENTS), db: Session = Depends(get_db)):
    """One call for the Client Control overview: replaces 3 merged payloads."""
    school = _school_or_404(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school_id).first()
    owner = db.query(AuthUser).filter(AuthUser.school_id == school_id).first()
    limits, plan_meta = resolve_limits(db, school_id)
    staff_count = db.query(SchoolStaffMember).filter(
        SchoolStaffMember.school_id == school_id, SchoolStaffMember.is_active.is_(True)
    ).count()
    # The website card must describe the REAL row: `theme_key` / `public_path`
    # are not columns on SchoolWebsite, so deriving them from `theme_color`,
    # the theme catalog and the category prefix keeps every vertical correct.
    from app.api.v1.website import _normalize_theme, _public_site_path, _theme_by_key
    from app.core.catalog import category_label

    category = (school.business_category or "school").strip().lower()
    raw_theme = (getattr(site, "theme_color", "") or "").strip() if site else ""
    theme_key = _normalize_theme(raw_theme, db) if raw_theme else ""
    theme_row = _theme_by_key(db, theme_key) if theme_key else None
    return {
        "client": {
            "id": school.id,
            "name": school.school_name,
            "email": school.email,
            "phone": school.phone,
            "city": school.city,
            "category": category,
            "category_label": category_label(db, category) or category.title(),
            "status": getattr(school, "status", "active"),
            "board": school.board,
            "created_at": str(getattr(school, "created_at", "") or ""),
            "owner_email": getattr(owner, "email", "") or school.email,
        },
        "website": {
            "exists": bool(site),
            "category": category,
            "slug": getattr(site, "slug", "") or "",
            "public_path": _public_site_path(category, getattr(site, "slug", "")) if site else "",
            "theme_key": theme_key,
            "theme_label": (getattr(theme_row, "label", "") or theme_key) if theme_row else theme_key,
            "theme_category": (getattr(theme_row, "category", "") or "") if theme_row else "",
            "theme_layout": (getattr(theme_row, "layout", "") or "") if theme_row else "",
            "custom_domain": getattr(site, "custom_domain", "") or "",
            "domain_status": getattr(site, "domain_status", "") or "",
            "is_published": bool(getattr(site, "is_published", False)),
        },
        "plan": {**plan_meta, "plan_id": plan_meta.get("id"), "limits": limits},
        "usage": usage_summary(db, school_id),
        # The owner occupies the first seat, same rule the invite guard uses.
        "seats": {"used": 1 + staff_count, "limit": limits.get("staff_seats", 0)},
        "categories": catalog_rows(db),
    }


@router.get("/admin/clients/{school_id}/activity")
def client_activity(
    school_id: int,
    page: int = 1,
    page_size: int = 30,
    _: dict = Depends(MANAGE_CLIENTS),
    db: Session = Depends(get_db),
):
    from app.models.auth_models import AuditLog

    _school_or_404(db, school_id)
    size = max(1, min(int(page_size or 30), 200))
    q = db.query(AuditLog).filter(AuditLog.school_id == school_id)
    total = q.count()
    rows = q.order_by(AuditLog.id.desc()).offset(max(0, (page - 1) * size)).limit(size).all()
    return {
        "total": total,
        "page": page,
        "page_size": size,
        "items": [
            {
                "id": r.id,
                "action": r.action,
                "target": r.target,
                "actor_user_id": r.actor_user_id,
                "ip": r.ip,
                "meta": r.meta_json,
                "created_at": str(r.created_at or ""),
            }
            for r in rows
        ],
    }


# ── Platform team (Team & Settings) ────────────────────────────────────────

class TeamRoleIn(BaseModel):
    role_label: str
    permissions: Optional[Dict[str, bool]] = None
    role_id: Optional[int] = None


@router.get("/admin/team/roles")
def list_team_roles(_: dict = Depends(MANAGE_TEAM), db: Session = Depends(get_db)):
    items = []
    for member in db.query(AdminTeamMember).filter(AdminTeamMember.is_active.is_(True)).all():
        user = db.query(AuthUser).filter(AuthUser.team_member_id == member.id).first()
        items.append(
            {
                "id": member.id,
                "name": getattr(member, "name", "") or getattr(member, "full_name", ""),
                "email": member.email,
                "role_label": member.role_label,
                "roles": _user_role_slugs(db, user.id) if user else [],
                "permissions": sorted(_user_permission_codes(db, user.id)) if user else [],
            }
        )
    return {"items": items, "presets": ROLE_PERM_PRESETS, "perms": list(ALL_ADMIN_PERMS)}


@router.put("/admin/team/{member_id}/roles")
def set_team_roles(
    member_id: int,
    body: TeamRoleIn,
    request: Request,
    actor: dict = Depends(MANAGE_TEAM),
    db: Session = Depends(get_db),
):
    member = db.query(AdminTeamMember).filter(AdminTeamMember.id == member_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Team member not found.")
    member.role_label = body.role_label
    if body.role_id is not None:
        # A custom RBAC role carries its own permission codes; stamp it on the
        # member so `build_actor` unions them with the legacy flags.
        role = db.query(Role).filter(Role.id == body.role_id).first()
        if not role:
            raise HTTPException(status_code=404, detail="Role not found.")
        member.role_id = role.id
    if body.permissions is not None:
        import json as _json

        member.permissions_json = _json.dumps(body.permissions, ensure_ascii=False)
    db.commit()
    _audit(db, "access.team.update", request, actor, target=f"team:{member_id}", meta={"role": body.role_label})
    user = db.query(AuthUser).filter(AuthUser.team_member_id == member_id).first()
    return {
        "id": member.id,
        "role_label": member.role_label,
        "roles": _user_role_slugs(db, user.id) if user else [],
        "permissions": sorted(_user_permission_codes(db, user.id)) if user else [],
    }


__all__ = ["router", "Permission"]
