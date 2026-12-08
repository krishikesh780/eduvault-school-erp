"""Super Admin panel registry.

`GET /admin/panels` returns the sidebar the caller is actually allowed to see.
Visibility is decided on the server, so hiding a button is never the security
boundary (workspace rule) — but the client no longer hardcodes the menu either:
a new platform panel is a DB row.
"""

from __future__ import annotations

from typing import Any, Dict, List

from app.core.auth import full_admin_perms, get_current_actor, legacy_perms_view, require_super_admin
from app.db.database import get_db
from app.models.models import AdminPanel
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

router = APIRouter(tags=["admin-panels"])

# (key, label, path, icon, permission, group, sort_order, external)
#
# Order is the Super Admin's daily priority: the client roster first, then the
# platform's own site, then money, then the design/build tools, then ops.
PANEL_SEED: List[Dict[str, Any]] = [
    {"key": "clients", "label": "Clients & Schools", "path": "/admin/clients", "icon": "Building2", "permission": "manage_schools", "sort_order": 10},
    {"key": "website_requests", "label": "Website Requests", "path": "/admin/website-requests", "icon": "Inbox", "permission": "manage_schools", "sort_order": 22},
    {"key": "my_website", "label": "Platform Website", "path": "/admin/saas-website", "icon": "Monitor", "permission": "manage_saas_website", "sort_order": 20},
    {"key": "billing", "label": "Billing & Subscriptions", "path": "/admin/billing", "icon": "ReceiptIndianRupee", "permission": "manage_billing", "sort_order": 25},
    {"key": "themes", "label": "Themes & Templates", "path": "/admin/themes", "icon": "Palette", "permission": "manage_themes", "sort_order": 30},
    {"key": "plugins", "label": "Plugins & Modules", "path": "/admin/plugins", "icon": "Blocks", "permission": "manage_schools", "sort_order": 32},
    {"key": "ai_studio", "label": "AI Studio", "path": "/admin/ai-studio", "icon": "Sparkles", "permission": "manage_ai_studio", "sort_order": 40},
    {"key": "automation", "label": "Automation & Emails", "path": "/admin/automation", "icon": "Workflow", "permission": "manage_automation", "sort_order": 50},
    {"key": "security", "label": "Security & Audit", "path": "/admin/security", "icon": "ShieldCheck", "permission": "manage_security", "sort_order": 60},
    {"key": "settings", "label": "Team & Settings", "path": "/admin/settings", "icon": "Settings", "permission": "manage_team", "sort_order": 70},
    {"key": "live_site", "label": "Live Site", "path": "/site", "icon": "ExternalLink", "permission": "", "group": "Site", "sort_order": 80, "external": True},
]

# Labels shipped by an earlier seed. Rows still carrying the old wording are
# refreshed on boot; a label an operator has edited by hand is left alone.
PANEL_LABEL_FIXES: Dict[str, Dict[str, str]] = {
    "clients": {"from": "Clients", "label": "Clients & Schools", "sort_order": 10},
    "my_website": {"from": "My Website", "label": "Platform Website", "sort_order": 20},
    "billing": {"from": "Billing & Plans", "label": "Billing & Subscriptions", "sort_order": 25},
    "themes": {"from": "Website Themes", "label": "Themes & Templates", "sort_order": 30},
    "ai_studio": {"from": "AI Studio", "label": "AI Studio", "sort_order": 40},
    "automation": {"from": "Automation", "label": "Automation & Emails", "sort_order": 50},
    "security": {"from": "Security & Keys", "label": "Security & Audit", "sort_order": 60},
    "settings": {"from": "Team & Settings", "label": "Team & Settings", "sort_order": 70},
    "live_site": {"from": "Live Site", "label": "Live Site", "sort_order": 80},
}


def seed_admin_panels(db: Session) -> None:
    """Idempotent: insert missing panels and refresh untouched legacy labels."""
    existing = {row[0] for row in db.query(AdminPanel.key).all()}
    added = False
    for panel in PANEL_SEED:
        if panel["key"] in existing:
            continue
        db.add(AdminPanel(**panel))
        added = True
    if added:
        db.commit()

    fixed = False
    for key, patch in PANEL_LABEL_FIXES.items():
        row = db.query(AdminPanel).filter(AdminPanel.key == key).first()
        if row is None or (row.label or "") != patch["from"]:
            continue
        if row.label != patch["label"] or int(row.sort_order or 0) != patch["sort_order"]:
            row.label = patch["label"]
            row.sort_order = patch["sort_order"]
            fixed = True
    if fixed:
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
    perms = full_admin_perms() if is_owner else legacy_perms_view(actor)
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
        if not row.permission or perms.get(row.permission)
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
