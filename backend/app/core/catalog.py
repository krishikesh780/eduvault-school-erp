"""Website category catalog — DB-backed single source of truth.

Before this module, every industry vertical was copy-pasted across ~10 files:
`core/site_categories.py` (labels), the frontend `MATRIX`/`LABELS`/`GROUPS`
module maps, `NEW_CATEGORY_LABELS`, the theme-wizard maps and `_CATEGORY_HINTS`
in `api/v1/website.py`. Adding a vertical meant editing all of them.

Now one `website_categories` row (with `config_json`) drives:
- the Super Admin client-control module matrix + per-industry module wording,
- the theme designer category pickers and stock-asset briefs,
- the public marketing portfolio and hero counters.

A new industry is a DB row, never a code change.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from app.core.notice_copy import notice_copy_for
from app.core.site_categories import CATEGORIES
from app.core.staff_vocab import staff_vocab_for
from app.models.models import FeatureModule, WebsiteCategory, WebsiteTheme
from sqlalchemy.orm import Session

# Keys every vertical can use. Plan entitlements still strip `inquiries` on Free.
BASE_MODULES: List[str] = ["overview", "website", "notices", "inquiries", "staff"]

# Structural config per category (labels/groups only where wording changes).
_STRUCTURE: Dict[str, Dict[str, Any]] = {
    "school": {
        "emoji": "🏫",
        "edu": True,
        "module_keys": ["admissions", "students", "attendance", "fees", "automation"],
        "module_labels": {"notices": "Notice Board"},
        "module_groups": {
            "admissions": "Campus",
            "students": "Campus",
            "attendance": "Campus",
            "fees": "Finance",
            "automation": "Finance",
        },
    },
    "coaching": {
        "emoji": "🎯",
        "edu": True,
        "module_keys": ["admissions", "students", "attendance", "fees", "automation"],
        "module_labels": {"students": "Students", "fees": "Fee Management", "notices": "Notice Board"},
        "module_groups": {
            "admissions": "Campus",
            "students": "Campus",
            "attendance": "Campus",
            "fees": "Finance",
            "automation": "Finance",
        },
    },
    "university": {
        "emoji": "🎓",
        "edu": True,
        "module_keys": ["admissions", "students", "fees"],
        "module_labels": {"students": "Students", "fees": "Fee Management", "notices": "Notice Board"},
        "module_groups": {"admissions": "Campus", "students": "Campus", "fees": "Finance"},
    },
    "gym": {
        "emoji": "🏋",
        "edu": False,
        "module_keys": ["students", "attendance", "fees"],
        "module_labels": {
            "students": "Members",
            "attendance": "Class Attendance",
            "fees": "Membership Billing",
            "admissions": "Memberships",
            "notices": "Announcements",
            "inquiries": "Leads",
        },
        "module_groups": {"students": "Members", "attendance": "Operations", "fees": "Finance"},
    },
    "hospital": {
        "emoji": "🏥",
        "edu": False,
        "module_keys": ["admissions", "fees"],
        "module_labels": {
            "admissions": "Appointments",
            "students": "Patients",
            "fees": "Billing",
            "notices": "Announcements",
            "inquiries": "Patient Enquiries",
        },
        "module_groups": {"admissions": "Operations", "fees": "Finance"},
    },
    "tax": {
        "emoji": "🧾",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Client Intake",
            "notices": "Announcements",
            "inquiries": "Leads",
        },
        "module_groups": {},
    },
    "digital_marketing": {
        "emoji": "📣",
        "edu": False,
        "module_keys": [],
        "module_labels": {"admissions": "Leads & Proposals", "notices": "Announcements", "inquiries": "Leads"},
        "module_groups": {},
    },
    "real_estate": {
        "emoji": "🏘",
        "edu": False,
        "module_keys": [],
        "module_labels": {"admissions": "Site Visits", "notices": "Announcements", "inquiries": "Leads"},
        "module_groups": {},
    },
    "pharmacy": {
        "emoji": "💊",
        "edu": False,
        "module_keys": ["inventory", "purchases", "sales", "catalog", "compliance"],
        "module_labels": {
            "inventory": "Stock & Batches",
            "purchases": "Purchase Bills",
            "sales": "Sales Bills",
            "catalog": "Public Price List",
            "compliance": "Compliance & Licences",
            "admissions": "Orders & Refills",
            "notices": "Announcements",
            "inquiries": "Enquiries",
        },
        "module_groups": {
            "inventory": "Stock",
            "purchases": "Stock",
            "sales": "Billing",
            "catalog": "Growth",
            "compliance": "Growth",
        },
    },
    "pathology": {
        "emoji": "🔬",
        "edu": False,
        "module_keys": [],
        "module_labels": {"admissions": "Test Bookings", "notices": "Announcements", "inquiries": "Enquiries"},
        "module_groups": {},
    },
    "factory": {
        "emoji": "🏭",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Bulk Quotes",
            "notices": "Dispatch Updates",
            "inquiries": "Buyer Enquiries",
        },
        "module_groups": {},
    },
    "local_service": {
        "emoji": "💇",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Bookings",
            "notices": "Studio Updates",
            "inquiries": "Booking Enquiries",
        },
        "module_groups": {},
    },
    "pg": {
        "emoji": "🏠",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Room Visits",
            "notices": "PG Notices",
            "inquiries": "Stay Enquiries",
        },
        "module_groups": {},
    },
    "food": {
        "emoji": "🍱",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Meal Plans",
            "notices": "Kitchen Updates",
            "inquiries": "Order Enquiries",
        },
        "module_groups": {},
    },
    "professional": {
        "emoji": "🧰",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Consultations",
            "notices": "Project Updates",
            "inquiries": "Consultation Leads",
        },
        "module_groups": {},
    },
    "local": {
        "emoji": "🏪",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Bookings",
            "notices": "Announcements",
            "inquiries": "Enquiries",
        },
        "module_groups": {},
    },
    "it_consultancy": {
        "emoji": "•",
        "edu": False,
        "module_keys": [],
        "module_labels": {
            "admissions": "Discovery Calls",
            "notices": "Announcements",
            "inquiries": "Leads",
        },
        "module_groups": {},
    },
}

CATEGORY_MODULES_HEAL = "category_related_modules_v1"
TAX_MODULES_HEAL = "tax_parent_modules_v1"
_PARENT_KEY_SET = set(BASE_MODULES)

# Small process-level cache; any write bumps the version so readers rebuild.
_CACHE: Dict[str, Any] = {"version": 0, "rows": None}


def bump_catalog_cache() -> None:
    _CACHE["version"] += 1
    _CACHE["rows"] = None


def _row_to_dict(row: WebsiteCategory) -> Dict[str, Any]:
    try:
        cfg = json.loads(row.config_json or "{}")
    except (TypeError, ValueError):
        cfg = {}
    structure = _STRUCTURE.get(row.key, {})
    stored_labels = dict(cfg.get("module_labels") or {})
    stored_groups = dict(cfg.get("module_groups") or {})
    return {
        "key": row.key,
        "label": row.label,
        "short": row.short or row.label,
        "blurb": row.blurb or "",
        "emoji": row.emoji or "",
        "edu": bool(row.edu),
        "sort_order": row.sort_order or 100,
        "is_active": bool(row.is_active),
        "module_keys": _related_module_keys(row.key, cfg.get("module_keys") or []),
        "module_labels": {**(structure.get("module_labels") or {}), **stored_labels},
        "module_groups": {**(structure.get("module_groups") or {}), **stored_groups},
        "keywords": list(cfg.get("keywords") or []),
        "theme_brief": cfg.get("theme_brief") or "",
        "theme_noun": cfg.get("theme_noun") or "",
        # Notice Board vocabulary: Super Admin can edit it per vertical.
        "notice_types": list((cfg.get("notice_types") or notice_copy_for(row.key)["types"])),
        "notice_copy": {**notice_copy_for(row.key), **(cfg.get("notice_copy") or {})},
        # Staff & Roles vocabulary: role presets + permission labels for this vertical.
        "staff_role_field_label": cfg.get("staff_role_field_label")
        or staff_vocab_for(row.key)["role_field_label"],
        "staff_roles": list(cfg.get("staff_roles") or staff_vocab_for(row.key)["roles"]),
        "staff_permissions": _merged_permission_labels(row.key, cfg.get("staff_permissions")),
    }


def _merged_permission_labels(category: str, overrides: Any) -> Dict[str, Dict[str, str]]:
    """Built-in wording per code, with Super Admin overrides layered on top."""
    builtin = staff_vocab_for(category)["permissions"]
    rows = {code: dict(meta) for code, meta in builtin.items()}
    if isinstance(overrides, dict):
        for code, meta in overrides.items():
            if code in rows and isinstance(meta, dict):
                label = str(meta.get("label") or "").strip()
                group = str(meta.get("group") or "").strip()
                if label:
                    rows[code]["label"] = label
                if group:
                    rows[code]["group"] = group
    return rows


def _seed_rows() -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for index, cat in enumerate(CATEGORIES):
        key = cat["key"]
        structure = _STRUCTURE.get(key, {})
        rows.append(
            {
                "key": key,
                "label": cat["label"],
                "short": cat.get("short", cat["label"]),
                "blurb": cat.get("blurb", ""),
                "emoji": structure.get("emoji", ""),
                "edu": bool(structure.get("edu", False)),
                "sort_order": (index + 1) * 10,
                "is_active": True,
                "config_json": json.dumps(
                    {
                        "module_keys": structure.get("module_keys", []),
                        "module_labels": structure.get("module_labels", {}),
                        "module_groups": structure.get("module_groups", {}),
                        "keywords": [],
                        "theme_brief": "",
                        "theme_noun": "",
                        "notice_types": notice_copy_for(key)["types"],
                        "notice_copy": {},
                        "staff_role_field_label": staff_vocab_for(key)["role_field_label"],
                        "staff_roles": staff_vocab_for(key)["roles"],
                        "staff_permissions": {},
                    },
                    ensure_ascii=False,
                ),
            }
        )
    return rows


def _related_module_keys(category: str, stored: Any = None) -> List[str]:
    """Vertical-only keys. Parent modules are inherited from BASE_MODULES."""
    raw = list(stored or [])
    return [k for k in dict.fromkeys(raw) if k and k not in _PARENT_KEY_SET]


def canonical_related_keys(category: str) -> List[str]:
    structure = _STRUCTURE.get((category or "").strip().lower(), {})
    return _related_module_keys(category, structure.get("module_keys") or [])


def allowed_modules_for_category(db: Optional[Session], category: str) -> List[str]:
    """Parent modules plus this vertical's related modules."""
    key = (category or "school").strip().lower()
    if db is not None:
        row = catalog_map(db).get(key)
        if row is not None:
            related = list(row.get("module_keys") or [])
            return list(dict.fromkeys([*BASE_MODULES, *related]))
    return list(dict.fromkeys([*BASE_MODULES, *canonical_related_keys(key)]))


