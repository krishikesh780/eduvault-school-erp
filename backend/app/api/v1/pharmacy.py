"""Pharmacy vertical API — stock, purchase bills, counter sales and the public
price list behind a QR code.

Tenancy: every query is filtered by `school_id` taken from the signed token, and
every write stamps it server-side. Module + permission gates are enforced here,
never only in the UI (the sidebar hiding a module is cosmetic).
"""

from __future__ import annotations

import json
import re
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.api.v1.features import module_enabled_for_school, require_feature
from app.core.audit import write_audit
from app.core.auth import (
    get_school_actor,
    require_permission,
    school_is_approved,
)
from app.core.config import get_settings
from app.core.pharmacy_import import MARG_EXTS, parse_spreadsheet
from app.core.pharmacy_pdf import extract_bill, normalize_expiry
from app.core.pharmacy_qr import qr_png
from app.core.storage import save_bytes
from app.db.database import get_db
from app.models.models import (
    AiProviderConfig,
    PharmacyBatch,
    PharmacyCatalogPublication,
    PharmacyCatalogSetting,
    PharmacyComplianceProfile,
    PharmacyImportJob,
    PharmacyProduct,
    PharmacyPurchase,
    PharmacyPurchaseItem,
    PharmacySale,
    PharmacySaleItem,
    School,
    SchoolWebsite,
)
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session


def require_store_actor(actor: dict = Depends(get_school_actor)) -> dict:
    """Router-level guard: this workspace belongs to a store, not the platform.

    Without it a Super Admin session resolved zero tenant permission codes and the
    first `require_permission("compliance.read")` answered with a bare
    "Permission ... required." — misleading, because the platform account simply
    may not read tenant data. The tenant check runs first so the real reason is
    the one the user sees.
    """
    school = actor.get("school")
    if actor.get("kind") != "school" or school is None or getattr(school, "role", "") == "super_admin":
        raise HTTPException(
            status_code=403,
            detail=(
                "This is a store workspace. Log in with the store's own account "
                "(for example jagdamba@eduvault.in) to open stock, price list or compliance."
            ),
        )
    return actor


router = APIRouter(tags=["pharmacy"])

LOW_STOCK_DEFAULT = 10
MAX_PDF_BYTES = 15 * 1024 * 1024
_IMPORT_CT = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}
_STOCK_EXTS = tuple(_IMPORT_CT.keys())


def _commit_stock_rows(db: Session, school: School, rows: List[Dict[str, Any]]) -> int:
    """Upsert products + batches from normalized rows (Marg/register import)."""
    committed = 0
    for row in rows:
        if int(row.get("qty") or 0) <= 0:
            continue
        product = _find_or_create_product(db, school, row)
        _upsert_batch(db, school, product, row, None, "import")
        committed += 1
    return committed

DEFAULT_VISIBILITY: Dict[str, Any] = {
    "mrp": True,
    "sale_rate": True,
    "purchase_rate": False,
    "batch_no": True,
    "expiry": True,
    "supplier": False,
    "bill_no": False,
    "stock_qty": True,
    "show_out_of_stock": False,
    "title": "Public Price List",
    "note": "Prices updated by the store. Ask the counter for availability.",
}


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------

def _school(actor: dict) -> School:
    school = actor.get("school")
    if not school:
        raise HTTPException(status_code=403, detail="Pharmacy module is only available to a store account.")
    if getattr(school, "role", "") == "super_admin":
        raise HTTPException(status_code=403, detail="Use a store login for the pharmacy module.")
    return school


def _minor(value: Any) -> int:
    try:
        return int(round(float(value or 0) * 100))
    except (TypeError, ValueError):
        return 0


def _rupees(value: Any) -> float:
    return round(int(value or 0) / 100.0, 2)


def _stock(batch: PharmacyBatch) -> int:
    return max(0, int(batch.qty_in or 0) - int(batch.qty_out or 0))


def _actor_user_id(actor: dict) -> Optional[int]:
    user = actor.get("user")
    return getattr(user, "id", None)


def _actor_label(actor: dict) -> str:
    user = actor.get("user")
    return str(getattr(user, "email", "") or actor.get("kind") or "")[:160]


def _expiry_parts(expiry: str) -> Optional[tuple]:
    m = re.match(r"^(\d{4})-(\d{1,2})$", (expiry or "").strip())
    if not m:
        return None
    month = int(m.group(2))
    if not 1 <= month <= 12:
        return None
    return int(m.group(1)), month


