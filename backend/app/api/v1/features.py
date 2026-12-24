from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.audit import write_audit
from app.core.auth import (
    get_school_actor,
    require_admin_perm,
    school_is_approved,
    tenant_status,
)
from app.core.perm_codes import primary_code
from app.db.database import get_db
from app.models.models import FeatureModule, School, SchoolFeature, SchoolStaffMember
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(prefix="/features", tags=["Feature Modules"])

DEFAULT_MODULES: List[Dict[str, Any]] = [
    {
        "module_key": "overview",
        "label": "Overview",
        "group_label": "Platform",
        "icon": "LayoutDashboard",
        "path": "/dashboard",
        "permission": "",
        "description": "Business KPI dashboard — the first screen after login for every category.",
        "is_core": True,
        "sort_order": 10,
    },
    {
        "module_key": "admissions",
        "label": "Admissions",
        "group_label": "Campus",
        "icon": "ClipboardList",
        "path": "/admissions",
        "permission": "manage_students",
        "description": "Enquiry pipeline, walk-in admissions and 1-click enrollment.",
        "is_core": True,
        "sort_order": 20,
    },
    {
        "module_key": "students",
        "label": "Students",
        "group_label": "Campus",
        "icon": "Users",
        "path": "/students",
        "permission": "manage_students",
        "description": "Searchable directory with profiles and CSV export.",
        "is_core": True,
        "sort_order": 30,
    },
    {
        "module_key": "attendance",
        "label": "Attendance",
        "group_label": "Campus",
        "icon": "CheckSquare",
        "path": "/attendance",
        "permission": "manage_attendance",
        "description": "Class-wise daily attendance register with bulk marking.",
        "is_core": True,
        "sort_order": 40,
    },
    {
        "module_key": "fees",
        "label": "Fee Management",
        "group_label": "Finance",
        "icon": "IndianRupee",
        "path": "/fees",
        "permission": "manage_fees",
        "description": "Fee register, receipts and installment collection.",
        "is_core": True,
        "sort_order": 50,
    },
    {
        "module_key": "automation",
        "label": "Fee Automation",
        "group_label": "Finance",
        "icon": "BellRing",
        "path": "/automation",
        "permission": "manage_fees",
        "description": "Automated fee reminders over email and WhatsApp.",
        "is_core": False,
        "sort_order": 60,
    },
    # -- Pharmacy vertical (enabled per client by Super Admin) ----------------
    {
        "module_key": "inventory",
        "label": "Stock & Batches",
        "group_label": "Stock",
        "icon": "Package",
        "path": "/pharmacy/inventory",
        "permission": "inventory.read",
        "description": "Medicine stock with batch numbers, expiry and low-stock alerts.",
        "is_core": False,
        "sort_order": 52,
    },
    {
        "module_key": "purchases",
        "label": "Purchase Bills",
        "group_label": "Stock",
        "icon": "Truck",
        "path": "/pharmacy/purchases",
        "permission": "purchases.read",
        "description": "Supplier bills — upload a PDF, review the extracted rows, save.",
        "is_core": False,
        "sort_order": 53,
    },
    {
        "module_key": "sales",
        "label": "Sales Bills",
        "group_label": "Billing",
        "icon": "ReceiptIndianRupee",
        "path": "/pharmacy/sales",
        "permission": "sales.read",
        "description": "Counter sales bills that draw stock down from the chosen batch.",
        "is_core": False,
        "sort_order": 54,
    },
    {
        "module_key": "catalog",
        "label": "Public Price List",
        "group_label": "Growth",
        "icon": "QrCode",
        "path": "/pharmacy/catalog",
        "permission": "catalog.read",
        "description": "Publish a draft price list to your website and share it as a QR code.",
        "is_core": False,
        "sort_order": 55,
    },
    {
        "module_key": "compliance",
        "label": "Compliance & Licences",
        "group_label": "Growth",
        "icon": "ShieldCheck",
        "path": "/pharmacy/compliance",
        "permission": "compliance.read",
        "description": "UP FSDA disclosures — drug licence, pharmacist, premises, stock and PTR/PTC.",
        "is_core": False,
        "sort_order": 56,
    },
    {
        "module_key": "website",
        "label": "My Website",
        "group_label": "Platform",
        "icon": "Globe",
        "path": "/website-setup",
        "permission": "manage_website",
        "description": "Public website, themes, pages and media for this business.",
        "is_core": True,
        "sort_order": 70,
    },
    {
        "module_key": "notices",
        "label": "Announcement / Update",
        "group_label": "Platform",
        "icon": "Megaphone",
        "path": "/notices",
        "permission": "manage_notices",
        "description": "Publish announcements and updates to the public website.",
        "is_core": False,
        "sort_order": 80,
    },
    {
        "module_key": "inquiries",
        "label": "Lead / Enquiry",
        "group_label": "Platform",
        "icon": "Inbox",
        "path": "/inquiries",
        "permission": "manage_inquiries",
        "description": "Contact, consultation and admission forms — every lead from the public website.",
        "is_core": False,
        "sort_order": 90,
    },
    {
        "module_key": "staff",
        "label": "Staff & Roles",
        "group_label": "Platform",
        "icon": "UserCog",
        "path": "/staff",
        "permission": "manage_staff",
        "description": "Invite staff, assign roles and control who can open each module.",
        "is_core": True,
        "sort_order": 95,
    },
]

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,58}$")