def sanitize_plan_modules(db: Session, doc: Dict[str, Any]) -> Dict[str, Any]:
    """Drop modules a category does not ship from explicit plan lists."""
    cleaned = {"all": list(doc.get("all") or []), "by_category": {}}
    union = set()
    for row in catalog_rows(db):
        union.update(row.get("modules") or [])
    if cleaned["all"]:
        cleaned["all"] = [k for k in cleaned["all"] if k in union]
    for cat, keys in (doc.get("by_category") or {}).items():
        allowed = set(allowed_modules_for_category(db, cat))
        cleaned["by_category"][cat] = [k for k in (keys or []) if k in allowed]
    return cleaned


def seed_categories(db: Session) -> None:
    """Idempotent: insert missing categories, never overwrite an edited row."""
    existing = {r[0] for r in db.query(WebsiteCategory.key).all()}
    added = False
    for row in _seed_rows():
        if row["key"] in existing:
            continue
        db.add(WebsiteCategory(**row))
        added = True
    if added:
        db.commit()
        bump_catalog_cache()
    _patch_seeded_modules(db)
    heal_category_module_keys(db)


# One-time, marker-guarded upgrades for verticals that gained modules after the
# category row already existed. The marker is stored in `config_json` so a Super
# Admin who later removes a module is never overruled by a reboot.
_SEED_PATCHES: Dict[str, Dict[str, Any]] = {
    "pharmacy": {
        "marker": "pharmacy_modules_v2",
        "module_keys": ["inventory", "purchases", "sales", "catalog", "compliance"],
        "module_labels": {
            "inventory": "Stock & Batches",
            "purchases": "Purchase Bills",
            "sales": "Sales Bills",
            "catalog": "Public Price List",
            "compliance": "Compliance & Licences",
        },
        "module_groups": {"inventory": "Stock", "purchases": "Stock", "sales": "Billing", "catalog": "Growth", "compliance": "Growth"},
    },
}


