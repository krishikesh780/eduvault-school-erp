"""Super Admin panel registry.

`GET /admin/panels` returns the sidebar the caller is actually allowed to see.
Visibility is decided on the server, so hiding a button is never the security
boundary (workspace rule) — but the client no longer hardcodes the menu either:
a new platform panel is a DB row.
"""

from __future__ import annotations

from typing import Any, Dict, List

from app.core.auth import get_current_actor, require_super_admin
from app.core.perm_codes import platform_codes
from app.db.database import get_db
from app.models.models import AdminPanel
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

router = APIRouter(tags=["admin-panels"])

# (key, label, path, icon, permission code, group, sort_order, external)
#
# Order is the Super Admin's daily priority, read top to bottom in two sections:
# "My Platform" (the platform's own surfaces and governance) then "Client
# Operations" (modules, money, the roster and the build tools). Live Site closes the rail
# with no header. The `permission` is a global catalog code (`platform.*`), never
# a role name and never the deprecated `manage_*` flag — the server filters on
# the caller's `/auth/me.permission_codes` set.
GROUP_PLATFORM = "My Platform"
GROUP_CLIENTS = "Client Operations"

PANEL_SEED: List[Dict[str, Any]] = [
    {"key": "my_website", "label": "Platform Website", "path": "/admin/saas-website", "icon": "Monitor", "permission": "platform.websites.manage", "group": GROUP_PLATFORM, "sort_order": 10},
    {"key": "automation", "label": "Automation & Emails", "path": "/admin/automation", "icon": "Workflow", "permission": "platform.automation.manage", "group": GROUP_PLATFORM, "sort_order": 20},
    {"key": "security", "label": "Security & Audit", "path": "/admin/security", "icon": "ShieldCheck", "permission": "platform.security.manage", "group": GROUP_PLATFORM, "sort_order": 30},
    {"key": "settings", "label": "Team & Settings", "path": "/admin/settings", "icon": "Settings", "permission": "platform.team.manage", "group": GROUP_PLATFORM, "sort_order": 40},
    {"key": "plugins", "label": "Plugins & Modules", "path": "/admin/plugins", "icon": "Blocks", "permission": "platform.tenants.manage", "group": GROUP_CLIENTS, "sort_order": 50},
    {"key": "billing", "label": "Billing & Subscriptions", "path": "/admin/billing", "icon": "ReceiptIndianRupee", "permission": "platform.billing.manage", "group": GROUP_CLIENTS, "sort_order": 60},
    {"key": "clients", "label": "Client Control", "path": "/admin/clients", "icon": "Building2", "permission": "platform.tenants.manage", "group": GROUP_CLIENTS, "sort_order": 70},
    {"key": "themes", "label": "Themes & Templates", "path": "/admin/themes", "icon": "Palette", "permission": "platform.themes.manage", "group": GROUP_CLIENTS, "sort_order": 80},
    {"key": "website_requests", "label": "Website Requests", "path": "/admin/website-requests", "icon": "Inbox", "permission": "platform.tenants.manage", "group": GROUP_CLIENTS, "sort_order": 90},
    {"key": "ai_studio", "label": "AI Studio", "path": "/admin/ai-studio", "icon": "Sparkles", "permission": "platform.ai_studio.manage", "group": GROUP_CLIENTS, "sort_order": 100},
    {"key": "live_site", "label": "Live Site", "path": "/site", "icon": "ExternalLink", "permission": "", "group": "", "sort_order": 110, "external": True},
]

# Panels seeded before the code migration. A row still carrying exactly the old
# legacy flag is rewritten once; an operator-edited value is left alone.
PANEL_PERMISSION_FIXES: Dict[str, Dict[str, str]] = {
    "clients": {"from": "manage_schools", "permission": "platform.tenants.manage"},
    "website_requests": {"from": "manage_schools", "permission": "platform.tenants.manage"},
    "plugins": {"from": "manage_schools", "permission": "platform.tenants.manage"},
    "my_website": {"from": "manage_saas_website", "permission": "platform.websites.manage"},
    "billing": {"from": "manage_billing", "permission": "platform.billing.manage"},
    "themes": {"from": "manage_themes", "permission": "platform.themes.manage"},
    "ai_studio": {"from": "manage_ai_studio", "permission": "platform.ai_studio.manage"},
    "automation": {"from": "manage_automation", "permission": "platform.automation.manage"},
    "security": {"from": "manage_security", "permission": "platform.security.manage"},
    "settings": {"from": "manage_team", "permission": "platform.team.manage"},
}

