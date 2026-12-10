"""RBAC seed: global permission catalog + system roles + auth_users backfill."""

from __future__ import annotations

import logging
import secrets

from app.models.auth_models import AuthUser, Permission, Role, RolePermission, UserRole
from app.models.models import AdminTeamMember, School, SchoolStaffMember
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

# (code, module, label)
PERMISSION_CATALOG = [
    ("students.read", "students", "View students"),
    ("students.write", "students", "Create / edit students"),
    ("students.export", "students", "Export student data"),
    ("admissions.read", "admissions", "View admission applications"),
    ("admissions.write", "admissions", "Create / edit admission applications"),
    ("admissions.enroll", "admissions", "Enroll an applicant as student"),
    ("attendance.read", "attendance", "View attendance"),
    ("attendance.write", "attendance", "Mark / edit attendance"),
    ("fees.read", "fees", "View fee register"),
    ("fees.write", "fees", "Create / edit fee records"),
    ("fees.collect", "fees", "Collect fee payments"),
    ("notices.read", "notices", "View notices"),
    ("notices.write", "notices", "Publish / edit notices"),
    ("inventory.read", "inventory", "View stock, batches & expiry"),
    ("inventory.write", "inventory", "Add / edit stock & batches"),
    ("purchases.read", "purchases", "View purchase bills"),
    ("purchases.write", "purchases", "Enter / import purchase bills"),
    ("sales.read", "sales", "View sales bills"),
    ("sales.write", "sales", "Create / edit sales bills"),
    ("catalog.read", "catalog", "View public price list draft"),
    ("catalog.publish", "catalog", "Publish / unpublish the public price list"),
    ("compliance.read", "compliance", "View pharmacy compliance & licences"),
    ("compliance.write", "compliance", "Edit & publish pharmacy compliance & licences"),
    ("staff.read", "staff", "View staff"),
    ("staff.write", "staff", "Invite / manage staff"),
    ("website.read", "website", "View school website"),
    ("website.request", "website", "Request website changes"),
    ("website.manage", "website", "Manage school website"),
    ("website.reviews", "website", "Moderate & publish customer reviews"),
    ("inquiries.read", "inquiries", "View website enquiries"),
    ("inquiries.write", "inquiries", "Reply / convert website enquiries"),
    ("materials.read", "materials", "View study materials"),
    ("materials.write", "materials", "Upload / edit study materials"),
    ("diary.read", "diary", "View daily diary"),
    ("diary.write", "diary", "Write daily diary"),
    ("reports.read", "reports", "View reports & analytics"),
    ("billing.read", "billing", "View own plan & order history"),
    ("billing.change", "billing", "Upgrade, downgrade or change the plan"),
    ("auth.users.manage", "auth", "Manage tenant users"),
    ("auth.roles.manage", "auth", "Manage custom roles"),
    ("audit.read", "audit", "View audit logs"),
    ("platform.tenants.manage", "platform", "Manage tenants / schools"),
    ("platform.websites.manage", "platform", "Manage all school websites"),
    ("platform.domains.manage", "platform", "Manage domains"),
    ("platform.leads.manage", "platform", "Manage SaaS leads"),
    ("platform.team.manage", "platform", "Manage platform team"),
    ("platform.db.manage", "platform", "Database & backup tools"),
    ("platform.automation.manage", "platform", "Manage email / WhatsApp / SMS gateway credentials"),
    ("platform.billing.manage", "platform", "Manage plans, subscriptions, invoices and payments"),
    ("platform.themes.manage", "platform", "Manage website themes, categories and stock assets"),
    ("platform.ai_studio.manage", "platform", "Manage AI studio providers, quotas and per-client credits"),
    ("platform.security.manage", "platform", "Manage keys, sessions, audit log and database tools"),
    ("platform.impersonate", "platform", "Impersonate a tenant"),
]

_ALL_TENANT = [
    "students.read", "students.write", "students.export",
    "admissions.read", "admissions.write", "admissions.enroll",
    "attendance.read", "attendance.write",
    "fees.read", "fees.write", "fees.collect",
    "notices.read", "notices.write",
    "inventory.read", "inventory.write",
    "purchases.read", "purchases.write",
    "sales.read", "sales.write",
    "catalog.read", "catalog.publish",
    "compliance.read", "compliance.write",
    "staff.read", "staff.write",
    "website.read", "website.request", "website.manage", "website.reviews",
    "inquiries.read", "inquiries.write",
    "materials.read", "materials.write",
    "diary.read", "diary.write",
    "reports.read", "auth.users.manage", "auth.roles.manage", "audit.read",
    "billing.read", "billing.change",
]

_ALL_PLATFORM = [
    "platform.tenants.manage", "platform.websites.manage", "platform.domains.manage",
    "platform.leads.manage", "platform.team.manage", "platform.db.manage",
    "platform.automation.manage", "platform.billing.manage", "platform.themes.manage",
    "platform.ai_studio.manage", "platform.security.manage", "platform.impersonate", "audit.read",
]