def _patch_seeded_modules(db: Session) -> None:
    changed = False
    for key, patch in _SEED_PATCHES.items():
        row = db.query(WebsiteCategory).filter(WebsiteCategory.key == key).first()
        if not row:
            continue
        try:
            cfg = json.loads(row.config_json or "{}")
        except (TypeError, ValueError):
            cfg = {}
        if not isinstance(cfg, dict):
            cfg = {}
        applied = list(cfg.get("seed_patches") or [])
        if patch["marker"] in applied:
            continue
        cfg["module_keys"] = list(dict.fromkeys([*(cfg.get("module_keys") or []), *patch["module_keys"]]))
        labels = dict(cfg.get("module_labels") or {})
        for k, v in patch["module_labels"].items():
            labels.setdefault(k, v)
        cfg["module_labels"] = labels
        groups = dict(cfg.get("module_groups") or {})
        for k, v in patch["module_groups"].items():
            groups.setdefault(k, v)
        cfg["module_groups"] = groups
        cfg["seed_patches"] = [*applied, patch["marker"]]
        row.config_json = json.dumps(cfg, ensure_ascii=False)
        changed = True
    if changed:
        db.commit()
        bump_catalog_cache()


def heal_category_module_keys(db: Session) -> int:
    """Rewrite drifted category module lists to the related set, once.

    Parent keys are stripped on every boot because those modules are inherited.
    After the marker is stored, a later Super Admin edit of related keys stays.
    """
    changed = 0
    for row in db.query(WebsiteCategory).all():
        try:
            cfg = json.loads(row.config_json or "{}")
        except (TypeError, ValueError):
            cfg = {}
        if not isinstance(cfg, dict):
            cfg = {}
        applied = list(cfg.get("seed_patches") or [])
        stored = list(cfg.get("module_keys") or [])
        dirty = False
        if CATEGORY_MODULES_HEAL not in applied and row.key in _STRUCTURE:
            related = canonical_related_keys(row.key)
            cfg["seed_patches"] = [*applied, CATEGORY_MODULES_HEAL]
            dirty = True
        elif row.key == "tax" and TAX_MODULES_HEAL not in applied:
            related = canonical_related_keys("tax")
            cfg["seed_patches"] = [*applied, TAX_MODULES_HEAL]
            dirty = True
        else:
            related = _related_module_keys(row.key, stored)
            dirty = related != stored
        if not dirty:
            continue
        cfg["module_keys"] = related
        row.config_json = json.dumps(cfg, ensure_ascii=False)
        changed += 1
    if changed:
        db.commit()
        bump_catalog_cache()
    return changed


