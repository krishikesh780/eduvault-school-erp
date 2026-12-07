"""Website category catalog API.

`/public/catalog` feeds the marketing site + every client-side picker without
auth; `/admin/catalog` adds theme/module counts and category CRUD for the
Super Admin (Website Themes → Categories).

Both are DB-backed (`core/catalog.py`), so a new business vertical is a row.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from app.core.auth import require_admin_perm
from app.core.catalog import (
    bump_catalog_cache,
    catalog_map,
    catalog_rows,
    category_or_404,
    seed_categories,
)
from app.db.database import get_db
from app.models.models import WebsiteCategory
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

router = APIRouter(tags=["catalog"])

MANAGE = require_admin_perm("manage_schools")


class CategoryIn(BaseModel):
    label: Optional[str] = None
    short: Optional[str] = None
    blurb: Optional[str] = None
    emoji: Optional[str] = None
    edu: Optional[bool] = None
    sort_order: Optional[int] = None
    is_active: Optional[bool] = None
    module_keys: Optional[List[str]] = None
    module_labels: Optional[Dict[str, str]] = None
    module_groups: Optional[Dict[str, str]] = None


class CategoryCreate(CategoryIn):
    key: str = Field(..., min_length=2, max_length=40)
    label: str = Field(..., min_length=2, max_length=80)


def _config(row: WebsiteCategory) -> Dict[str, Any]:
    try:
        return json.loads(row.config_json or "{}")
    except (TypeError, ValueError):
        return {}


def _out(row: WebsiteCategory) -> Dict[str, Any]:
    cfg = _config(row)
    return {
        "id": row.id,
        "key": row.key,
        "label": row.label,
        "short": row.short,
        "blurb": row.blurb,
        "emoji": row.emoji,
        "edu": bool(row.edu),
        "sort_order": row.sort_order,
        "is_active": bool(row.is_active),
        "module_keys": cfg.get("module_keys") or [],
        "module_labels": cfg.get("module_labels") or {},
        "module_groups": cfg.get("module_groups") or {},
        "theme_count": 0,
    }


@router.get("/public/catalog")
def public_catalog(db: Session = Depends(get_db)):
    """Category catalog for the marketing site and public pickers (no counts)."""
    return {"items": catalog_rows(db)}


@router.get("/admin/catalog")
def admin_catalog(_: dict = Depends(MANAGE), db: Session = Depends(get_db)):
    rows = catalog_rows(db, with_counts=True)
    return {"items": rows, "keys": [r["key"] for r in rows]}


@router.get("/admin/catalog/categories")
def list_categories(_: dict = Depends(MANAGE), db: Session = Depends(get_db)):
    seed_categories(db)
    rows = db.query(WebsiteCategory).order_by(WebsiteCategory.sort_order, WebsiteCategory.id).all()
    counts = catalog_map(db)
    items = []
    for row in rows:
        item = _out(row)
        item["theme_count"] = counts.get(row.key, {}).get("theme_count", 0)
        items.append(item)
    return {"items": items}


def _apply(row: WebsiteCategory, body: CategoryIn) -> None:
    for field in ("label", "short", "blurb", "emoji", "edu", "sort_order", "is_active"):
        value = getattr(body, field)
        if value is not None:
            setattr(row, field, value)
    cfg = _config(row)
    if body.module_keys is not None:
        cfg["module_keys"] = body.module_keys
    if body.module_labels is not None:
        cfg["module_labels"] = body.module_labels
    if body.module_groups is not None:
        cfg["module_groups"] = body.module_groups
    row.config_json = json.dumps(cfg, ensure_ascii=False)


@router.post("/admin/catalog/categories")
def create_category(body: CategoryCreate, _: dict = Depends(MANAGE), db: Session = Depends(get_db)):
    key = body.key.strip().lower().replace(" ", "_")
    existing = db.query(WebsiteCategory).filter(WebsiteCategory.key == key).first()
    if existing and existing.is_active:
        raise HTTPException(status_code=409, detail=f"Category '{key}' already exists.")
    row = existing or WebsiteCategory(key=key, config_json="{}")
    row.label = body.label
    row.short = body.short or body.label
    row.is_active = True
    if not existing:
        db.add(row)
    _apply(row, body)
    db.commit()
    bump_catalog_cache()
    return _out(row)


@router.put("/admin/catalog/categories/{category_key}")
def update_category(category_key: str, body: CategoryIn, _: dict = Depends(MANAGE), db: Session = Depends(get_db)):
    row = db.query(WebsiteCategory).filter(WebsiteCategory.key == category_key).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Unknown category '{category_key}'.")
    _apply(row, body)
    db.commit()
    bump_catalog_cache()
    return _out(row)


@router.delete("/admin/catalog/categories/{category_key}")
def delete_category(category_key: str, _: dict = Depends(MANAGE), db: Session = Depends(get_db)):
    category_or_404(db, category_key)
    row = db.query(WebsiteCategory).filter(WebsiteCategory.key == category_key).first()
    if row and row.is_active:
        # Soft-delete: existing clients on this vertical must keep working.
        row.is_active = False
        db.commit()
        bump_catalog_cache()
    return {"ok": True, "key": category_key}