# slug -> (name, permissions)
SYSTEM_ROLES = {
    "platform_owner": ("Platform Owner", _ALL_PLATFORM),
    "platform_manager": (
        "Platform Manager",
        ["platform.tenants.manage", "platform.websites.manage", "platform.domains.manage",
         "platform.leads.manage", "platform.automation.manage", "platform.billing.manage",
         "platform.themes.manage", "platform.ai_studio.manage", "audit.read"],
    ),
    "platform_editor": (
        "Platform Editor",
        ["platform.websites.manage", "platform.leads.manage", "platform.themes.manage",
         "platform.ai_studio.manage", "audit.read"],
    ),
    "platform_support": (
        "Platform Support",
        ["platform.tenants.manage", "platform.leads.manage", "audit.read"],
    ),
    "platform_viewer": ("Platform Viewer", ["platform.tenants.manage"]),
    "school_admin": ("School Admin (Account Owner)", _ALL_TENANT),
    "principal": (
        "Principal",
        ["students.read", "students.write", "students.export",
         "admissions.read", "admissions.write", "admissions.enroll",
         "attendance.read", "attendance.write", "fees.read", "notices.read", "notices.write",
         "staff.read", "staff.write", "website.read", "website.request", "materials.read",
         "materials.write", "diary.read", "diary.write", "reports.read", "audit.read"],
    ),
    # The academic middle layer: runs admissions, attendance and the diary but
    # has no money or staffing rights. Previously only a vocab card, so the
    # Roles grid and the binding path disagreed about what it granted.
    "coordinator": (
        "Coordinator",
        ["students.read", "students.write", "admissions.read", "admissions.write", "admissions.enroll",
         "attendance.read", "attendance.write", "notices.read", "notices.write",
         "materials.read", "materials.write", "diary.read", "diary.write", "reports.read"],
    ),
    "accountant": ("Accountant", ["students.read", "fees.read", "fees.write", "fees.collect", "reports.read"]),
    "teacher": (
        "Teacher",
        ["students.read", "attendance.read", "attendance.write", "materials.read", "materials.write",
         "diary.read", "diary.write", "notices.read", "fees.read"],
    ),
    "front_desk": ("Front Desk", ["students.read", "admissions.read", "admissions.write", "notices.read", "website.read"]),
    "viewer": (
        "Viewer",
        ["students.read", "admissions.read", "attendance.read", "fees.read", "notices.read",
         "staff.read", "materials.read", "diary.read", "website.read"],
    ),
}

# legacy role labels -> system role slug
LEGACY_ROLE_MAP = {
    # school staff labels
    "school_admin": "school_admin",
    "teacher": "teacher",
    "accountant": "accountant",
    "coordinator": "coordinator",
    "viewer": "viewer",
    "front_desk": "front_desk",
    # platform team labels
    "manager": "platform_manager",
    "editor": "platform_editor",
    "support": "platform_support",
}


def ensure_permission_catalog(db: Session) -> None:
    """Idempotent, additive: keep the global permission catalog + system roles current.

    Runs even when seeding is disabled (Alembic-managed schema) so a newly added
    module permission (e.g. `website.reviews`) always reaches the system roles.
    """
    try:
        existing_codes = {row[0] for row in db.query(Permission.code).all()}
        for code, module, label in PERMISSION_CATALOG:
            if code not in existing_codes:
                db.add(Permission(code=code, module=module, label=label))
        db.commit()
        roles = {
            r.slug: r
            for r in db.query(Role).filter(Role.school_id.is_(None), Role.is_system.is_(True)).all()
        }
        # A release can introduce a brand-new system role; without this the role
        # never exists in production (RUN_DB_SEED=0) and team binding fails.
        for slug, (name, _perms) in SYSTEM_ROLES.items():
            if slug in roles:
                continue
            role = Role(school_id=None, slug=slug, name=name, is_system=True)
            db.add(role)
            db.flush()
            roles[slug] = role
        db.commit()
        existing = {(rp.role_id, rp.permission_code) for rp in db.query(RolePermission).all()}
        for slug, (_name, perms) in SYSTEM_ROLES.items():
            role = roles.get(slug)
            if not role:
                continue
            for code in perms:
                if (role.id, code) not in existing:
                    db.add(RolePermission(role_id=role.id, permission_code=code))
        db.commit()
    except Exception:  # never block boot on RBAC sync
        log.warning("RBAC catalog sync skipped", exc_info=True)
        db.rollback()