def _expiry_days(expiry: str) -> Optional[int]:
    parts = _expiry_parts(expiry)
    if not parts:
        return None
    year, month = parts
    month += 1
    if month > 12:
        year, month = year + 1, 1
    end = datetime(year, month, 1, tzinfo=timezone.utc)
    return int((end - datetime.now(timezone.utc)).total_seconds() // 86400)


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _clean(value: Any, limit: int = 200) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _get(db: Session, model, school_id: int, row_id: int, label: str):
    row = db.query(model).filter(model.id == row_id, model.school_id == school_id).first()
    if not row:
        raise HTTPException(status_code=404, detail=f"{label} not found.")
    return row


def _ai_call_credentials(db: Session) -> Optional[tuple]:
    conf = db.query(AiProviderConfig).order_by(AiProviderConfig.id.asc()).first()
    if not conf or not conf.api_key or not conf.is_active:
        return None
    from app.core.ai_site import default_endpoint

    base, fallback_model = default_endpoint(conf.provider)
    return conf.api_key, (conf.base_url or base), (conf.model or fallback_model)


# --------------------------------------------------------------------------
# Serializers
# --------------------------------------------------------------------------

def _product_out(row: PharmacyProduct) -> Dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "brand": row.brand or "",
        "category": row.category or "Tablet",
        "pack_size": row.pack_size or "",
        "hsn": row.hsn or "",
        "gst_rate": int(row.gst_rate or 0),
        "mrp": _rupees(row.mrp_minor),
        "barcode": row.barcode or "",
        "is_active": bool(row.is_active),
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _batch_out(row: PharmacyBatch, product_name: str = "") -> Dict[str, Any]:
    days = _expiry_days(row.expiry)
    return {
        "id": row.id,
        "product_id": row.product_id,
        "product_name": product_name,
        "batch_no": row.batch_no or "",
        "expiry": row.expiry or "",
        "days_to_expiry": days,
        "is_expired": days is not None and days < 0,
        "purchase_rate": _rupees(row.purchase_rate_minor),
        "mrp": _rupees(row.mrp_minor),
        "qty_in": int(row.qty_in or 0),
        "qty_out": int(row.qty_out or 0),
        "stock": _stock(row),
        "source": row.source or "manual",
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _purchase_out(row: PharmacyPurchase, item_count: int = 0) -> Dict[str, Any]:
    return {
        "id": row.id,
        "bill_no": row.bill_no or "",
        "supplier_name": row.supplier_name or "",
        "supplier_gstin": row.supplier_gstin or "",
        "bill_date": row.bill_date or "",
        "subtotal": _rupees(row.subtotal_minor),
        "tax": _rupees(row.tax_minor),
        "total": _rupees(row.total_minor),
        "pdf_url": row.pdf_url or "",
        "import_job_id": row.import_job_id,
        "notes": row.notes or "",
        "item_count": item_count,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _sale_out(row: PharmacySale, item_count: int = 0) -> Dict[str, Any]:
    return {
        "id": row.id,
        "bill_no": row.bill_no or "",
        "bill_date": row.bill_date or "",
        "customer_name": row.customer_name or "",
        "customer_phone": row.customer_phone or "",
        "payment_mode": row.payment_mode or "cash",
        "subtotal": _rupees(row.subtotal_minor),
        "discount": _rupees(row.discount_minor),
        "tax": _rupees(row.tax_minor),
        "total": _rupees(row.total_minor),
        "notes": row.notes or "",
        "item_count": item_count,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


# --------------------------------------------------------------------------
# Stock / product helpers
# --------------------------------------------------------------------------

def _stock_map(db: Session, school_id: int, product_ids: List[int]) -> Dict[int, Dict[str, Any]]:
    """{product_id: {stock, nearest_expiry, batch_count}} for a page of products."""
    out: Dict[int, Dict[str, Any]] = {}
    if not product_ids:
        return out
    rows = (
        db.query(PharmacyBatch)
        .filter(PharmacyBatch.school_id == school_id, PharmacyBatch.product_id.in_(product_ids))
        .all()
    )
    for batch in rows:
        entry = out.setdefault(batch.product_id, {"stock": 0, "nearest_expiry": "", "batch_count": 0})
        stock = _stock(batch)
        entry["stock"] += stock
        entry["batch_count"] += 1
        if stock > 0 and batch.expiry:
            current = entry["nearest_expiry"]
            if not current or batch.expiry < current:
                entry["nearest_expiry"] = batch.expiry
    return out


def _find_or_create_product(db: Session, school: School, row: Dict[str, Any]) -> PharmacyProduct:
    product_id = row.get("product_id")
    if product_id:
        found = (
            db.query(PharmacyProduct)
            .filter(PharmacyProduct.id == int(product_id), PharmacyProduct.school_id == school.id)
            .first()
        )
        if found:
            return found
    name = _clean(row.get("name"))
    if not name:
        raise HTTPException(status_code=400, detail="Every item needs a product name.")
    brand = _clean(row.get("brand"), 160)
    pack = _clean(row.get("pack_size"), 60)
    existing = (
        db.query(PharmacyProduct)
        .filter(
            PharmacyProduct.school_id == school.id,
            func.lower(PharmacyProduct.name) == name.lower(),
            func.lower(PharmacyProduct.brand) == brand.lower(),
            func.lower(PharmacyProduct.pack_size) == pack.lower(),
        )
        .first()
    )
    if existing:
        if not existing.is_active:
            existing.is_active = True
        if row.get("generic_name"):
            existing.generic_name = _clean(row.get("generic_name"), 200)
        return existing
    product = PharmacyProduct(
        school_id=school.id,
        name=name,
        generic_name=_clean(row.get("generic_name"), 200),
        brand=brand,
        category=_clean(row.get("category"), 60) or "Tablet",
        pack_size=pack,
        gst_rate=int(row.get("gst_rate") or 12),
        mrp_minor=_minor(row.get("mrp")),
    )
    db.add(product)
    db.flush()
    return product


def _upsert_batch(db: Session, school: School, product: PharmacyProduct, row: Dict[str, Any], purchase_id: Optional[int], source: str) -> PharmacyBatch:
    batch_no = _clean(row.get("batch_no"), 60) or "GEN"
    expiry = normalize_expiry(row.get("expiry"))
    qty = int(row.get("qty") or 0)
    free_qty = int(row.get("free_qty") or 0)
    batch = (
        db.query(PharmacyBatch)
        .filter(
            PharmacyBatch.school_id == school.id,
            PharmacyBatch.product_id == product.id,
            PharmacyBatch.batch_no == batch_no,
            PharmacyBatch.expiry == expiry,
        )
        .first()
    )
    if batch is None:
        batch = PharmacyBatch(
            school_id=school.id,
            product_id=product.id,
            batch_no=batch_no,
            expiry=expiry,
            purchase_rate_minor=_minor(row.get("purchase_rate")),
            mrp_minor=_minor(row.get("mrp")) or product.mrp_minor,
            qty_in=qty + free_qty,
            qty_out=0,
            source=source,
            purchase_id=purchase_id,
        )
        db.add(batch)
        db.flush()
    else:
        batch.qty_in = int(batch.qty_in or 0) + qty + free_qty
        if row.get("purchase_rate"):
            batch.purchase_rate_minor = _minor(row.get("purchase_rate"))
        if row.get("mrp"):
            batch.mrp_minor = _minor(row.get("mrp"))
    return batch


# --------------------------------------------------------------------------
# Pydantic inputs
# --------------------------------------------------------------------------

class ProductIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    brand: Optional[str] = ""
    category: Optional[str] = "Tablet"
    pack_size: Optional[str] = ""
    hsn: Optional[str] = ""
    gst_rate: Optional[int] = 12
    mrp: Optional[float] = 0
    barcode: Optional[str] = ""
    is_active: Optional[bool] = True


class BatchIn(BaseModel):
    batch_no: Optional[str] = ""
    expiry: Optional[str] = ""
    qty: Optional[int] = 0
    free_qty: Optional[int] = 0
    purchase_rate: Optional[float] = 0
    mrp: Optional[float] = 0


class PurchaseItemIn(BaseModel):
    product_id: Optional[int] = None
    name: Optional[str] = ""
    brand: Optional[str] = ""
    category: Optional[str] = ""
    pack_size: Optional[str] = ""
    batch_no: Optional[str] = ""
    expiry: Optional[str] = ""
    qty: Optional[int] = 0
    free_qty: Optional[int] = 0
    purchase_rate: Optional[float] = 0
    mrp: Optional[float] = 0
    gst_rate: Optional[int] = 12


class PurchaseIn(BaseModel):
    bill_no: Optional[str] = ""
    supplier_name: Optional[str] = ""
    supplier_gstin: Optional[str] = ""
    bill_date: Optional[str] = ""
    notes: Optional[str] = ""
    pdf_url: Optional[str] = ""
    import_job_id: Optional[int] = None
    items: List[PurchaseItemIn] = []


class SaleItemIn(BaseModel):
    batch_id: int
    qty: int
    rate: Optional[float] = None


class SaleIn(BaseModel):
    bill_no: Optional[str] = ""
    bill_date: Optional[str] = ""
    customer_name: Optional[str] = ""
    customer_phone: Optional[str] = ""
    payment_mode: Optional[str] = "cash"
    discount: Optional[float] = 0
    notes: Optional[str] = ""
    items: List[SaleItemIn] = []


class ImportRowsIn(BaseModel):
    rows: List[Dict[str, Any]] = []
    header: Dict[str, Any] = {}


class CommitImportIn(BaseModel):
    supplier_name: Optional[str] = ""
    bill_no: Optional[str] = ""
    bill_date: Optional[str] = ""
    rows: Optional[List[Dict[str, Any]]] = None


class CatalogSettingsIn(BaseModel):
    settings: Dict[str, Any] = {}


class ComplianceProfileIn(BaseModel):
    dl_number: str = ""
    dl_form: str = "20"
    dl_holder_name: str = ""
    dl_issuing_authority: str = ""
    dl_valid_from: str = ""
    dl_valid_to: str = ""
    dl_cert_url: str = ""
    pharmacist_name: str = ""
    pharmacist_reg_no: str = ""
    pharmacist_council: str = ""
    pharmacist_valid_from: str = ""
    pharmacist_valid_to: str = ""
    pharmacist_photo_url: str = ""
    premises_line1: str = ""
    premises_line2: str = ""
    premises_city: str = ""
    premises_state: str = ""
    premises_pin: str = ""
    premises_phone: str = ""
    is_hospital_pharmacy: bool = False


# --------------------------------------------------------------------------
# Inventory (module: inventory)
# --------------------------------------------------------------------------

# Every tenant route starts with `require_store_actor`, so a Super Admin session
# gets "this is a store workspace" instead of a misleading permission error.
_TENANT = [Depends(require_store_actor)]
INV_READ = [*_TENANT, Depends(require_feature("inventory")), Depends(require_permission("inventory.read"))]
INV_WRITE = [*_TENANT, Depends(require_feature("inventory")), Depends(require_permission("inventory.write"))]
PUR_READ = [*_TENANT, Depends(require_feature("purchases")), Depends(require_permission("purchases.read"))]
PUR_WRITE = [*_TENANT, Depends(require_feature("purchases")), Depends(require_permission("purchases.write"))]
SAL_READ = [*_TENANT, Depends(require_feature("sales")), Depends(require_permission("sales.read"))]
SAL_WRITE = [*_TENANT, Depends(require_feature("sales")), Depends(require_permission("sales.write"))]
CAT_READ = [*_TENANT, Depends(require_feature("catalog")), Depends(require_permission("catalog.read"))]
CAT_WRITE = [*_TENANT, Depends(require_feature("catalog")), Depends(require_permission("catalog.publish"))]
COMP_READ = [*_TENANT, Depends(require_feature("compliance")), Depends(require_permission("compliance.read"))]
COMP_WRITE = [*_TENANT, Depends(require_feature("compliance")), Depends(require_permission("compliance.write"))]


@router.get("/pharmacy/products", dependencies=INV_READ)
def list_products(
    q: str = "",
    category: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    low_stock_only: bool = False,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    query = db.query(PharmacyProduct).filter(
        PharmacyProduct.school_id == school.id, PharmacyProduct.is_active.is_(True)
    )
    term = _clean(q)
    if term:
        like = f"%{term.lower()}%"
        query = query.filter(
            or_(
                func.lower(PharmacyProduct.name).like(like),
                func.lower(PharmacyProduct.brand).like(like),
                func.lower(PharmacyProduct.category).like(like),
                func.lower(PharmacyProduct.barcode).like(like),
            )
        )
    if category:
        query = query.filter(func.lower(PharmacyProduct.category) == category.strip().lower())

    total = query.count()
    rows = (
        query.order_by(PharmacyProduct.name.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    stocks = _stock_map(db, school.id, [r.id for r in rows])
    items = []
    for row in rows:
        entry = stocks.get(row.id, {"stock": 0, "nearest_expiry": "", "batch_count": 0})
        stock = entry["stock"]
        items.append({
            **_product_out(row),
            "stock": stock,
            "batch_count": entry["batch_count"],
            "nearest_expiry": entry["nearest_expiry"],
            "days_to_expiry": _expiry_days(entry["nearest_expiry"]) if entry["nearest_expiry"] else None,
            "stock_status": (
                "out" if stock <= 0 else "low" if stock <= LOW_STOCK_DEFAULT else "ok"
            ),
        })
    if low_stock_only:
        items = [i for i in items if i["stock_status"] != "ok"]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("/pharmacy/products", dependencies=INV_WRITE)
def create_product(
    body: ProductIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    product = _find_or_create_product(db, school, body.model_dump())
    db.commit()
    db.refresh(product)
    write_audit(
        db, "pharmacy.product.created", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=product.name, ip=(request.client.host if request.client else ""),
    )
    return {"product": _product_out(product)}


@router.put("/pharmacy/products/{product_id}", dependencies=INV_WRITE)
def update_product(
    product_id: int,
    body: ProductIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    product = _get(db, PharmacyProduct, school.id, product_id, "Product")
    product.name = _clean(body.name)
    product.brand = _clean(body.brand, 160)
    product.category = _clean(body.category, 60) or "Tablet"
    product.pack_size = _clean(body.pack_size, 60)
    product.hsn = _clean(body.hsn, 20)
    product.gst_rate = int(body.gst_rate or 12)
    product.mrp_minor = _minor(body.mrp)
    product.barcode = _clean(body.barcode, 60)
    if body.is_active is not None:
        product.is_active = bool(body.is_active)
    db.commit()
    db.refresh(product)
    return {"product": _product_out(product)}


@router.delete("/pharmacy/products/{product_id}", dependencies=INV_WRITE)
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    product = _get(db, PharmacyProduct, school.id, product_id, "Product")
    product.is_active = False
    db.commit()
    write_audit(db, "pharmacy.product.archived", school_id=school.id, actor_user_id=_actor_user_id(actor), target=product.name)
    return {"message": "Product archived. Stock history is kept."}


@router.get("/pharmacy/products/{product_id}/batches", dependencies=INV_READ)
def product_batches(
    product_id: int,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    product = _get(db, PharmacyProduct, school.id, product_id, "Product")
    rows = (
        db.query(PharmacyBatch)
        .filter(PharmacyBatch.school_id == school.id, PharmacyBatch.product_id == product.id)
        .order_by(PharmacyBatch.expiry.asc(), PharmacyBatch.id.asc())
        .all()
    )
    return {"product": _product_out(product), "batches": [_batch_out(r, product.name) for r in rows]}


@router.post("/pharmacy/products/{product_id}/batches", dependencies=INV_WRITE)
def add_batch(
    product_id: int,
    body: BatchIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    product = _get(db, PharmacyProduct, school.id, product_id, "Product")
    if int(body.qty or 0) <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than zero.")
    batch = _upsert_batch(db, school, product, body.model_dump(), None, "manual")
    db.commit()
    db.refresh(batch)
    return {"batch": _batch_out(batch, product.name)}


@router.get("/pharmacy/batches", dependencies=INV_READ)
def list_batches(
    product_id: Optional[int] = None,
    expiring_in_days: int = Query(0, ge=0, le=3650),
    q: str = "",
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    query = (
        db.query(PharmacyBatch, PharmacyProduct)
        .join(PharmacyProduct, PharmacyProduct.id == PharmacyBatch.product_id)
        .filter(PharmacyBatch.school_id == school.id)
    )
    if product_id:
        query = query.filter(PharmacyBatch.product_id == product_id)
    term = _clean(q)
    if term:
        like = f"%{term.lower()}%"
        query = query.filter(
            or_(
                func.lower(PharmacyProduct.name).like(like),
                func.lower(PharmacyBatch.batch_no).like(like),
            )
        )
    rows = query.order_by(PharmacyBatch.expiry.asc(), PharmacyBatch.id.asc()).limit(500).all()
    out = []
    for batch, product in rows:
        item = _batch_out(batch, product.name)
        if expiring_in_days and (item["days_to_expiry"] is None or item["days_to_expiry"] > expiring_in_days):
            continue
        out.append(item)
    return {"batches": out}


@router.get("/pharmacy/stats/summary", dependencies=INV_READ)
def stats_summary(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    products = (
        db.query(PharmacyProduct)
        .filter(PharmacyProduct.school_id == school.id, PharmacyProduct.is_active.is_(True))
        .all()
    )
    batches = db.query(PharmacyBatch).filter(PharmacyBatch.school_id == school.id).all()
    stock_value = 0
    retail_value = 0
    near_expiry = 0
    expired = 0
    per_product: Dict[int, int] = {}
    for batch in batches:
        stock = _stock(batch)
        per_product[batch.product_id] = per_product.get(batch.product_id, 0) + stock
        stock_value += stock * int(batch.purchase_rate_minor or 0)
        retail_value += stock * int(batch.mrp_minor or 0)
        days = _expiry_days(batch.expiry)
        if stock > 0 and days is not None:
            if days < 0:
                expired += 1
            elif days <= 90:
                near_expiry += 1
    low_stock = len([1 for p in products if 0 < per_product.get(p.id, 0) <= LOW_STOCK_DEFAULT])
    out_of_stock = len([1 for p in products if per_product.get(p.id, 0) <= 0])
    today = _today()
    today_sales = (
        db.query(func.coalesce(func.sum(PharmacySale.total_minor), 0))
        .filter(PharmacySale.school_id == school.id, PharmacySale.bill_date == today)
        .scalar()
        or 0
    )
    return {
        "products": len(products),
        "stock_value": _rupees(stock_value),
        "retail_value": _rupees(retail_value),
        "near_expiry_batches": near_expiry,
        "expired_batches": expired,
        "low_stock": low_stock,
        "out_of_stock": out_of_stock,
        "today_sales": _rupees(today_sales),
        "low_stock_threshold": LOW_STOCK_DEFAULT,
    }


# --------------------------------------------------------------------------
# Purchase bills (module: purchases)
# --------------------------------------------------------------------------

def _apply_purchase(db: Session, school: School, body: PurchaseIn, existing: Optional[PharmacyPurchase] = None) -> PharmacyPurchase:
    purchase = existing or PharmacyPurchase(school_id=school.id)
    purchase.bill_no = _clean(body.bill_no, 80)
    purchase.supplier_name = _clean(body.supplier_name)
    purchase.supplier_gstin = _clean(body.supplier_gstin, 30)
    purchase.bill_date = _clean(body.bill_date, 10) or _today()
    purchase.notes = _clean(body.notes, 2000)
    purchase.pdf_url = _clean(body.pdf_url, 400)
    purchase.import_job_id = body.import_job_id
    if existing is None:
        db.add(purchase)
    db.flush()

    subtotal = 0
    tax = 0
    if existing is not None:
        db.query(PharmacyPurchaseItem).filter(
            PharmacyPurchaseItem.purchase_id == purchase.id,
            PharmacyPurchaseItem.school_id == school.id,
        ).delete(synchronize_session=False)
    for item in body.items:
        row = item.model_dump()
        if int(row.get("qty") or 0) <= 0 and int(row.get("free_qty") or 0) <= 0:
            continue
        product = _find_or_create_product(db, school, row)
        batch = _upsert_batch(db, school, product, row, purchase.id, "import" if body.import_job_id else "bill")
        amount = int(row.get("qty") or 0) * _minor(row.get("purchase_rate"))
        gst = int(row.get("gst_rate") or 0)
        subtotal += amount
        tax += int(round(amount * gst / 100.0))
        db.add(
            PharmacyPurchaseItem(
                school_id=school.id,
                purchase_id=purchase.id,
                product_id=product.id,
                batch_id=batch.id,
                product_name=product.name,
                brand=product.brand or "",
                batch_no=batch.batch_no or "",
                expiry=batch.expiry or "",
                qty=int(row.get("qty") or 0),
                free_qty=int(row.get("free_qty") or 0),
                purchase_rate_minor=_minor(row.get("purchase_rate")),
                mrp_minor=_minor(row.get("mrp")),
                gst_rate=gst,
                amount_minor=amount,
            )
        )
    purchase.subtotal_minor = subtotal
    purchase.tax_minor = tax
    purchase.total_minor = subtotal + tax
    db.flush()
    return purchase


def _reverse_purchase(db: Session, school: School, purchase: PharmacyPurchase) -> None:
    items = (
        db.query(PharmacyPurchaseItem)
        .filter(PharmacyPurchaseItem.purchase_id == purchase.id, PharmacyPurchaseItem.school_id == school.id)
        .all()
    )
    for item in items:
        batch = (
            db.query(PharmacyBatch)
            .filter(PharmacyBatch.id == item.batch_id, PharmacyBatch.school_id == school.id)
            .first()
        )
        if not batch:
            continue
        remaining = int(batch.qty_in or 0) - (int(item.qty or 0) + int(item.free_qty or 0))
        if remaining < int(batch.qty_out or 0):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Batch {batch.batch_no or batch.id} is already partly sold — stock cannot go below sold quantity. "
                    "Adjust the newer sale first."
                ),
            )
        batch.qty_in = max(0, remaining)
    db.query(PharmacyPurchaseItem).filter(
        PharmacyPurchaseItem.purchase_id == purchase.id, PharmacyPurchaseItem.school_id == school.id
    ).delete(synchronize_session=False)


@router.get("/pharmacy/purchases", dependencies=PUR_READ)
def list_purchases(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    query = db.query(PharmacyPurchase).filter(PharmacyPurchase.school_id == school.id)
    term = _clean(q)
    if term:
        like = f"%{term.lower()}%"
        query = query.filter(
            or_(
                func.lower(PharmacyPurchase.bill_no).like(like),
                func.lower(PharmacyPurchase.supplier_name).like(like),
            )
        )
    total = query.count()
    rows = (
        query.order_by(PharmacyPurchase.bill_date.desc(), PharmacyPurchase.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    counts = dict(
        db.query(PharmacyPurchaseItem.purchase_id, func.count(PharmacyPurchaseItem.id))
        .filter(PharmacyPurchaseItem.school_id == school.id)
        .group_by(PharmacyPurchaseItem.purchase_id)
        .all()
    )
    return {
        "items": [_purchase_out(r, counts.get(r.id, 0)) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/pharmacy/purchases/{purchase_id}", dependencies=PUR_READ)
def get_purchase(purchase_id: int, db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    purchase = _get(db, PharmacyPurchase, school.id, purchase_id, "Purchase bill")
    items = (
        db.query(PharmacyPurchaseItem)
        .filter(PharmacyPurchaseItem.purchase_id == purchase.id, PharmacyPurchaseItem.school_id == school.id)
        .order_by(PharmacyPurchaseItem.id.asc())
        .all()
    )
    return {
        "purchase": _purchase_out(purchase, len(items)),
        "items": [
            {
                "id": i.id,
                "product_id": i.product_id,
                "product_name": i.product_name,
                "brand": i.brand,
                "batch_no": i.batch_no,
                "expiry": i.expiry,
                "qty": i.qty,
                "free_qty": i.free_qty,
                "purchase_rate": _rupees(i.purchase_rate_minor),
                "mrp": _rupees(i.mrp_minor),
                "gst_rate": i.gst_rate,
                "amount": _rupees(i.amount_minor),
            }
            for i in items
        ],
    }


@router.post("/pharmacy/purchases", dependencies=PUR_WRITE)
def create_purchase(
    body: PurchaseIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    if not body.items:
        raise HTTPException(status_code=400, detail="Add at least one item to the bill.")
    purchase = _apply_purchase(db, school, body)
    purchase.created_by = _actor_label(actor)
    db.commit()
    db.refresh(purchase)
    write_audit(
        db, "pharmacy.purchase.created", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=purchase.bill_no or f"#{purchase.id}",
        ip=(request.client.host if request.client else ""),
        meta={"items": len(body.items), "total": _rupees(purchase.total_minor)},
    )
    return {"purchase": _purchase_out(purchase, len(body.items))}


@router.put("/pharmacy/purchases/{purchase_id}", dependencies=PUR_WRITE)
def update_purchase(
    purchase_id: int,
    body: PurchaseIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    purchase = _get(db, PharmacyPurchase, school.id, purchase_id, "Purchase bill")
    _reverse_purchase(db, school, purchase)
    updated = _apply_purchase(db, school, body, purchase)
    db.commit()
    db.refresh(updated)
    write_audit(db, "pharmacy.purchase.updated", school_id=school.id, actor_user_id=_actor_user_id(actor), target=updated.bill_no or f"#{updated.id}")
    return {"purchase": _purchase_out(updated, len(body.items))}


@router.delete("/pharmacy/purchases/{purchase_id}", dependencies=PUR_WRITE)
def delete_purchase(purchase_id: int, db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    purchase = _get(db, PharmacyPurchase, school.id, purchase_id, "Purchase bill")
    _reverse_purchase(db, school, purchase)
    db.delete(purchase)
    db.commit()
    write_audit(db, "pharmacy.purchase.deleted", school_id=school.id, actor_user_id=_actor_user_id(actor), target=purchase.bill_no or f"#{purchase_id}")
    return {"message": "Purchase bill deleted and stock reversed."}


# --------------------------------------------------------------------------
# Sales bills (module: sales)
# --------------------------------------------------------------------------

@router.get("/pharmacy/sales", dependencies=SAL_READ)
def list_sales(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    query = db.query(PharmacySale).filter(PharmacySale.school_id == school.id)
    term = _clean(q)
    if term:
        like = f"%{term.lower()}%"
        query = query.filter(
            or_(
                func.lower(PharmacySale.bill_no).like(like),
                func.lower(PharmacySale.customer_name).like(like),
                func.lower(PharmacySale.customer_phone).like(like),
            )
        )
    total = query.count()
    rows = (
        query.order_by(PharmacySale.bill_date.desc(), PharmacySale.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    counts = dict(
        db.query(PharmacySaleItem.sale_id, func.count(PharmacySaleItem.id))
        .filter(PharmacySaleItem.school_id == school.id)
        .group_by(PharmacySaleItem.sale_id)
        .all()
    )
    return {
        "items": [_sale_out(r, counts.get(r.id, 0)) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/pharmacy/sales/{sale_id}", dependencies=SAL_READ)
def get_sale(sale_id: int, db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    sale = _get(db, PharmacySale, school.id, sale_id, "Sale bill")
    items = (
        db.query(PharmacySaleItem)
        .filter(PharmacySaleItem.sale_id == sale.id, PharmacySaleItem.school_id == school.id)
        .order_by(PharmacySaleItem.id.asc())
        .all()
    )
    return {
        "sale": _sale_out(sale, len(items)),
        "items": [
            {
                "id": i.id,
                "product_id": i.product_id,
                "product_name": i.product_name,
                "batch_no": i.batch_no,
                "expiry": i.expiry,
                "qty": i.qty,
                "rate": _rupees(i.rate_minor),
                "amount": _rupees(i.amount_minor),
            }
            for i in items
        ],
    }


@router.post("/pharmacy/sales", dependencies=SAL_WRITE)
def create_sale(
    body: SaleIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    if not body.items:
        raise HTTPException(status_code=400, detail="Add at least one item to the bill.")
    sale = PharmacySale(
        school_id=school.id,
        bill_no=_clean(body.bill_no, 80) or f"S-{datetime.now(timezone.utc).strftime('%y%m%d%H%M%S')}",
        bill_date=_clean(body.bill_date, 10) or _today(),
        customer_name=_clean(body.customer_name),
        customer_phone=_clean(body.customer_phone, 30),
        payment_mode=_clean(body.payment_mode, 20) or "cash",
        notes=_clean(body.notes, 2000),
        created_by=_actor_label(actor),
    )
    db.add(sale)
    db.flush()

    subtotal = 0
    tax = 0
    for item in body.items:
        batch = _get(db, PharmacyBatch, school.id, item.batch_id, "Batch")
        qty = int(item.qty or 0)
        if qty <= 0:
            raise HTTPException(status_code=400, detail="Sale quantity must be greater than zero.")
        if _stock(batch) < qty:
            raise HTTPException(
                status_code=400,
                detail=f"Only {_stock(batch)} units left in batch {batch.batch_no or batch.id}.",
            )
        product = db.query(PharmacyProduct).filter(PharmacyProduct.id == batch.product_id).first()
        rate_minor = _minor(item.rate) if item.rate is not None else int(batch.mrp_minor or 0)
        amount = qty * rate_minor
        gst = int(getattr(product, "gst_rate", 0) or 0)
        subtotal += amount
        tax += int(round(amount * gst / 100.0))
        batch.qty_out = int(batch.qty_out or 0) + qty
        db.add(
            PharmacySaleItem(
                school_id=school.id,
                sale_id=sale.id,
                product_id=batch.product_id,
                batch_id=batch.id,
                product_name=(product.name if product else ""),
                batch_no=batch.batch_no or "",
                expiry=batch.expiry or "",
                qty=qty,
                rate_minor=rate_minor,
                amount_minor=amount,
            )
        )
    discount = _minor(body.discount)
    sale.subtotal_minor = subtotal
    sale.discount_minor = discount
    sale.tax_minor = tax
    sale.total_minor = max(0, subtotal - discount + tax)
    db.commit()
    db.refresh(sale)
    write_audit(
        db, "pharmacy.sale.created", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=sale.bill_no, ip=(request.client.host if request.client else ""),
        meta={"items": len(body.items), "total": _rupees(sale.total_minor)},
    )
    return {"sale": _sale_out(sale, len(body.items))}


@router.delete("/pharmacy/sales/{sale_id}", dependencies=SAL_WRITE)
def delete_sale(sale_id: int, db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    sale = _get(db, PharmacySale, school.id, sale_id, "Sale bill")
    items = (
        db.query(PharmacySaleItem)
        .filter(PharmacySaleItem.sale_id == sale.id, PharmacySaleItem.school_id == school.id)
        .all()
    )
    for item in items:
        batch = (
            db.query(PharmacyBatch)
            .filter(PharmacyBatch.id == item.batch_id, PharmacyBatch.school_id == school.id)
            .first()
        )
        if batch:
            batch.qty_out = max(0, int(batch.qty_out or 0) - int(item.qty or 0))
    db.delete(sale)
    db.commit()
    write_audit(db, "pharmacy.sale.deleted", school_id=school.id, actor_user_id=_actor_user_id(actor), target=sale.bill_no or f"#{sale_id}")
    return {"message": "Sale bill deleted and stock restored."}


# --------------------------------------------------------------------------
# PDF import (module: purchases)
# --------------------------------------------------------------------------

def _job_payload(job: PharmacyImportJob) -> Dict[str, Any]:
    try:
        data = json.loads(job.parsed_json or "{}")
    except (TypeError, ValueError):
        data = {}
    if isinstance(data, list):
        return {"rows": data, "header": {}}
    return {
        "rows": data.get("rows") if isinstance(data.get("rows"), list) else [],
        "header": data.get("header") if isinstance(data.get("header"), dict) else {},
    }


def _save_job_payload(job: PharmacyImportJob, rows: List[Dict[str, Any]], header: Optional[Dict[str, Any]] = None) -> None:
    job.parsed_json = json.dumps({"rows": rows, "header": header or {}}, ensure_ascii=False)
    job.row_count = len(rows)


def _job_out(job: PharmacyImportJob) -> Dict[str, Any]:
    payload = _job_payload(job)
    return {
        "id": job.id,
        "kind": job.kind or "bill",
        "pdf_url": job.pdf_url,
        "original_name": job.original_name,
        "provider": job.provider,
        "status": job.status,
        "row_count": job.row_count,
        "error": job.error,
        "header": payload["header"],
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "committed_at": job.committed_at.isoformat() if job.committed_at else None,
    }


@router.get("/pharmacy/imports", dependencies=PUR_READ)
def list_imports(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    rows = (
        db.query(PharmacyImportJob)
        .filter(PharmacyImportJob.school_id == school.id)
        .order_by(PharmacyImportJob.id.desc())
        .limit(30)
        .all()
    )
    return {"items": [_job_out(r) for r in rows]}


@router.post("/pharmacy/imports", dependencies=PUR_WRITE)
async def upload_import(
    file: UploadFile = File(...),
    kind: str = Form("bill"),
    auto: bool = Form(False),
    request: Request = None,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    filename = _clean(file.filename, 240)
    kind = "stock" if (kind or "").strip().lower() == "stock" else "bill"
    ip = (request.client.host if request and request.client else "")

    # Register / paper stock upload — PDFs are auto-extracted (when auto=true),
    # images are review-only (no OCR for handwriting) or entered by hand.
    if kind == "stock":
        suffix = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
        if suffix not in _STOCK_EXTS:
            raise HTTPException(status_code=400, detail="Upload a PDF or image (JPG, PNG, WEBP) of the register page.")
        data = await file.read()
        if not data or len(data) > MAX_PDF_BYTES:
            raise HTTPException(status_code=400, detail="File must be under 15 MB.")
        rel = f"pharmacy_imports/{uuid.uuid4().hex[:18]}{suffix}"
        url = save_bytes(rel, data, _IMPORT_CT[suffix])
        job = PharmacyImportJob(
            school_id=school.id,
            kind="stock",
            pdf_url=url,
            original_name=filename,
            status="uploaded",
            created_by=_actor_label(actor),
        )
        db.add(job)
        db.commit()
        db.refresh(job)

        if auto:
            rows: List[Dict[str, Any]] = []
            if suffix == ".pdf":
                result = await extract_bill(data, filename, _ai_call_credentials(db))
                rows = result.get("rows") or []
                job.provider = result.get("provider") or "none"
                job.error = result.get("warning") or ""
            if not rows:
                job.status = "failed"
                db.commit()
                return {"job": _job_out(job), "rows": [], "header": {}, "auto": False,
                        "warning": "Could not auto-read rows from this register. Open it for review or upload CSV/Excel (Marg)."}
            committed = _commit_stock_rows(db, school, rows)
            if committed == 0:
                raise HTTPException(status_code=400, detail="No valid stock rows found — every row needs a name and quantity.")
            job.status = "committed"
            job.committed_at = datetime.now(timezone.utc)
            _save_job_payload(job, rows, {})
            db.commit()
            write_audit(
                db, "pharmacy.import.committed", school_id=school.id, actor_user_id=_actor_user_id(actor),
                target=job.original_name or f"job #{job.id}", ip=ip, meta={"rows": committed, "kind": "stock", "auto": True},
            )
            return {"message": "Imported to stock.", "rows_saved": committed, "job": _job_out(job), "auto": True}

        return {"job": _job_out(job), "rows": [], "header": {}, "warning": "Add or confirm the stock rows, then commit."}

    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Upload a PDF bill. Use the manual grid for other formats.")
    data = await file.read()
    if not data or len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=400, detail="PDF must be under 15 MB.")
    if not data.lstrip().startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="That file is not a valid PDF.")

    rel = f"pharmacy_bills/{uuid.uuid4().hex[:18]}.pdf"
    url = save_bytes(rel, data, "application/pdf")
    job = PharmacyImportJob(
        school_id=school.id,
        kind="bill",
        pdf_url=url,
        original_name=filename,
        status="parsing",
        created_by=_actor_label(actor),
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    result = await extract_bill(data, filename, _ai_call_credentials(db))
    rows = result.get("rows") or []
    header = result.get("header") or {}
    job.provider = result.get("provider") or "none"
    job.error = result.get("warning") or ""
    job.status = "parsed" if rows else "failed"
    _save_job_payload(job, rows, header)

    if auto and rows:
        body_in = PurchaseIn(
            bill_no=header.get("bill_no") or "",
            supplier_name=header.get("supplier_name") or "",
            bill_date=header.get("bill_date") or _today(),
            pdf_url=url,
            import_job_id=job.id,
            items=[PurchaseItemIn(**{k: v for k, v in row.items() if k in PurchaseItemIn.model_fields}) for row in rows],
        )
        purchase = _apply_purchase(db, school, body_in)
        purchase.created_by = _actor_label(actor)
        job.status = "committed"
        job.committed_at = datetime.now(timezone.utc)
        _save_job_payload(job, rows, header)
        db.commit()
        db.refresh(purchase)
        write_audit(
            db, "pharmacy.import.committed", school_id=school.id, actor_user_id=_actor_user_id(actor),
            target=job.original_name or f"job #{job.id}", ip=ip,
            meta={"rows": len(rows), "total": _rupees(purchase.total_minor), "auto": True},
        )
        return {"message": "Imported.", "purchase": _purchase_out(purchase, len(rows)), "job": _job_out(job), "auto": True}

    db.commit()
    db.refresh(job)
    return {"job": _job_out(job), "rows": rows, "header": header, "warning": result.get("warning") or ""}


@router.post("/pharmacy/imports/marg", dependencies=PUR_WRITE)
async def upload_marg(
    file: UploadFile = File(...),
    request: Request = None,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    """Marg ERP CSV/Excel stock export -> auto-import to products + batches.

    Marg exports the live stock snapshot (item, company, batch, expiry, qty,
    PTR, MRP), so there is nothing to review — every row is upserted at once.
    """
    school = _school(actor)
    filename = _clean(file.filename, 240)
    suffix = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
    if suffix not in MARG_EXTS:
        raise HTTPException(status_code=400, detail="Upload a Marg CSV or Excel (.xlsx) export.")
    data = await file.read()
    if not data or len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=400, detail="File must be under 15 MB.")

    try:
        parsed = parse_spreadsheet(data, filename)
    except Exception as exc:  # noqa: BLE001 - surface a clean message
        raise HTTPException(status_code=400, detail=f"Could not read this file: {exc}")

    rows = parsed.get("rows") or []
    if not rows:
        raise HTTPException(status_code=400, detail="No stock rows found. Check the header row (item, company, batch, expiry, qty, PTR, MRP).")

    job = PharmacyImportJob(
        school_id=school.id,
        kind="stock",
        original_name=filename,
        provider="marg",
        status="committed",
        created_by=_actor_label(actor),
        committed_at=datetime.now(timezone.utc),
    )
    _save_job_payload(job, rows, {})
    committed = _commit_stock_rows(db, school, rows)
    if committed == 0:
        db.rollback()
        raise HTTPException(status_code=400, detail="No valid stock rows — every row needs a name and quantity.")
    db.add(job)
    db.commit()
    db.refresh(job)
    write_audit(
        db, "pharmacy.import.committed", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=job.original_name or f"job #{job.id}", ip=(request.client.host if request and request.client else ""),
        meta={"rows": committed, "kind": "marg", "auto": True},
    )
    return {"message": "Marg import complete.", "rows_saved": committed, "job": _job_out(job)}


@router.get("/pharmacy/imports/{job_id}", dependencies=PUR_READ)
def get_import(job_id: int, db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    job = _get(db, PharmacyImportJob, school.id, job_id, "Import job")
    payload = _job_payload(job)
    return {"job": _job_out(job), "rows": payload["rows"], "header": payload["header"]}


@router.put("/pharmacy/imports/{job_id}", dependencies=PUR_WRITE)
def save_import_rows(
    job_id: int,
    body: ImportRowsIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    job = _get(db, PharmacyImportJob, school.id, job_id, "Import job")
    if job.status == "committed":
        raise HTTPException(status_code=400, detail="This import is already saved to stock.")
    _save_job_payload(job, body.rows, body.header)
    job.status = "parsed" if body.rows else "failed"
    db.commit()
    db.refresh(job)
    return {"job": _job_out(job)}


@router.post("/pharmacy/imports/{job_id}/commit", dependencies=PUR_WRITE)
def commit_import(
    job_id: int,
    body: CommitImportIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    job = _get(db, PharmacyImportJob, school.id, job_id, "Import job")
    if job.status == "committed":
        raise HTTPException(status_code=400, detail="This import is already saved to stock.")
    payload = _job_payload(job)
    rows = body.rows if body.rows is not None else payload["rows"]
    if not rows:
        raise HTTPException(status_code=400, detail="No rows to save. Add at least one line.")
    header = payload["header"] or {}

    # Register / paper stock import → upsert products + batches directly, no
    # supplier bill. Every row still goes through human review first.
    if job.kind == "stock":
        committed = _commit_stock_rows(db, school, rows)
        if committed == 0:
            raise HTTPException(status_code=400, detail="Every stock row needs a quantity greater than zero.")
        job.status = "committed"
        job.committed_at = datetime.now(timezone.utc)
        _save_job_payload(job, rows, header)
        db.commit()
        write_audit(
            db, "pharmacy.import.committed", school_id=school.id, actor_user_id=_actor_user_id(actor),
            target=job.original_name or f"job #{job.id}", ip=(request.client.host if request.client else ""),
            meta={"rows": committed, "kind": "stock"},
        )
        return {"message": "Saved to stock.", "rows_saved": committed, "job": _job_out(job)}

    body_in = PurchaseIn(
        bill_no=body.bill_no or header.get("bill_no") or "",
        supplier_name=body.supplier_name or header.get("supplier_name") or "",
        bill_date=body.bill_date or header.get("bill_date") or _today(),
        pdf_url=job.pdf_url,
        import_job_id=job.id,
        items=[PurchaseItemIn(**{k: v for k, v in row.items() if k in PurchaseItemIn.model_fields}) for row in rows],
    )
    purchase = _apply_purchase(db, school, body_in)
    purchase.created_by = _actor_label(actor)
    job.status = "committed"
    job.committed_at = datetime.now(timezone.utc)
    _save_job_payload(job, rows, header)
    db.commit()
    db.refresh(purchase)
    write_audit(
        db, "pharmacy.import.committed", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=job.original_name or f"job #{job.id}", ip=(request.client.host if request.client else ""),
        meta={"rows": len(rows), "total": _rupees(purchase.total_minor)},
    )
    return {"message": "Saved to stock.", "purchase": _purchase_out(purchase, len(rows)), "job": _job_out(job)}


# --------------------------------------------------------------------------
# Public catalog: draft → publish → QR (module: catalog)
# --------------------------------------------------------------------------

def _catalog_settings(db: Session, school_id: int) -> Dict[str, Any]:
    row = db.query(PharmacyCatalogSetting).filter(PharmacyCatalogSetting.school_id == school_id).first()
    merged = dict(DEFAULT_VISIBILITY)
    if row:
        try:
            saved = json.loads(row.settings_json or "{}")
        except (TypeError, ValueError):
            saved = {}
        if isinstance(saved, dict):
            merged.update({k: v for k, v in saved.items() if k in DEFAULT_VISIBILITY})
    return merged


def _build_catalog_rows(db: Session, school: School, settings: Dict[str, Any]) -> List[Dict[str, Any]]:
    products = (
        db.query(PharmacyProduct)
        .filter(PharmacyProduct.school_id == school.id, PharmacyProduct.is_active.is_(True))
        .order_by(PharmacyProduct.name.asc())
        .all()
    )
    batches: Dict[int, List[PharmacyBatch]] = {}
    for batch in (
        db.query(PharmacyBatch).filter(PharmacyBatch.school_id == school.id).order_by(PharmacyBatch.expiry.asc()).all()
    ):
        batches.setdefault(batch.product_id, []).append(batch)

    rows = []
    for product in products:
        lots = batches.get(product.id, [])
        stock = sum(_stock(b) for b in lots)
        if stock <= 0 and not settings.get("show_out_of_stock", False):
            continue
        priced = [b for b in lots if _stock(b) > 0]
        nearest = min((b.expiry for b in priced if b.expiry), default="")
        purchase_avg = 0
        if priced:
            units = sum(_stock(b) for b in priced)
            if units:
                purchase_avg = int(round(sum(_stock(b) * int(b.purchase_rate_minor or 0) for b in priced) / units))
        row: Dict[str, Any] = {
            "id": product.id,
            "name": product.name,
            "generic_name": product.generic_name or "",
            "brand": product.brand or "",
            "category": product.category or "",
            "pack_size": product.pack_size or "",
            "sale_rate": _rupees(product.mrp_minor),
        }
        if settings.get("mrp"):
            row["mrp"] = _rupees(product.mrp_minor)
        if settings.get("purchase_rate"):
            row["purchase_rate"] = _rupees(purchase_avg)
        if settings.get("stock_qty"):
            row["stock"] = stock
        if settings.get("expiry"):
            row["nearest_expiry"] = nearest
        if settings.get("batch_no") or settings.get("expiry"):
            row["batches"] = [
                {
                    **({"batch_no": b.batch_no or ""} if settings.get("batch_no") else {}),
                    **({"expiry": b.expiry or ""} if settings.get("expiry") else {}),
                    **({"stock": _stock(b)} if settings.get("stock_qty") else {}),
                }
                for b in priced
            ]
        rows.append(row)
    return rows


def _public_catalog_url(slug: str, token: str = "") -> str:
    cfg = get_settings()
    base = str(getattr(cfg, "PUBLIC_APP_URL", "") or "").rstrip("/")
    if not base:
        base = ""
    suffix = f"?t={token}" if token else ""
    return f"{base}/pharmacy/{slug}/catalog{suffix}"


@router.get("/pharmacy/catalog/draft", dependencies=CAT_READ)
def catalog_draft(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    settings = _catalog_settings(db, school.id)
    rows = _build_catalog_rows(db, school, settings)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    current = (
        db.query(PharmacyCatalogPublication)
        .filter(PharmacyCatalogPublication.school_id == school.id, PharmacyCatalogPublication.is_current.is_(True))
        .order_by(PharmacyCatalogPublication.id.desc())
        .first()
    )
    return {
        "settings": settings,
        "rows": rows,
        "row_count": len(rows),
        "slug": site.slug if site else "",
        "public_path": _public_catalog_url(site.slug if site else ""),
        "published": bool(current),
        "publication": {
            "id": current.id,
            "version": current.version,
            "published_at": current.published_at.isoformat() if current and current.published_at else None,
            "token": current.token,
        }
        if current
        else None,
        "site_live": bool(site and site.is_published),
    }


@router.get("/pharmacy/catalog/settings", dependencies=CAT_READ)
def get_catalog_settings(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    return {"settings": _catalog_settings(db, school.id)}


@router.put("/pharmacy/catalog/settings", dependencies=CAT_WRITE)
def save_catalog_settings(
    body: CatalogSettingsIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    incoming = {k: v for k, v in (body.settings or {}).items() if k in DEFAULT_VISIBILITY}
    merged = {**_catalog_settings(db, school.id), **incoming}
    row = db.query(PharmacyCatalogSetting).filter(PharmacyCatalogSetting.school_id == school.id).first()
    if not row:
        row = PharmacyCatalogSetting(school_id=school.id)
        db.add(row)
    row.settings_json = json.dumps(merged, ensure_ascii=False)
    db.commit()
    return {"settings": merged}


@router.post("/pharmacy/catalog/publish", dependencies=CAT_WRITE)
def publish_catalog(
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    settings = _catalog_settings(db, school.id)
    rows = _build_catalog_rows(db, school, settings)
    if not rows:
        raise HTTPException(status_code=400, detail="Nothing to publish yet — add stock first.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Create your website first so the QR page has a public URL.")

    db.query(PharmacyCatalogPublication).filter(
        PharmacyCatalogPublication.school_id == school.id, PharmacyCatalogPublication.is_current.is_(True)
    ).update({PharmacyCatalogPublication.is_current: False}, synchronize_session=False)
    previous = (
        db.query(PharmacyCatalogPublication)
        .filter(PharmacyCatalogPublication.school_id == school.id)
        .order_by(PharmacyCatalogPublication.version.desc())
        .first()
    )
    version = int(previous.version or 0) + 1 if previous else 1
    token = secrets.token_urlsafe(16)
    publication = PharmacyCatalogPublication(
        school_id=school.id,
        token=token,
        version=version,
        is_current=True,
        published_by=_actor_label(actor),
        published_json=json.dumps(
            {
                "settings": settings,
                "rows": rows,
                "published_at": datetime.now(timezone.utc).isoformat(),
                "slug": site.slug,
            },
            ensure_ascii=False,
        ),
    )
    db.add(publication)
    db.commit()
    db.refresh(publication)
    write_audit(
        db, "pharmacy.catalog.published", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=site.slug, ip=(request.client.host if request.client else ""),
        meta={"version": version, "rows": len(rows)},
    )
    return {
        "message": "Price list published.",
        "publication": {"id": publication.id, "version": version, "token": token, "published_at": publication.published_at.isoformat()},
        "public_path": _public_catalog_url(site.slug, token),
    }


@router.post("/pharmacy/catalog/unpublish", dependencies=CAT_WRITE)
def unpublish_catalog(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    changed = db.query(PharmacyCatalogPublication).filter(
        PharmacyCatalogPublication.school_id == school.id, PharmacyCatalogPublication.is_current.is_(True)
    ).update({PharmacyCatalogPublication.is_current: False}, synchronize_session=False)
    db.commit()
    write_audit(db, "pharmacy.catalog.unpublished", school_id=school.id, actor_user_id=_actor_user_id(actor))
    return {"message": "Price list unpublished." if changed else "It was not published.", "changed": bool(changed)}


@router.get("/pharmacy/catalog/publications", dependencies=CAT_READ)
def catalog_publications(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    rows = (
        db.query(PharmacyCatalogPublication)
        .filter(PharmacyCatalogPublication.school_id == school.id)
        .order_by(PharmacyCatalogPublication.id.desc())
        .limit(20)
        .all()
    )
    return {
        "items": [
            {
                "id": r.id,
                "version": r.version,
                "is_current": bool(r.is_current),
                "published_by": r.published_by,
                "published_at": r.published_at.isoformat() if r.published_at else None,
            }
            for r in rows
        ]
    }


@router.get("/pharmacy/catalog/qr.png", dependencies=CAT_READ)
def catalog_qr(
    request: Request,
    size: int = Query(512, ge=128, le=1024),
    token: str = "",
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Create your website first.")
    if not token:
        current = (
            db.query(PharmacyCatalogPublication)
            .filter(PharmacyCatalogPublication.school_id == school.id, PharmacyCatalogPublication.is_current.is_(True))
            .first()
        )
        token = current.token if current else ""
    url = _public_catalog_url(site.slug, token)
    if not str(getattr(get_settings(), "PUBLIC_APP_URL", "") or "").strip():
        url = str(request.base_url).rstrip("/") + f"/pharmacy/{site.slug}/catalog" + (f"?t={token}" if token else "")
    png = qr_png(url, size=size)
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "no-store"})


# --------------------------------------------------------------------------
# Public QR page (no auth — published snapshot only)
# --------------------------------------------------------------------------

def _public_site(db: Session, slug: str) -> tuple:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == (slug or "").strip().lower()).first()
    if not site:
        raise HTTPException(status_code=404, detail="Store not found.")
    school = db.query(School).filter(School.id == site.school_id).first()
    if not school or not school.is_active or not school_is_approved(school):
        raise HTTPException(status_code=404, detail="Store is not available.")
    return site, school


@router.get("/public/pharmacy/{slug}/catalog")
def public_catalog(
    slug: str,
    token: str = "",
    db: Session = Depends(get_db),
):
    site, school = _public_site(db, slug)
    category = (school.business_category or "").strip().lower()
    if category != "pharmacy":
        raise HTTPException(status_code=404, detail="This store does not publish a medicine price list.")
    if not module_enabled_for_school(db, school, "catalog"):
        raise HTTPException(status_code=404, detail="Price list is not enabled for this store.")

    query = db.query(PharmacyCatalogPublication).filter(
        PharmacyCatalogPublication.school_id == school.id,
        PharmacyCatalogPublication.is_current.is_(True),
    )
    if token:
        query = db.query(PharmacyCatalogPublication).filter(
            PharmacyCatalogPublication.school_id == school.id,
            PharmacyCatalogPublication.token == token,
        )
    publication = query.order_by(PharmacyCatalogPublication.id.desc()).first()
    if not publication:
        raise HTTPException(status_code=404, detail="The store has not published its price list yet.")

    try:
        payload = json.loads(publication.published_json or "{}")
    except (TypeError, ValueError):
        payload = {}
    return {
        "store": {
            "name": site.brand_name or school.school_name,
            "slug": site.slug,
            "logo_url": site.logo_url or "",
            "phone": school.phone or "",
            "city": school.city or "",
            "theme_color": site.theme_color or "royal",
        },
        "settings": payload.get("settings") or {},
        "rows": payload.get("rows") or [],
        "row_count": len(payload.get("rows") or []),
        "version": publication.version,
        "published_at": publication.published_at.isoformat() if publication.published_at else None,
    }


@router.get("/public/pharmacy/{slug}/catalog/qr.png")
def public_catalog_qr(
    slug: str,
    request: Request,
    token: str = "",
    size: int = Query(512, ge=128, le=1024),
    db: Session = Depends(get_db),
):
    site, _school = _public_site(db, slug)
    # A printed poster must point at the public app, not the API origin
    # (`:8020`), so PUBLIC_APP_URL wins whenever it is configured.
    base = str(getattr(get_settings(), "PUBLIC_APP_URL", "") or "").rstrip("/") or str(request.base_url).rstrip("/")
    # Public QR is intentionally token-free so a printed code always resolves to
    # the store's *current* list; the old token URL keeps working for old prints.
    url = f"{base}/pharmacy/{site.slug}/catalog"
    return Response(content=qr_png(url, size=size), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


# --------------------------------------------------------------------------
# UP FSDA compliance: draft → publish → QR (module: compliance)
# --------------------------------------------------------------------------

_COMPLIANCE_FIELDS = (
    "dl_number", "dl_form", "dl_holder_name", "dl_issuing_authority",
    "dl_valid_from", "dl_valid_to", "dl_cert_url",
    "pharmacist_name", "pharmacist_reg_no", "pharmacist_council",
    "pharmacist_valid_from", "pharmacist_valid_to", "pharmacist_photo_url",
    "premises_line1", "premises_line2", "premises_city", "premises_state",
    "premises_pin", "premises_phone", "is_hospital_pharmacy",
)


def _compliance_profile(db: Session, school_id: int) -> PharmacyComplianceProfile:
    row = (
        db.query(PharmacyComplianceProfile)
        .filter(PharmacyComplianceProfile.school_id == school_id)
        .first()
    )
    if not row:
        row = PharmacyComplianceProfile(school_id=school_id)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _compliance_draft(profile: PharmacyComplianceProfile) -> Dict[str, Any]:
    return {f: getattr(profile, f) for f in _COMPLIANCE_FIELDS}


def _public_compliance_url(slug: str) -> str:
    cfg = get_settings()
    base = str(getattr(cfg, "PUBLIC_APP_URL", "") or "").rstrip("/")
    return f"{base}/pharmacy/{slug}/compliance"


def _compliance_stock_rows(db: Session, school: School, hospital: bool) -> List[Dict[str, Any]]:
    settings = dict(DEFAULT_VISIBILITY)
    settings["mrp"] = True
    settings["sale_rate"] = True
    settings["stock_qty"] = True
    settings["batch_no"] = True
    settings["expiry"] = True
    settings["show_out_of_stock"] = False
    settings["purchase_rate"] = bool(hospital)
    return _build_catalog_rows(db, school, settings)


@router.get("/pharmacy/compliance", dependencies=COMP_READ)
def get_compliance(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    school = _school(actor)
    profile = _compliance_profile(db, school.id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    published = {}
    if profile.published_json:
        try:
            published = json.loads(profile.published_json or "{}")
        except (TypeError, ValueError):
            published = {}
    return {
        "draft": _compliance_draft(profile),
        "is_published": bool(profile.is_published),
        "published": published,
        "published_at": profile.published_at.isoformat() if profile.published_at else None,
        "published_by": profile.published_by or "",
        "slug": site.slug if site else "",
        "public_path": _public_compliance_url(site.slug) if site else "",
        "site_live": bool(site and site.is_published),
    }


@router.put("/pharmacy/compliance", dependencies=COMP_WRITE)
def save_compliance(
    body: ComplianceProfileIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    profile = _compliance_profile(db, school.id)
    data = body.model_dump()
    for field in _COMPLIANCE_FIELDS:
        setattr(profile, field, data.get(field))
    profile.is_published = False
    db.commit()
    db.refresh(profile)
    return {"draft": _compliance_draft(profile), "is_published": False}


@router.post("/pharmacy/compliance/publish", dependencies=COMP_WRITE)
def publish_compliance(
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    profile = _compliance_profile(db, school.id)
    draft = _compliance_draft(profile)
    if not (draft.get("dl_number") or "").strip() and not (draft.get("pharmacist_reg_no") or "").strip():
        raise HTTPException(status_code=400, detail="Add your drug licence number or registered pharmacist details before publishing.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Create your website first so the compliance page has a public URL.")

    profile.published_json = json.dumps(draft, ensure_ascii=False)
    profile.is_published = True
    profile.published_at = datetime.now(timezone.utc)
    profile.published_by = _actor_label(actor)
    db.commit()
    db.refresh(profile)
    write_audit(
        db, "pharmacy.compliance.published", school_id=school.id, actor_user_id=_actor_user_id(actor),
        target=site.slug, ip=(request.client.host if request.client else ""),
    )
    return {
        "message": "Compliance details published.",
        "is_published": True,
        "public_path": _public_compliance_url(site.slug),
        "published_at": profile.published_at.isoformat() if profile.published_at else None,
    }


@router.post("/pharmacy/compliance/unpublish", dependencies=COMP_WRITE)
def unpublish_compliance(
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    profile = _compliance_profile(db, school.id)
    changed = bool(profile.is_published)
    profile.is_published = False
    db.commit()
    write_audit(db, "pharmacy.compliance.unpublished", school_id=school.id, actor_user_id=_actor_user_id(actor),
                ip=(request.client.host if request.client else ""))
    return {"message": "Compliance details unpublished." if changed else "It was not published.", "changed": changed}


@router.get("/pharmacy/compliance/qr.png", dependencies=COMP_READ)
def compliance_qr(
    request: Request,
    size: int = Query(512, ge=128, le=1024),
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    school = _school(actor)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Create your website first.")
    url = _public_compliance_url(site.slug)
    if not str(getattr(get_settings(), "PUBLIC_APP_URL", "") or "").strip():
        url = str(request.base_url).rstrip("/") + f"/pharmacy/{site.slug}/compliance"
    png = qr_png(url, size=size)
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "no-store"})


# --------------------------------------------------------------------------
# Public compliance page (no auth — published snapshot + live stock)
# --------------------------------------------------------------------------

@router.get("/public/pharmacy/{slug}/compliance")
def public_compliance(
    slug: str,
    db: Session = Depends(get_db),
):
    site, school = _public_site(db, slug)
    category = (school.business_category or "").strip().lower()
    if category != "pharmacy":
        raise HTTPException(status_code=404, detail="This store does not publish compliance details.")
    if not module_enabled_for_school(db, school, "compliance"):
        raise HTTPException(status_code=404, detail="Compliance details are not enabled for this store.")

    profile = (
        db.query(PharmacyComplianceProfile)
        .filter(PharmacyComplianceProfile.school_id == school.id)
        .first()
    )
    if not profile or not profile.is_published:
        raise HTTPException(status_code=404, detail="The store has not published its compliance details yet.")

    try:
        compliance = json.loads(profile.published_json or "{}")
    except (TypeError, ValueError):
        compliance = {}

    hospital = bool(compliance.get("is_hospital_pharmacy", False))
    rows = _compliance_stock_rows(db, school, hospital)

    return {
        "store": {
            "name": site.brand_name or school.school_name,
            "slug": site.slug,
            "logo_url": site.logo_url or "",
            "phone": school.phone or "",
            "city": school.city or "",
            "theme_color": site.theme_color or "royal",
        },
        "compliance": compliance,
        "is_hospital_pharmacy": hospital,
        "rows": rows,
        "row_count": len(rows),
        "published_at": profile.published_at.isoformat() if profile.published_at else None,
    }


@router.get("/public/pharmacy/{slug}/compliance/qr.png")
def public_compliance_qr(
    slug: str,
    request: Request,
    size: int = Query(512, ge=128, le=1024),
    db: Session = Depends(get_db),
):
    site, _school = _public_site(db, slug)
    # Same rule as the price-list QR: encode the public app origin, never the
    # API host, so a scanned counter poster opens the customer page.
    base = str(getattr(get_settings(), "PUBLIC_APP_URL", "") or "").rstrip("/") or str(request.base_url).rstrip("/")
    url = f"{base}/pharmacy/{site.slug}/compliance"
    return Response(content=qr_png(url, size=size), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


__all__ = ["router"]
