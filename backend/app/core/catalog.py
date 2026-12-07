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

from app.core.site_categories import CATEGORIES
from app.models.models import FeatureModule, WebsiteCategory, WebsiteTheme
from sqlalchemy.orm import Session

# Keys every vertical can use.
BASE_MODULES: List[str] = ["overview", "website", "notices", "inquiries"]

# Structural config per category (labels/groups only where wording changes).
_STRUCTURE: Dict[str, Dict[str, Any]] = {
    "school": {
        "emoji": "🏫",
        "edu": True,
        "module_keys": ["admissions", "students", "attendance", "fees", "automation"],
        "module_labels": {},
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
        "module_keys": ["fees"],
        "module_labels": {
            "fees": "Invoices & Billing",
            "admissions": "Client Intake",
            "notices": "Announcements",
            "inquiries": "Leads",
        },
        "module_groups": {"fees": "Finance"},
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
        "module_keys": [],
        "module_labels": {"admissions": "Orders & Refills", "notices": "Announcements", "inquiries": "Enquiries"},
        "module_groups": {},
    },
    "pathology": {
        "emoji": "🔬",
        "edu": False,
        "module_keys": [],
        "module_labels": {"admissions": "Test Bookings", "notices": "Announcements", "inquiries": "Enquiries"},
        "module_groups": {},
    },
}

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
    return {
        "key": row.key,
        "label": row.label,
        "short": row.short or row.label,
        "blurb": row.blurb or "",
        "emoji": row.emoji or "",
        "edu": bool(row.edu),
        "sort_order": row.sort_order or 100,
        "is_active": bool(row.is_active),
        "module_keys": list(cfg.get("module_keys") or []),
        "module_labels": dict(cfg.get("module_labels") or {}),
        "module_groups": dict(cfg.get("module_groups") or {}),
        "keywords": list(cfg.get("keywords") or []),
        "theme_brief": cfg.get("theme_brief") or "",
        "theme_noun": cfg.get("theme_noun") or "",
    }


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
                    },
                    ensure_ascii=False,
                ),
            }
        )
    return rows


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


def _fallback_rows() -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for row in _seed_rows():
        cfg = json.loads(row.pop("config_json") or "{}")
        rows.append(
            {
                **row,
                "module_keys": cfg.get("module_keys", []),
                "module_labels": cfg.get("module_labels", {}),
                "module_groups": cfg.get("module_groups", {}),
                "keywords": [],
                "theme_brief": "",
                "theme_noun": "",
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
        keys = [k for k in (item["module_keys"] + BASE_MODULES) if k != "overview"]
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


def apply_module_labels(db: Session, category: Optional[str], items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Rebundle global modules into a category-scoped list (labels merged)."""
    row = catalog_map(db).get((category or "").strip().lower())
    if not row:
        return items
    labels = row.get("module_labels") or {}
    groups = row.get("module_groups") or {}
    keys = row.get("modules") or []
    ordered = [m for k in keys for m in items if m.get("module_key") == k]
    extra = [m for m in items if m.get("module_key") not in keys]
    return [
        {
            **m,
            "label": labels.get(m.get("module_key"), m.get("label")),
            "group_label": groups.get(m.get("module_key"), m.get("group_label")),
        }
        for m in (ordered + extra)
    ]