def _fallback_rows() -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for row in _seed_rows():
        cfg = json.loads(row.pop("config_json") or "{}")
        rows.append(
            {
                **row,
                "module_keys": _related_module_keys(row["key"], cfg.get("module_keys") or []),
                "module_labels": cfg.get("module_labels", {}),
                "module_groups": cfg.get("module_groups", {}),
                "keywords": [],
                "theme_brief": "",
                "theme_noun": "",
                "notice_types": list(cfg.get("notice_types") or notice_copy_for(row["key"])["types"]),
                "notice_copy": {**notice_copy_for(row["key"]), **(cfg.get("notice_copy") or {})},
                "staff_role_field_label": cfg.get("staff_role_field_label")
                or staff_vocab_for(row["key"])["role_field_label"],
                "staff_roles": list(cfg.get("staff_roles") or staff_vocab_for(row["key"])["roles"]),
                "staff_permissions": _merged_permission_labels(
                    row["key"], cfg.get("staff_permissions")
                ),
            }
        )
    return rows


def catalog_rows(db: Session, with_counts: bool = False) -> List[Dict[str, Any]]:
    """Ordered, active-only category list. Cached per process until a write."""
    rows = _CACHE["rows"]
    if rows is None:
        rows = [
            _row_to_dict(r)
            for r in db.query(WebsiteCategory)
            .filter(WebsiteCategory.is_active.is_(True))
            .order_by(WebsiteCategory.sort_order, WebsiteCategory.id)
            .all()
        ]
        if not rows:  # table not seeded yet (fresh checkout / seeding disabled)
            rows = _fallback_rows()
        _CACHE["rows"] = rows

    theme_counts: Dict[str, int] = {}
    module_keys: set[str] = set()
    if with_counts:
        for cat_key in db.query(WebsiteTheme.category).filter(WebsiteTheme.is_active.is_(True)).all():
            theme_counts[cat_key[0]] = theme_counts.get(cat_key[0], 0) + 1
        module_keys = {m[0] for m in db.query(FeatureModule.module_key).all()}

    out: List[Dict[str, Any]] = []
    for row in rows:
        item = {**row}
        # `modules` = shared base + this vertical's own modules (overview first).
        related = _related_module_keys(item["key"], item.get("module_keys") or [])
        item["module_keys"] = related
        keys = [k for k in (related + BASE_MODULES) if k != "overview"]
        item["modules"] = list(dict.fromkeys(["overview", *keys]))
        if with_counts:
            item["theme_count"] = theme_counts.get(item["key"], 0)
            item["modules"] = [k for k in item["modules"] if k in module_keys]
        out.append(item)
    return out