# A brand-new client gets only these modules until Super Admin ticks more.
MINIMUM_MODULE_KEYS = {"overview", "website", "notices", "inquiries", "staff"}


class ModuleIn(BaseModel):
    label: str
    group_label: Optional[str] = "Campus"
    icon: Optional[str] = "LayoutGrid"
    path: Optional[str] = ""
    permission: Optional[str] = ""
    description: Optional[str] = ""
    is_active: bool = True
    default_enabled: bool = True
    sort_order: Optional[int] = 100
    module_key: Optional[str] = ""


class ModuleUpdateIn(ModuleIn):
    # Partial updates: only the fields actually provided are applied.
    label: Optional[str] = None
    is_active: Optional[bool] = None
    default_enabled: Optional[bool] = None
    config: Optional[Dict[str, Any]] = None


class SchoolFeatureSetIn(BaseModel):
    enabled_keys: List[str] = []


class ModuleReorderIn(BaseModel):
    ordered_ids: List[int] = []


class ModuleAssignIn(BaseModel):
    scope: str = "all"  # "all" | "selected"
    school_ids: List[int] = []
    enabled: bool = True
    clear_overrides: bool = False
    set_default: bool = False


class ModuleAssignAllIn(BaseModel):
    enabled_keys: List[str] = []
    # Optional category scope: only clients of this industry are updated, and
    # only these keys are touched (so a gym's modules are never overwritten).
    category: Optional[str] = None
    scope_keys: List[str] = []


def seed_feature_modules(db: Session) -> None:
    """Ensure every built-in client module exists, and heal stale seed metadata.

    Insert is additive (`is_active` / `default_enabled` / `sort_order` / `config_json`
    stay as configured). The metadata pass only fills *empty or placeholder* values,
    so a Super Admin's own label/icon/description edits are never overwritten — but
    rows created by an older seed stop rendering as a generic "LayoutGrid" tile.
    """
    existing = {m.module_key: m for m in db.query(FeatureModule).all()}
    changed = False
    for row in DEFAULT_MODULES:
        current = existing.get(row["module_key"])
        if current is None:
            db.add(
                FeatureModule(
                    **{
                        **row,
                        "default_enabled": row["module_key"] in MINIMUM_MODULE_KEYS,
                    }
                )
            )
            changed = True
            continue
        for field in ("label", "description", "icon", "group_label", "path", "permission"):
            stored = (getattr(current, field) or "").strip()
            wanted = str(row.get(field) or "").strip()
            if not wanted or stored == wanted:
                continue
            # Notices and Inquiries were seeded on `manage_website` before they
            # got their own permissions. Rewrite exactly that stale value once;
            # any other stored value is a Super Admin choice and stays.
            if field == "permission" and stored == "manage_website" and wanted.startswith("manage_"):
                setattr(current, field, wanted)
                changed = True
                continue
            stale = _STALE_MODULE_META.get(row["module_key"], {}).get(field) or set()
            # Placeholders from older seeds, or the previous shipped parent wording.
            if stored and stored not in stale and not (field == "icon" and stored == "LayoutGrid"):
                continue
            setattr(current, field, wanted)
            changed = True
    # One-time baseline heal: the earlier seed defaulted notices/inquiries to OFF,
    # so a brand-new client could open neither Notice Board nor Enquiry Desk even
    # though every essential role needs them. Only the *default* is rewritten —
    # a tenant's own school_features override always wins (e.g. DPIA notices:off),
    # and the marker stops a later Super Admin choice from being undone.
    for key in ("notices", "inquiries"):
        current = existing.get(key)
        if current is None or bool(current.default_enabled):
            continue
        try:
            cfg_data = json.loads(current.config_json or "{}")
        except Exception:
            cfg_data = {}
        if not isinstance(cfg_data, dict):
            cfg_data = {}
        if cfg_data.get("baseline_healed"):
            continue
        current.default_enabled = True
        cfg_data["baseline_healed"] = True
        current.config_json = json.dumps(cfg_data)
        changed = True

    if changed:
        db.commit()