# Labels shipped by an earlier seed. Rows still carrying the old wording are
# refreshed on boot; a label an operator has edited by hand is left alone.
# Order is owned by the section migration below, not by this table.
PANEL_LABEL_FIXES: Dict[str, Dict[str, str]] = {
    "clients": {"from": "Clients & Schools", "label": "Client Control"},
    "my_website": {"from": "My Website", "label": "Platform Website"},
    "billing": {"from": "Billing & Plans", "label": "Billing & Subscriptions"},
    "themes": {"from": "Website Themes", "label": "Themes & Templates"},
    "automation": {"from": "Automation", "label": "Automation & Emails"},
    "security": {"from": "Security & Keys", "label": "Security & Audit"},
}


# Groups shipped by an earlier seed (or the column default). A row still sitting
# in one of them is moved into the two-section rail on boot; a group an operator
# has edited by hand is left alone.
LEGACY_GROUPS = {"", "Platform", "Site"}


def seed_admin_panels(db: Session) -> None:
    """Idempotent: insert missing panels, refresh legacy labels and old flags."""
    existing = {row[0] for row in db.query(AdminPanel.key).all()}
    added = False
    for panel in PANEL_SEED:
        if panel["key"] in existing:
            continue
        db.add(AdminPanel(**panel))
        added = True
    if added:
        db.commit()

    # One-time: panels seeded before the code migration gated on a `manage_*`
    # flag. Rewrite only that exact value so an operator's custom code stays.
    migrated = False
    for key, patch in PANEL_PERMISSION_FIXES.items():
        row = db.query(AdminPanel).filter(AdminPanel.key == key).first()
        if row is None or (row.permission or "") != patch["from"]:
            continue
        row.permission = patch["permission"]
        migrated = True
    if migrated:
        db.commit()

    fixed = False
    for key, patch in PANEL_LABEL_FIXES.items():
        row = db.query(AdminPanel).filter(AdminPanel.key == key).first()
        if row is None or (row.label or "") != patch["from"]:
            continue
        row.label = patch["label"]
        fixed = True
    if fixed:
        db.commit()

    # Section layout: rows still sitting in an old/default group move into the
    # seeded section, and every seeded row adopts the seeded order (the rail has
    # no editor, so `PANEL_SEED` is the authority — a custom `group` is kept and
    # only its position is left alone). Runs last so the label migration above
    # cannot leave an old sort_order behind.
    relaid = False
    for panel in PANEL_SEED:
        row = db.query(AdminPanel).filter(AdminPanel.key == panel["key"]).first()
        if row is None:
            continue
        if (row.group or "") in LEGACY_GROUPS and row.group != panel["group"]:
            row.group = panel["group"]
            row.sort_order = panel["sort_order"]
            relaid = True
            continue
        if row.group == panel["group"] and int(row.sort_order or 0) != panel["sort_order"]:
            row.sort_order = panel["sort_order"]
            relaid = True
    if relaid:
        db.commit()


@router.get("/admin/panels")
def admin_panels(actor: dict = Depends(require_super_admin), db: Session = Depends(get_db)):
    seed_admin_panels(db)
    rows = (
        db.query(AdminPanel)
        .filter(AdminPanel.is_active.is_(True))
        .order_by(AdminPanel.sort_order, AdminPanel.id)
        .all()
    )
    is_owner = actor["kind"] == "school" and actor["school"] and actor["school"].role == "super_admin"
    # The owner holds every platform code; a team member holds only its role's.
    codes = platform_codes() if is_owner else set(actor.get("perms") or ())
    items = [
        {
            "key": row.key,
            "label": row.label,
            "path": row.path,
            "icon": row.icon,
            "permission": row.permission or "",
            "sort_order": int(row.sort_order or 100),
            "group": row.group,
            "external": bool(row.external),
        }
        for row in rows
        if not row.permission or row.permission in codes
    ]
    return {"items": items}


@router.get("/auth/my-panels")
def my_panels(actor: dict = Depends(get_current_actor), db: Session = Depends(get_db)):
    """Same registry for non-owner platform roles (empty for tenant users)."""
    if actor["kind"] not in ("school", "team"):
        return {"items": []}
    school = actor.get("school")
    if actor["kind"] == "school" and (not school or school.role != "super_admin"):
        return {"items": []}
    return admin_panels(actor=actor, db=db)  # type: ignore[arg-type]