def catalog_map(db: Session) -> Dict[str, Dict[str, Any]]:
    return {row["key"]: row for row in catalog_rows(db)}


def category_keys(db: Session) -> tuple:
    return tuple(row["key"] for row in catalog_rows(db))


def category_or_404(db: Session, key: str) -> Dict[str, Any]:
    from fastapi import HTTPException

    found = catalog_map(db).get((key or "").strip().lower())
    if not found:
        raise HTTPException(status_code=404, detail=f"Unknown category '{key}'.")
    return found


def is_edu_category(db: Session, key: Optional[str]) -> bool:
    row = catalog_map(db).get((key or "").strip().lower())
    return bool(row and row.get("edu"))


def category_label(db: Session, key: Optional[str]) -> str:
    row = catalog_map(db).get((key or "").strip().lower())
    return row["label"] if row else ""


def label_overrides(db: Session, category: Optional[str]) -> Dict[str, str]:
    """Per-industry module wording for one vertical (empty dict when unknown)."""
    row = catalog_map(db).get((category or "").strip().lower())
    return dict(row.get("module_labels") or {}) if row else {}


def staff_vocab(db: Session, category: Optional[str]) -> Dict[str, Any]:
    """Staff & Roles vocabulary for a tenant: built-ins + Super Admin edits.

    Returns {role_field_label, default_role, roles, permissions, codes} and
    filters every role's codes down to the codes this vertical may grant, so a
    gym never offers `fees.collect` even if a custom role lists it.
    """
    from app.core.staff_vocab import staff_vocab_for

    base = staff_vocab_for(category)
    row = catalog_map(db).get((category or "").strip().lower()) or {}
    allowed = set(base["codes"])
    perm_rows = {code: meta for code, meta in base["permissions"].items() if code in allowed}
    for code, meta in (row.get("staff_permissions") or {}).items():
        if code in allowed and isinstance(meta, dict):
            perm_rows[code] = {**perm_rows.get(code, {}), **meta}
    base_by_key = {r["key"]: r for r in base["roles"]}
    roles = []
    for role in row.get("staff_roles") or base["roles"]:
        key = role.get("key")
        preset = base_by_key.get(key) or {}
        codes = [c for c in (role.get("permissions") or []) if c in allowed]
        roles.append({
            "key": key,
            "label": role.get("label") or role.get("key"),
            "is_system": bool(role.get("is_system", True)),
            "permissions": codes,
            # Minimum role model: `essential` roles are the four job cards the
            # client sees first; everything else sits under "More roles". A
            # Super Admin save that only round-trips key/label/permissions must
            # not demote them, so fall back to the built-in tier metadata.
            "tier": "essential" if (role.get("tier") or preset.get("tier")) == "essential" else "extra",
            "job_title": role.get("job_title") or preset.get("job_title") or "",
            "caps": list(role.get("caps") or preset.get("caps") or []),
        })
    if not roles:
        roles = list(base["roles"])
    # The four minimum roles always exist, even if an older saved config never
    # listed them: the client must never land on an empty picker.
    present = {r["key"] for r in roles}
    missing = [r for r in base["roles"] if r["tier"] == "essential" and r["key"] not in present]
    if missing:
        roles = missing + roles
    keys = {r["key"] for r in roles}
    default = base["default_role"] if base["default_role"] in keys else (roles[0]["key"] if roles else "member")
    return {
        "role_field_label": (row.get("staff_role_field_label") or base["role_field_label"]),
        "default_role": default,
        "roles": roles,
        "minimum_roles": [r for r in roles if r["tier"] == "essential"],
        "permissions": perm_rows,
        "codes": sorted(allowed),
    }


def apply_module_labels(db: Session, category: Optional[str], items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Rebundle global modules into a category-scoped list (labels merged)."""
    row = catalog_map(db).get((category or "").strip().lower())
    if not row:
        return items
    labels = row.get("module_labels") or {}
    groups = row.get("module_groups") or {}
    keys = row.get("modules") or []
    ordered = [m for k in keys for m in items if m.get("module_key") == k]
    return [
        {
            **m,
            "label": labels.get(m.get("module_key"), m.get("label")),
            "group_label": groups.get(m.get("module_key"), m.get("group_label")),
        }
        for m in ordered
    ]