def _module_config(m: FeatureModule) -> Dict[str, Any]:
    try:
        data = json.loads(m.config_json or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def module_config(db: Session, module_key: str) -> Dict[str, Any]:
    """Per-module settings saved by Super Admin in the Module Catalog."""
    m = db.query(FeatureModule).filter(FeatureModule.module_key == module_key).first()
    return _module_config(m) if m else {}


# Previous shipped wording. Heal only these values so a Super Admin rename stays.
_STALE_MODULE_META: Dict[str, Dict[str, set]] = {
    "overview": {
        "group_label": {"Campus"},
        "description": {"Campus KPI dashboard with admissions, attendance and fee summary."},
    },
    "website": {
        "label": {"AI Website Builder"},
        "group_label": {"Growth", "Campus"},
        "description": {"AI website builder — pick a theme, generate every page in 1 click, edit anytime."},
    },
    "notices": {
        "label": {"Notice Board"},
        "group_label": {"Communication"},
        "description": {"Publish exam, result, event & circular notices to the school website."},
    },
    "inquiries": {
        "label": {"Inquiries", "Enquiry Desk"},
        "group_label": {"Communication"},
        "description": {"Admission enquiry inbox — every lead from the public website, with 1-click convert."},
    },
    "students": {
        "label": {"Students & Notices"},
        "description": {
            "Paginated student directory, CSV export and live notices.",
            "Paginated student directory, CSV export and live notices",
        },
    },
}

_SEED_BY_KEY: Dict[str, Dict[str, Any]] = {row["module_key"]: row for row in DEFAULT_MODULES}


def _module_out(m: FeatureModule, enabled: Optional[bool] = None) -> dict:
    """Serialize one registry row for the client sidebar / Super Admin console.

    `label_custom` / `group_custom` say whether the Super Admin has overridden
    the shipped seed wording. The client sidebar only lets a business-category
    label win while the registry still carries the untouched seed value.
    """
    seed = _SEED_BY_KEY.get(m.module_key) or {}

    def _custom(field: str, default: str) -> bool:
        stored = (getattr(m, field) or "").strip()
        return bool(stored) and stored != str(seed.get(field) or default).strip()

    out = {
        "id": m.id,
        "module_key": m.module_key,
        "label": m.label,
        "group_label": m.group_label or "Campus",
        "icon": m.icon or "LayoutGrid",
        "path": m.path or f"/module/{m.module_key}",
        "permission": m.permission or "",
        # The code the sidebar / guards actually test. `permission` above is the
        # deprecated legacy flag kept one release for older clients.
        "permission_code": primary_code(m.permission or ""),
        "description": m.description or "",
        "is_active": bool(m.is_active),
        "is_core": bool(m.is_core),
        "default_enabled": bool(m.default_enabled),
        "sort_order": int(m.sort_order or 100),
        "config": _module_config(m),
        "label_custom": _custom("label", ""),
        "group_custom": _custom("group_label", "Campus"),
    }
    if enabled is not None:
        out["enabled"] = bool(enabled)
    return out


def _school_feature_map(db: Session, school_id: int) -> Dict[str, bool]:
    rows = db.query(SchoolFeature).filter(SchoolFeature.school_id == school_id).all()
    return {r.module_key: bool(r.is_enabled) for r in rows}


def _plan_module_keys(db: Session, school: School):
    """Module keys the client's plan includes, or None when no plan is assigned.

    `None` = the plan system does not constrain this tenant (keeps pre-billing
    clients working); a set = hard entitlement the sidebar and API enforce.
    Plugins-console sandboxes are platform QA tenants: they are gated only by
    their own SchoolFeature rows, never by a client plan.
    """
    from app.core.plugin_registry import is_sandbox_school

    if is_sandbox_school(school):
        return None
    try:
        from app.core import plans as P

        category = (school.business_category or "school")
        keys, meta = P.resolve_plan_modules(db, school.id, category)
        if meta.get("assigned"):
            return set(keys)
        # No plan is not unlimited access. The Free floor is the entitlement,
        # so leftover paid module flags cannot come back after an unassign.
        from app.models.models import BillingPlan

        free = db.query(BillingPlan).filter(BillingPlan.code == P.ENTRY_PLAN_CODE).first()
        if free is None:
            return set()
        limits = P.parse_limits(getattr(free, "limits_json", None), P.default_limits_for_code(P.ENTRY_PLAN_CODE))
        return set(P.plan_modules_for_category(free, category, db, limits))
    except Exception:  # noqa: BLE001 - never let billing break the app
        return None


# Public alias: callers computing many module flags resolve the plan once.
plan_module_keys = _plan_module_keys


def module_enabled_for_school(db: Session, school: School, module_key: str, plan_keys=None) -> bool:
    """Single source of truth: global kill-switch + tenant approval + per-school override + default."""
    if not school or getattr(school, "role", "") == "super_admin":
        return True
    # Unapproved tenants (self-registered, pending/rejected/suspended) get nothing.
    if not school_is_approved(school):
        return False
    from app.core.catalog import allowed_modules_for_category

    if module_key not in allowed_modules_for_category(db, school.business_category or "school"):
        return False
    # Plan entitlement: a module the plan does not include is off, no matter the
    # per-school toggle (the toggle can only narrow, never widen the plan).
    if plan_keys is None:
        plan_keys = _plan_module_keys(db, school)
    if plan_keys is not None and module_key not in plan_keys:
        return False
    module = db.query(FeatureModule).filter(FeatureModule.module_key == module_key).first()
    if not module or not module.is_active:
        return False
    row = (
        db.query(SchoolFeature)
        .filter(SchoolFeature.school_id == school.id, SchoolFeature.module_key == module_key)
        .first()
    )
    if row is not None:
        return bool(row.is_enabled)
    return bool(module.default_enabled)


def require_feature(module_key: str):
    """Server-side feature gate — the UI hiding a module is never the security boundary."""

    def _dep(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)) -> bool:
        if not module_enabled_for_school(db, actor.get("school"), module_key):
            raise HTTPException(
                status_code=403,
                detail=f"The '{module_key}' module is disabled for this school. Contact your administrator.",
            )
        return True

    return _dep