def seed_rbac(db: Session) -> None:
    # 1. Permission catalog
    existing_codes = {row[0] for row in db.query(Permission.code).all()}
    added = False
    for code, module, label in PERMISSION_CATALOG:
        if code not in existing_codes:
            db.add(Permission(code=code, module=module, label=label))
            added = True
    if added:
        db.commit()

    # 2. Global system roles
    roles: dict[str, Role] = {}
    for slug, (name, _perms) in SYSTEM_ROLES.items():
        role = db.query(Role).filter(Role.school_id.is_(None), Role.slug == slug).first()
        if not role:
            role = Role(school_id=None, slug=slug, name=name, is_system=True)
            db.add(role)
            db.flush()
        roles[slug] = role
    db.commit()

    # 3. role_permissions
    existing = {(rp.role_id, rp.permission_code) for rp in db.query(RolePermission).all()}
    for slug, (_name, perms) in SYSTEM_ROLES.items():
        role = roles[slug]
        for code in perms:
            if (role.id, code) not in existing:
                db.add(RolePermission(role_id=role.id, permission_code=code))
    db.commit()

    # 4. Backfill auth_users for existing accounts (dual-mode)
    _backfill_users(db, roles)


def _assign_role(db: Session, user: AuthUser, slug: str) -> None:
    role = db.query(Role).filter(Role.school_id.is_(None), Role.slug == slug).first()
    if not role:
        return
    exists = db.query(UserRole).filter(UserRole.user_id == user.id, UserRole.role_id == role.id).first()
    if not exists:
        db.add(UserRole(user_id=user.id, role_id=role.id))


def safe_legacy_uid(db: Session, kind: str, ident: int) -> str:
    uid = f"legacy:{kind}:{ident}"
    if db.query(AuthUser).filter(AuthUser.firebase_uid == uid).first():
        uid = f"legacy:{kind}:{ident}:{secrets.token_hex(3)}"
    return uid


def _backfill_users(db: Session, roles: dict[str, Role]) -> None:
    paired = set()
    try:
        schools = db.query(School).all()
        staff_rows = db.query(SchoolStaffMember).all()
        team_rows = db.query(AdminTeamMember).all()

        # Deactivate identities whose underlying account was deleted (defense-in-depth).
        school_ids = {s.id for s in schools}
        staff_ids = {s.id for s in staff_rows}
        team_ids = {m.id for m in team_rows}
        for user in db.query(AuthUser).all():
            orphan = (
                (user.staff_member_id and user.staff_member_id not in staff_ids)
                or (user.team_member_id and user.team_member_id not in team_ids)
                or (user.school_id and user.school_id not in school_ids)
            )
            if orphan and user.is_active:
                user.is_active = False
        db.flush()

        for school in schools:
            user = db.query(AuthUser).filter(AuthUser.email == school.email).first()
            if not user:
                user = AuthUser(
                    firebase_uid=safe_legacy_uid(db, "school", school.id),
                    email=school.email,
                    school_id=school.id,
                    is_active=True,
                )
                db.add(user)
                db.flush()
            slug = "platform_owner" if school.role == "super_admin" else "school_admin"
            _assign_role(db, user, slug)
            paired.add(school.email)

        for staff in staff_rows:
            user = db.query(AuthUser).filter(AuthUser.email == staff.email).first()
            if not user:
                user = AuthUser(
                    firebase_uid=safe_legacy_uid(db, "staff", staff.id),
                    email=staff.email,
                    school_id=staff.school_id,
                    staff_member_id=staff.id,
                    is_active=True,
                )
                db.add(user)
                db.flush()
            else:
                user.school_id = user.school_id or staff.school_id
                user.staff_member_id = user.staff_member_id or staff.id
                if not user.is_active:
                    user.is_active = True
            _assign_role(db, user, LEGACY_ROLE_MAP.get(staff.role_label or "teacher", "teacher"))
            paired.add(staff.email)

        for member in team_rows:
            user = db.query(AuthUser).filter(AuthUser.email == member.email).first()
            if not user:
                user = AuthUser(
                    firebase_uid=safe_legacy_uid(db, "team", member.id),
                    email=member.email,
                    school_id=None,
                    team_member_id=member.id,
                    is_active=True,
                )
                db.add(user)
                db.flush()
            else:
                user.team_member_id = user.team_member_id or member.id
                if not user.is_active:
                    user.is_active = True
            _assign_role(db, user, LEGACY_ROLE_MAP.get(member.role_label or "manager", "platform_manager"))
            paired.add(member.email)
        db.commit()
    except Exception as exc:  # pragma: no cover
        db.rollback()
        log.warning("auth_users backfill failed: %s", exc)


def assign_role_slug(db: Session, user_id: int, slug: str) -> None:
    role = db.query(Role).filter(Role.school_id.is_(None), Role.slug == slug).first()
    if not role:
        return
    exists = db.query(UserRole).filter(UserRole.user_id == user_id, UserRole.role_id == role.id).first()
    if not exists:
        db.add(UserRole(user_id=user_id, role_id=role.id))
        db.commit()