# ============================ CLIENT SIDEBAR ============================

@router.get("/my")
def my_feature_modules(
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    """Sidebar modules available to the signed-in school / staff member."""
    school: School = actor["school"]
    if school.role == "super_admin":
        active = db.query(FeatureModule).filter(FeatureModule.is_active.is_(True)).order_by(
            FeatureModule.sort_order.asc(), FeatureModule.id.asc()
        ).all()
        return {"modules": [_module_out(m, True) for m in active]}

    seed_feature_modules(db)
    # Pending / rejected / suspended tenants get no modules at all until approved.
    if not school_is_approved(school):
        return {"modules": [], "status": tenant_status(school)}
    overrides = _school_feature_map(db, school.id)
    plan_keys = _plan_module_keys(db, school)
    perms = actor.get("permissions") or {}
    is_owner = actor["kind"] == "school"
    from app.core.catalog import allowed_modules_for_category

    allowed = set(allowed_modules_for_category(db, school.business_category or "school"))

    modules = (
        db.query(FeatureModule)
        .filter(FeatureModule.is_active.is_(True))
        .order_by(FeatureModule.sort_order.asc(), FeatureModule.id.asc())
        .all()
    )
    out = []
    for m in modules:
        if m.module_key not in allowed:
            continue
        enabled = overrides.get(m.module_key, bool(m.default_enabled))
        if not enabled:
            continue
        if plan_keys is not None and m.module_key not in plan_keys:
            continue
        if m.permission and not is_owner and not perms.get(m.permission):
            continue
        out.append(_module_out(m, True))
    from app.core.catalog import catalog_map, label_overrides

    cat = (school.business_category or "school").strip().lower()
    labels = label_overrides(db, cat)
    groups = dict((catalog_map(db).get(cat) or {}).get("module_groups") or {})
    for item in out:
        if not item.get("label_custom"):
            item["label"] = labels.get(item["module_key"], item["label"])
        if not item.get("group_custom"):
            item["group_label"] = groups.get(item["module_key"], item["group_label"])
    return {"modules": out}


# ========================= SUPER ADMIN CONTROL =========================

@router.get("/admin/modules")
def admin_list_modules(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    seed_feature_modules(db)
    modules = db.query(FeatureModule).order_by(
        FeatureModule.sort_order.asc(), FeatureModule.id.asc()
    ).all()
    return {
        "modules": [_module_out(m) for m in modules],
        "groups": sorted({(m.group_label or "Campus") for m in modules}),
    }


@router.post("/admin/modules")
def admin_create_module(
    body: ModuleIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    label = (body.label or "").strip()
    if not label:
        raise HTTPException(status_code=400, detail="Module label is required.")

    raw_key = (body.module_key or label).strip().lower()
    key = re.sub(r"[^a-z0-9]+", "-", raw_key).strip("-")[:58]
    if not SLUG_RE.match(key):
        raise HTTPException(status_code=400, detail="Module key must be 2-60 characters (a-z, 0-9, -).")
    if db.query(FeatureModule).filter(FeatureModule.module_key == key).first():
        raise HTTPException(status_code=409, detail=f"Module key '{key}' already exists.")

    module = FeatureModule(
        module_key=key,
        label=label[:80],
        group_label=(body.group_label or "Campus").strip()[:60],
        icon=(body.icon or "LayoutGrid").strip()[:60],
        path=(body.path or "").strip()[:160] or f"/module/{key}",
        permission=(body.permission or "").strip()[:60],
        description=(body.description or "").strip()[:240],
        is_active=bool(body.is_active),
        default_enabled=bool(body.default_enabled),
        is_core=False,
        sort_order=int(body.sort_order or 100),
    )
    db.add(module)
    db.commit()
    db.refresh(module)
    return {"module": _module_out(module), "message": f"Module '{label}' added to client dashboards."}


@router.put("/admin/modules/{module_id}")
def admin_update_module(
    module_id: int,
    body: ModuleUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    module = db.query(FeatureModule).filter(FeatureModule.id == module_id).first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found.")

    # Partial update: only fields explicitly sent by the client are applied.
    sent = set(body.model_fields_set)

    if (body.label or "").strip():
        module.label = body.label.strip()[:80]
    if "group_label" in sent and body.group_label is not None:
        module.group_label = (body.group_label or "Campus").strip()[:60]
    if "icon" in sent and body.icon is not None:
        module.icon = (body.icon or "LayoutGrid").strip()[:60]
    if "path" in sent and body.path is not None and body.path.strip():
        module.path = body.path.strip()[:160]
    if "permission" in sent and body.permission is not None:
        module.permission = (body.permission or "").strip()[:60]
    if "description" in sent and body.description is not None:
        module.description = (body.description or "").strip()[:240]
    if "is_active" in sent and body.is_active is not None:
        module.is_active = bool(body.is_active)
    if "default_enabled" in sent and body.default_enabled is not None:
        module.default_enabled = bool(body.default_enabled)
    if "sort_order" in sent and body.sort_order is not None:
        module.sort_order = int(body.sort_order)
    if "config" in sent and body.config is not None:
        module.config_json = json.dumps(body.config or {}, ensure_ascii=False)

    db.commit()
    db.refresh(module)
    return {"module": _module_out(module), "message": "Module updated."}


@router.delete("/admin/modules/{module_id}")
def admin_delete_module(
    module_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    module = db.query(FeatureModule).filter(FeatureModule.id == module_id).first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found.")
    if module.is_core:
        raise HTTPException(status_code=400, detail="Core modules cannot be deleted — deactivate them instead.")

    db.query(SchoolFeature).filter(SchoolFeature.module_key == module.module_key).delete()
    db.delete(module)
    db.commit()
    return {"message": f"Module '{module.label}' removed."}


@router.get("/admin/schools/{school_id}")
def admin_school_features(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")
    seed_feature_modules(db)
    overrides = _school_feature_map(db, school_id)
    modules = db.query(FeatureModule).order_by(
        FeatureModule.sort_order.asc(), FeatureModule.id.asc()
    ).all()
    return {
        "school": {
            "id": school.id,
            "school_name": school.school_name,
            "board": school.board or "CBSE",
            "city": school.city or "",
            "is_active": bool(school.is_active),
        },
        "modules": [
            _module_out(m, overrides.get(m.module_key, bool(m.default_enabled))) for m in modules
        ],
    }


@router.put("/admin/schools/{school_id}")
def admin_set_school_features(
    school_id: int,
    body: SchoolFeatureSetIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")

    valid_keys = {m.module_key for m in db.query(FeatureModule).all()}
    enabled = {k for k in body.enabled_keys if k in valid_keys}

    existing = {r.module_key: r for r in db.query(SchoolFeature).filter(SchoolFeature.school_id == school_id).all()}
    for m in db.query(FeatureModule).all():
        row = existing.get(m.module_key)
        if row:
            row.is_enabled = m.module_key in enabled
        else:
            db.add(SchoolFeature(school_id=school_id, module_key=m.module_key, is_enabled=m.module_key in enabled))
    db.commit()
    # Module switches are a commercial/security boundary: always audited.
    member = actor.get("member")
    actor_id = actor.get("user").id if actor.get("user") else (member.id if member else None)
    try:
        write_audit(
            db,
            "admin.school.features_updated",
            actor_user_id=actor_id,
            school_id=school.id,
            target=school.email,
            meta={"enabled_keys": sorted(enabled), "count": len(enabled)},
        )
    except Exception:  # noqa: BLE001 — audit must never break the action
        pass
    return {"message": f"{len(enabled)} modules enabled for {school.school_name}.", "enabled_keys": sorted(enabled)}


@router.post("/admin/modules/reorder")
def admin_reorder_modules(
    body: ModuleReorderIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Persist drag-and-drop sidebar order. Sends the full ordered id list."""
    ids = [int(i) for i in (body.ordered_ids or [])]
    if not ids:
        raise HTTPException(status_code=400, detail="ordered_ids is required.")
    if len(set(ids)) != len(ids):
        raise HTTPException(status_code=400, detail="Duplicate module ids in payload.")

    modules = {m.id: m for m in db.query(FeatureModule).all()}
    missing = [i for i in ids if i not in modules]
    if missing:
        raise HTTPException(status_code=404, detail=f"Unknown module ids: {missing}")

    for idx, module_id in enumerate(ids):
        modules[module_id].sort_order = (idx + 1) * 10

    # Any module not present in the payload keeps a stable slot after the list.
    tail = (len(ids) + 1) * 10
    for module_id, module in modules.items():
        if module_id not in ids:
            module.sort_order = tail
            tail += 10

    db.commit()
    ordered = (
        db.query(FeatureModule)
        .order_by(FeatureModule.sort_order.asc(), FeatureModule.id.asc())
        .all()
    )
    return {
        "message": "Sidebar order updated.",
        "modules": [_module_out(m) for m in ordered],
    }


@router.post("/admin/modules/{module_id}/assign")
def admin_assign_module(
    module_id: int,
    body: ModuleAssignIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Assign / unassign a module to every client or to individually picked clients."""
    module = db.query(FeatureModule).filter(FeatureModule.id == module_id).first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found.")

    q = db.query(School).filter(School.role != "super_admin")
    if body.scope == "selected":
        if not body.school_ids:
            raise HTTPException(status_code=400, detail="Pick at least one client school.")
        q = q.filter(School.id.in_(body.school_ids))
    schools = q.all()

    for school in schools:
        row = (
            db.query(SchoolFeature)
            .filter(SchoolFeature.school_id == school.id, SchoolFeature.module_key == module.module_key)
            .first()
        )
        if body.clear_overrides:
            if row:
                db.delete(row)
            continue
        if row:
            row.is_enabled = bool(body.enabled)
        else:
            db.add(
                SchoolFeature(
                    school_id=school.id,
                    module_key=module.module_key,
                    is_enabled=bool(body.enabled),
                )
            )

    if body.set_default and body.scope == "all" and not body.clear_overrides:
        module.default_enabled = bool(body.enabled)

    db.commit()
    verb = "cleared overrides for" if body.clear_overrides else ("enabled for" if body.enabled else "disabled for")
    return {
        "message": f"Module '{module.label}' {verb} {len(schools)} client school(s).",
        "module_key": module.module_key,
        "schools": len(schools),
        "enabled": bool(body.enabled) and not body.clear_overrides,
    }


@router.post("/admin/schools-apply-all")
def admin_apply_features_to_all(
    body: ModuleAssignAllIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Apply one checked module list to every client school (tick the 'All clients' box)."""
    all_modules = db.query(FeatureModule).all()
    valid = {m.module_key for m in all_modules if m.is_active}
    enabled = {k for k in (body.enabled_keys or []) if k in valid}
    scope_keys = {k for k in (body.scope_keys or []) if k in valid}
    category = (body.category or "").strip().lower()

    schools = db.query(School).filter(School.role != "super_admin").all()
    if category:
        schools = [s for s in schools if (s.business_category or "school").strip().lower() == category]
    for school in schools:
        existing = {
            r.module_key: r
            for r in db.query(SchoolFeature).filter(SchoolFeature.school_id == school.id).all()
        }
        for m in all_modules:
            if m.module_key not in valid:
                continue
            # Category-scoped bulk apply never touches modules outside that vertical.
            if scope_keys and m.module_key not in scope_keys:
                continue
            row = existing.get(m.module_key)
            if row:
                row.is_enabled = m.module_key in enabled
            else:
                db.add(
                    SchoolFeature(
                        school_id=school.id,
                        module_key=m.module_key,
                        is_enabled=m.module_key in enabled,
                    )
                )
    db.commit()
    return {
        "message": f"{len(enabled)} modules applied to all {len(schools)} client school(s).",
        "enabled_keys": sorted(enabled),
        "schools": len(schools),
    }


@router.post("/admin/schools/{school_id}/reset")
def admin_reset_school_features(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")
    db.query(SchoolFeature).filter(SchoolFeature.school_id == school_id).delete()
    db.commit()
    return {"message": f"{school.school_name} reset to default modules."}


# ==================== TENANT APPROVAL (self-registration) ====================

class SchoolApprovalIn(BaseModel):
    action: str  # approve | reject | suspend | restore
    note: Optional[str] = ""


def _pending_school_out(s: School) -> dict:
    return {
        "id": s.id,
        "school_name": s.school_name,
        "principal_name": s.principal_name,
        "email": s.email,
        "phone": s.phone or "",
        "city": s.city or "",
        "board": s.board or "CBSE",
        "affiliation_no": s.affiliation_no or "",
        "status": tenant_status(s),
        "review_note": s.review_note or "",
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


@router.get("/admin/pending-schools")
def admin_pending_schools(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Self-registered tenants waiting for (or denied) platform approval."""
    rows = (
        db.query(School)
        .filter(School.role != "super_admin", School.status != "active")
        .order_by(School.created_at.asc())
        .all()
    )
    # Legacy rows created before the status column existed.
    legacy = (
        db.query(School)
        .filter(School.role != "super_admin", School.status.is_(None))
        .all()
    )
    return {
        "pending": [_pending_school_out(s) for s in rows],
        "legacy_active": len(legacy),
        "count": len(rows),
    }


@router.put("/admin/schools/{school_id}/approval")
def admin_set_school_approval(
    school_id: int,
    body: SchoolApprovalIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Approve / reject / suspend a tenant. This is the only way a self-registered
    school unlocks the ERP, website builder and admissions modules."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    action = (body.action or "").strip().lower()
    note = (body.note or "").strip()[:500]

    if action == "approve":
        school.status = "active"
        school.is_active = True
        school.approved_at = datetime.now(timezone.utc)
        school.review_note = note
        message = f"{school.school_name} approved — full access unlocked."
    elif action == "reject":
        school.status = "rejected"
        school.review_note = note or "Registration did not meet verification requirements."
        message = f"{school.school_name} rejected."
    elif action == "suspend":
        school.status = "suspended"
        school.is_active = False
        school.review_note = note
        message = f"{school.school_name} suspended."
    elif action == "restore":
        school.status = "active"
        school.is_active = True
        school.approved_at = school.approved_at or datetime.now(timezone.utc)
        school.review_note = note
        message = f"{school.school_name} restored to active."
    else:
        raise HTTPException(status_code=400, detail="Action must be approve, reject, suspend or restore.")

    db.commit()
    db.refresh(school)

    member = actor.get("member")
    actor_id = actor.get("user").id if actor.get("user") else (member.id if member else None)
    try:
        write_audit(
            db,
            f"admin.school.{action}",
            actor_user_id=actor_id,
            school_id=school.id,
            target=school.email,
            meta={"status": school.status, "note": school.review_note},
        )
    except Exception:  # noqa: BLE001 — audit must never break the action
        pass

    return {"school": _pending_school_out(school), "message": message}


@router.get("/admin/overview")
def admin_features_overview(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    seed_feature_modules(db)
    modules = db.query(FeatureModule).order_by(
        FeatureModule.sort_order.asc(), FeatureModule.id.asc()
    ).all()
    schools = (
        db.query(School)
        .filter(School.role != "super_admin")
        .order_by(School.school_name.asc())
        .all()
    )
    # Plugin sandboxes are QA tenants created by the Plugins console, not clients.
    from app.core.plugin_registry import is_sandbox_school

    schools = [s for s in schools if not is_sandbox_school(s)]
    all_overrides = db.query(SchoolFeature).all()
    by_school: Dict[int, Dict[str, bool]] = {}
    for row in all_overrides:
        by_school.setdefault(row.school_id, {})[row.module_key] = bool(row.is_enabled)

    staff_counts = {}
    for staff in db.query(SchoolStaffMember).all():
        staff_counts[staff.school_id] = staff_counts.get(staff.school_id, 0) + 1

    school_rows = [
        {
            "id": s.id,
            "school_name": s.school_name,
            "board": s.board or "CBSE",
            "city": s.city or "",
            "is_active": bool(s.is_active),
            "status": tenant_status(s),
            "review_note": s.review_note or "",
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "staff_count": staff_counts.get(s.id, 0),
            "enabled_keys": [
                m.module_key
                for m in modules
                if by_school.get(s.id, {}).get(m.module_key, bool(m.default_enabled))
            ],
        }
        for s in schools
    ]

    module_rows = []
    for m in modules:
        out = _module_out(m)
        out["enabled_count"] = sum(
            1 for s in schools
            if by_school.get(s.id, {}).get(m.module_key, bool(m.default_enabled))
        )
        module_rows.append(out)

    # Pharmacy adoption: tenants of that vertical with at least one store module
    # switched on (the Super Admin console shows this as the vertical's usage).
    pharmacy_keys = ("inventory", "purchases", "sales", "catalog", "compliance")
    defaults = {m.module_key: bool(m.default_enabled) for m in modules}
    pharmacy_clients = sum(
        1
        for s in schools
        if (s.business_category or "").strip().lower() == "pharmacy"
        and any(by_school.get(s.id, {}).get(k, defaults.get(k, False)) for k in pharmacy_keys)
    )

    return {
        "modules": module_rows,
        "schools": school_rows,
        "stats": {
            "total_modules": len(modules),
            "active_modules": sum(1 for m in modules if m.is_active),
            "custom_modules": sum(1 for m in modules if not m.is_core),
            "total_schools": len(schools),
            "pending_schools": sum(1 for s in schools if tenant_status(s) != "active"),
            "pharmacy_clients": pharmacy_clients,
        },
    }
