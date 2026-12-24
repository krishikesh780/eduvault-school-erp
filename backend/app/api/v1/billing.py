"""Billing & subscription POS for the platform team.

Everything here is the *platform's* billing of its tenants: plan catalogue,
per-client subscriptions, add-on services, quotations/invoices, payments and
professional email delivery. Tenant data is never exposed: each route is
guarded by `manage_billing`, and the only tenant-facing endpoint (`/billing/me`)
is scoped to the caller's own `school_id`.
"""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.core import billing as B
from app.core import plans as P
from app.core.audit import write_audit
from app.core.auth import (
    get_current_actor,
    get_school_actor,
    require_admin_perm,
    require_school_codes_school,
)
from app.core.catalog import catalog_rows, sanitize_plan_modules
from app.core.mailer import is_configured as mailer_configured
from app.core.mailer import send_email
from app.db.database import get_db
from app.models.models import (
    BillingDocument,
    BillingPayment,
    BillingPlan,
    ClientService,
    ClientSubscription,
    FeatureModule,
    School,
    WebsiteTheme,
)
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

router = APIRouter()


# ── input models ───────────────────────────────────────────────────────────
class PlanIn(BaseModel):
    code: Optional[str] = None
    name: str = ""
    description: str = ""
    price: Optional[float] = None
    price_minor: Optional[int] = None
    billing_cycle: str = "monthly"
    features: Optional[List[str]] = None
    not_included: Optional[List[str]] = None
    limits: Optional[Dict[str, Any]] = None
    # Module entitlement: `modules` applies to every category, `modules_by_category`
    # overrides one vertical. Empty → the category's built-in modules.
    modules: Optional[List[str]] = None
    modules_by_category: Optional[Dict[str, List[str]]] = None
    custom_price: Optional[bool] = None
    is_active: bool = True
    is_public: bool = True
    is_featured: Optional[bool] = None
    proration_policy: Optional[str] = None
    sort_order: int = 100


class SubscriptionIn(BaseModel):
    plan_id: Optional[int] = None
    # None = leave the stored status untouched (omitted field must not reset it).
    status: Optional[str] = None
    billing_cycle: Optional[str] = None
    price: Optional[float] = None
    price_minor: Optional[int] = None
    discount_percent: Optional[int] = None
    seats: Optional[int] = None
    started_on: Optional[str] = None
    renews_on: Optional[str] = None
    trial_ends_on: Optional[str] = None
    auto_renew: Optional[bool] = None
    notes: Optional[str] = None
    limits: Optional[Dict[str, Any]] = None
    # "assignment" (default) is the manual override the desk has always used;
    # "change" routes a plan switch through the prorated engine instead.
    mode: str = "assignment"


class ServiceIn(BaseModel):
    name: str = ""
    description: str = ""
    amount: Optional[float] = None
    amount_minor: Optional[int] = None
    cycle: str = "monthly"
    quantity: Optional[int] = None
    is_active: bool = True
    started_on: Optional[str] = None
    renews_on: Optional[str] = None
    sort_order: int = 100


class LineIn(BaseModel):
    description: str = ""
    quantity: Optional[float] = 1
    rate: Optional[float] = None
    rate_minor: Optional[int] = None
    note: str = ""


class DocumentIn(BaseModel):
    doc_type: str = "invoice"
    school_id: Optional[int] = None
    client_name: str = ""
    client_email: str = ""
    client_phone: str = ""
    client_address: str = ""
    status: str = "draft"
    issue_date: Optional[str] = None
    due_date: Optional[str] = None
    period_start: Optional[str] = None
    period_end: Optional[str] = None
    currency: Optional[str] = None
    lines: Optional[List[LineIn]] = None
    discount: Optional[float] = None
    discount_minor: Optional[int] = None
    tax_percent: Optional[float] = None
    notes: Optional[str] = None
    terms: Optional[str] = None


class PlanChangeIn(BaseModel):
    """Request a priced plan change. `confirm` turns a quote into an intent."""

    plan_id: Optional[int] = None
    billing_cycle: Optional[str] = None
    note: str = ""
    confirm: bool = False
    apply_now: bool = False


class PaymentIn(BaseModel):
    amount: Optional[float] = None
    amount_minor: Optional[int] = None
    method: str = "upi"
    reference: str = ""
    paid_on: Optional[str] = None
    note: str = ""


class SendIn(BaseModel):
    to: str = ""
    subject: str = ""
    message: str = ""
    mark_sent: bool = True


class SettingsIn(BaseModel):
    company_name: Optional[str] = None
    legal_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    website: Optional[str] = None
    address: Optional[str] = None
    gstin: Optional[str] = None
    pan: Optional[str] = None
    logo_url: Optional[str] = None
    currency: Optional[str] = None
    invoice_prefix: Optional[str] = None
    quotation_prefix: Optional[str] = None
    default_tax_percent: Optional[float] = None
    default_terms: Optional[str] = None
    footer_note: Optional[str] = None
    account_holder: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account: Optional[str] = None
    ifsc_code: Optional[str] = None
    upi_id: Optional[str] = None
    paypal_link: Optional[str] = None
    payoneer_link: Optional[str] = None
    bank_details: Optional[str] = None
    payment_link: Optional[str] = None
    brand_color: Optional[str] = None


class GenerateIn(BaseModel):
    doc_type: str = "invoice"
    tax_percent: Optional[float] = None
    discount_percent: Optional[int] = None
    due_days: Optional[int] = None
    period_start: Optional[str] = None
    period_end: Optional[str] = None
    include_services: bool = True
    notes: str = ""


class ConvertIn(BaseModel):
    issue_date: Optional[str] = None
    due_date: Optional[str] = None
    period_start: Optional[str] = None
    period_end: Optional[str] = None


class ReminderIn(BaseModel):
    days: int = 14
    school_ids: Optional[List[int]] = None
    create_invoice: bool = True
    send_email: bool = True
    tax_percent: Optional[float] = None


# ── helpers ────────────────────────────────────────────────────────────────
def _actor_label(actor: dict) -> str:
    school = actor.get("school")
    member = actor.get("member")
    user = actor.get("user")
    if school is not None and getattr(school, "role", "") == "super_admin":
        return (getattr(school, "email", "") or "Super Admin")[:160]
    if member is not None:
        return (getattr(member, "name", "") or getattr(member, "email", "") or "Platform Team")[:160]
    if user is not None:
        return (getattr(user, "email", "") or "Platform Team")[:160]
    return "Platform Team"


def _audit(
    db: Session,
    action: str,
    actor: dict,
    *,
    school_id: Optional[int] = None,
    target: str = "",
    request: Optional[Request] = None,
    meta: Optional[dict] = None,
) -> None:
    user = actor.get("user") if isinstance(actor, dict) else None
    write_audit(
        db,
        action,
        school_id=school_id,
        actor_user_id=getattr(user, "id", None),
        target=target,
        ip=(request.client.host if request and request.client else "")[:60],
        meta=meta or {},
    )


def _today() -> str:
    return date.today().isoformat()


def _school_or_404(db: Session, school_id: int) -> School:
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client not found.")
    return school


def _subscription(db: Session, school_id: int) -> Optional[ClientSubscription]:
    return db.query(ClientSubscription).filter(ClientSubscription.school_id == school_id).first()


def _services(db: Session, school_id: int) -> List[ClientService]:
    return (
        db.query(ClientService)
        .filter(ClientService.school_id == school_id)
        .order_by(ClientService.sort_order.asc(), ClientService.id.asc())
        .all()
    )


def _service_out(item: ClientService) -> dict:
    return {
        "id": item.id,
        "name": item.name,
        "description": item.description or "",
        "amount": B.to_major(item.amount_minor),
        "amount_minor": int(item.amount_minor or 0),
        "cycle": B.normalize_cycle(item.cycle, "one_time"),
        "cycle_label": B.cycle_label(item.cycle),
        "quantity": int(item.quantity or 1),
        "is_active": bool(item.is_active),
        "started_on": item.started_on or "",
        "renews_on": item.renews_on or "",
        "monthly_value": B.to_major(
            B.monthly_value_minor(int(item.amount_minor or 0) * int(item.quantity or 1), item.cycle)
        ),
    }


def _expiry_info(sub: Optional[ClientSubscription]) -> dict:
    """Lifecycle position of one subscription; never raises on a read path."""
    try:
        from app.core.subscriptions import expiry_state

        return expiry_state(sub)
    except Exception:  # noqa: BLE001 - payload must render even if the engine is unavailable
        return {"state": "", "grace_ends_on": "", "days_left": None}


def _pending_change_info(db: Session, school_id: int) -> Optional[dict]:
    """The next change that will land on its own — the client banner reads this."""
    try:
        from app.core import plan_changes as PC

        row = PC.pending_change(db, school_id)
        if row is None:
            return None
        return {
            "id": int(row.id),
            "change_type": row.change_type or "",
            "to_plan_name": row.to_plan_name or "",
            "to_plan_code": row.to_plan_code or "",
            "effective_on": row.effective_on or "",
            "total_minor": int(row.total_minor or 0),
        }
    except Exception:  # noqa: BLE001 - payload must render even if the engine is unavailable
        return None


def _subscription_out(db: Session, school: School, sub: Optional[ClientSubscription]) -> dict:
    if not sub:
        return {
            "configured": False,
            "school_id": school.id,
            "plan_id": None,
            "plan_name": "",
            "status": "none",
            "billing_cycle": "monthly",
            "billing_cycle_label": "Monthly",
            "price": 0.0,
            "price_minor": 0,
            "discount_percent": 0,
            "seats": 1,
            "started_on": "",
            "renews_on": "",
            "trial_ends_on": "",
            "auto_renew": True,
            "notes": "",
            "currency": "INR",
            "days_to_renew": None,
            "expiry_state": "",
            "grace_ends_on": "",
            "days_to_expiry": None,
            "pending_change": _pending_change_info(db, school.id),
            "monthly_value": 0.0,
        }
    price_minor = int(sub.price_minor or 0)
    base_limits = P.default_limits_for_code((sub.plan_name or "").lower())
    plan_limits = base_limits
    plan_row = None
    if sub.plan_id:
        plan_row = db.query(BillingPlan).filter(BillingPlan.id == sub.plan_id).first()
        if plan_row is not None:
            plan_limits = P.parse_limits(getattr(plan_row, "limits_json", None), P.default_limits_for_code(plan_row.code))
    limits = (
        P.parse_limits(getattr(sub, "limits_json", None), plan_limits)
        if P.has_limits(getattr(sub, "limits_json", None))
        else plan_limits
    )
    expiry = _expiry_info(sub)
    pending = _pending_change_info(db, school.id)
    return {
        "configured": True,
        "id": sub.id,
        "school_id": school.id,
        "plan_id": sub.plan_id,
        "plan_code": (
            (plan_row.code if sub.plan_id and plan_row is not None else (sub.plan_name or "")).strip().lower()
        ),
        "plan_name": sub.plan_name or "",
        "status": (sub.status or "active").lower(),
        "billing_cycle": B.normalize_cycle(sub.billing_cycle),
        "billing_cycle_label": B.cycle_label(sub.billing_cycle),
        "price": B.to_major(price_minor),
        "price_minor": price_minor,
        "discount_percent": int(sub.discount_percent or 0),
        "seats": int(sub.seats or 1),
        "started_on": sub.started_on or "",
        "renews_on": sub.renews_on or "",
        "trial_ends_on": sub.trial_ends_on or "",
        "auto_renew": bool(sub.auto_renew),
        "notes": sub.notes or "",
        "currency": sub.currency or "INR",
        "days_to_renew": B.days_until(sub.renews_on),
        "expiry_state": expiry.get("state", ""),
        "grace_ends_on": expiry.get("grace_ends_on", ""),
        "days_to_expiry": expiry.get("days_left"),
        "pending_change": pending,
        "monthly_value": B.to_major(B.monthly_value_minor(price_minor, sub.billing_cycle)),
        "limits": limits,
        "overrides": P.parse_limits(sub.limits_json) if P.has_limits(getattr(sub, "limits_json", None)) else {},
    }


def _billing_status_label(sub: Optional[ClientSubscription]) -> str:
    if not sub:
        return "not_set"
    # A subscription row with no plan is still "no plan" — otherwise the client
    # shows as Active while every module/limit resolves to off.
    if not sub.plan_id:
        return "missing"
    status = (sub.status or "active").lower()
    if status in ("cancelled", "paused"):
        return status
    days = B.days_until(sub.renews_on)
    if status == "trial":
        return "trial"
    if days is not None and days < 0:
        return "overdue"
    if days is not None and days <= 14:
        return "due_soon"
    return status


def _client_billing_row(
    db: Session,
    school: School,
    sub: Optional[ClientSubscription],
    services: List[ClientService],
    doc_stats: Dict[int, dict],
) -> dict:
    sub_out = _subscription_out(db, school, sub)
    active_services = [s for s in services if s.is_active]
    services_monthly = sum(
        B.monthly_value_minor(int(s.amount_minor or 0) * int(s.quantity or 1), s.cycle) for s in active_services
    )
    net_plan_minor = int(round(int(sub_out.get("price_minor") or 0) * (100 - int(sub_out.get("discount_percent") or 0)) / 100))
    stats = doc_stats.get(school.id, {})
    return {
        "school_id": school.id,
        "school_name": school.school_name,
        "email": school.email,
        "phone": school.phone or "",
        "city": school.city or "—",
        "category": (getattr(school, "business_category", "") or "school"),
        "account_status": (school.status or "active"),
        "is_active": bool(school.is_active),
        "subscription": sub_out,
        "billing_status": _billing_status_label(sub),
        "usage": P.usage_summary(db, school.id),
        "services_count": len(active_services),
        "services_monthly": B.to_major(services_monthly),
        "monthly_total": B.to_major(
            B.monthly_value_minor(net_plan_minor, sub_out.get("billing_cycle") or "monthly") + services_monthly
        ),
        "outstanding": stats.get("outstanding", 0.0),
        "lifetime_billed": stats.get("billed", 0.0),
        "invoice_count": stats.get("count", 0),
        "last_invoice": stats.get("last_number", ""),
        "last_invoice_date": stats.get("last_date", ""),
    }


def _doc_stats(db: Session, school_ids: Optional[List[int]] = None) -> Dict[int, dict]:
    query = db.query(BillingDocument).filter(
        BillingDocument.doc_type == "invoice",
        BillingDocument.school_id.isnot(None),
    )
    if school_ids:
        query = query.filter(BillingDocument.school_id.in_(school_ids))
    stats: Dict[int, dict] = {}
    for doc in query.all():
        bucket = stats.setdefault(
            doc.school_id,
            {"count": 0, "billed_minor": 0, "outstanding_minor": 0, "last_number": "", "last_date": ""},
        )
        if (doc.status or "").lower() == "void":
            continue
        # A draft is not billed yet: it must not inflate billed/outstanding totals.
        if B.effective_status(doc) == "draft":
            continue
        bucket["count"] += 1
        bucket["billed_minor"] += int(doc.total_minor or 0)
        bucket["outstanding_minor"] += B.document_balance(doc)
        if (doc.issue_date or "") >= bucket["last_date"]:
            bucket["last_date"] = doc.issue_date or ""
            bucket["last_number"] = doc.number or ""
    for bucket in stats.values():
        bucket["billed"] = B.to_major(bucket.pop("billed_minor"))
        bucket["outstanding"] = B.to_major(bucket.pop("outstanding_minor"))
    return stats


def _document_or_404(db: Session, doc_id: int) -> BillingDocument:
    doc = db.query(BillingDocument).filter(BillingDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    return doc


def _public_url(request: Request, doc: BillingDocument) -> str:
    base = str(request.base_url).rstrip("/")
    return f"{base}/api/v1/public/billing/{doc.public_token}"


def _apply_document(
    db: Session,
    doc: BillingDocument,
    body: DocumentIn,
    settings: Dict[str, Any],
    *,
    actor: str,
) -> BillingDocument:
    """Shared create/update path so totals are computed in exactly one place."""
    doc_type = (body.doc_type or doc.doc_type or "invoice").lower()
    if doc_type not in ("invoice", "quotation"):
        raise HTTPException(status_code=400, detail="doc_type must be invoice or quotation.")

    if body.school_id is not None and body.school_id != doc.school_id:
        school = _school_or_404(db, body.school_id)
        doc.school_id = school.id

    school = (
        db.query(School).filter(School.id == doc.school_id).first() if doc.school_id else None
    )

    doc.doc_type = doc_type
    if doc_type == "quotation" and (doc.status or "draft") == "paid":
        doc.status = "draft"

    if body.client_name is not None and body.client_name.strip():
        doc.client_name = body.client_name.strip()[:180]
    elif school and not doc.client_name:
        doc.client_name = (school.school_name or "")[:180]
    if body.client_email is not None and body.client_email.strip():
        doc.client_email = body.client_email.strip()[:180]
    elif school and not doc.client_email:
        doc.client_email = (school.email or "")[:180]
    if body.client_phone is not None:
        doc.client_phone = body.client_phone.strip()[:40]
    elif school and not doc.client_phone:
        doc.client_phone = (school.phone or "")[:40]
    if body.client_address is not None:
        doc.client_address = body.client_address.strip()[:800]
    elif school and not doc.client_address:
        doc.client_address = ", ".join([p for p in (school.city or "", "India") if p])

    today = _today()
    doc.issue_date = B.iso(body.issue_date) or doc.issue_date or today
    default_due = (date.today() + timedelta(days=7)).isoformat()
    doc.due_date = B.iso(body.due_date) or doc.due_date or (default_due if doc_type == "invoice" else (date.today() + timedelta(days=15)).isoformat())
    if doc_type == "quotation" and doc.due_date < doc.issue_date:
        doc.due_date = (B.parse_date(doc.issue_date) + timedelta(days=15)).isoformat()  # type: ignore[operator]

    doc.period_start = B.iso(body.period_start) if body.period_start is not None else (doc.period_start or "")
    doc.period_end = B.iso(body.period_end) if body.period_end is not None else (doc.period_end or "")
    doc.currency = (body.currency or doc.currency or settings.get("currency") or "INR")[:8]
    if doc_type == "quotation":
        issued = B.parse_date(doc.issue_date)
        due = B.parse_date(doc.due_date)
        if issued and due and due < issued:
            doc.due_date = (issued + timedelta(days=15)).isoformat()

    if body.lines is not None:
        raw_lines = [
            {
                "description": line.description,
                "quantity": line.quantity,
                "rate_minor": B.resolve_money(line.rate, line.rate_minor),
                "note": line.note,
            }
            for line in body.lines
        ]
    else:
        try:
            raw_lines = json.loads(doc.line_items_json or "[]")
        except (TypeError, ValueError):
            raw_lines = []
    lines = B.normalize_lines(raw_lines)
    if not lines:
        raise HTTPException(status_code=400, detail="Add at least one line item.")

    discount_minor = (
        B.resolve_money(body.discount, body.discount_minor) if (body.discount_minor is not None or body.discount is not None) else int(doc.discount_minor or 0)
    )
    if body.tax_percent is not None:
        tax_percent = max(0.0, min(float(body.tax_percent), 100.0))
    elif doc.tax_percent is not None:
        tax_percent = float(doc.tax_percent or 0)
    else:
        tax_percent = float(settings.get("default_tax_percent") or 0)

    totals = B.compute_totals(lines, discount_minor, tax_percent)
    doc.line_items_json = json.dumps(lines, ensure_ascii=False)
    doc.subtotal_minor = totals["subtotal_minor"]
    doc.discount_minor = totals["discount_minor"]
    doc.tax_percent = int(round(tax_percent))
    doc.tax_minor = totals["tax_minor"]
    doc.total_minor = totals["total_minor"]
    already_paid = int(doc.amount_paid_minor or 0)
    if already_paid and doc.total_minor < already_paid:
        # Never let an edit swallow money already received.
        raise HTTPException(
            status_code=400,
            detail=(
                f"New total ({B.to_major(doc.total_minor)}) is below the "
                f"{B.to_major(already_paid)} already received. Record a refund or void the document instead."
            ),
        )

    if body.notes is not None:
        doc.notes = body.notes.strip()[:2000]
    elif not doc.notes:
        doc.notes = ""
    if body.terms is not None:
        doc.terms = body.terms.strip()[:2000]
    elif not doc.terms:
        doc.terms = str(settings.get("default_terms") or "")[:2000]

    status = (body.status or doc.status or "draft").lower()
    if doc_type == "quotation" and status in ("paid", "partial", "overdue"):
        status = "sent" if status != "draft" else "draft"
    if status in ("paid",) and B.document_balance(doc) > 0:
        # "paid" without a matching payment record would corrupt the ledger.
        status = "sent" if int(doc.amount_paid_minor or 0) == 0 else "partial"
    if status not in B.DOC_STATUSES:
        status = "draft"
    doc.status = status
    doc.created_by = doc.created_by or actor
    return doc


# ── overview ───────────────────────────────────────────────────────────────
@router.get("/admin/billing/overview")
def billing_overview(
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    schools = db.query(School).filter(School.role != "super_admin").all()
    subs = {sub.school_id: sub for sub in db.query(ClientSubscription).all()}
    services = db.query(ClientService).filter(ClientService.is_active.is_(True)).all()
    services_by_school: Dict[int, List[ClientService]] = {}
    for item in services:
        services_by_school.setdefault(item.school_id, []).append(item)

    month_key = date.today().strftime("%Y-%m")
    collected_minor = (
        db.query(func.coalesce(func.sum(BillingPayment.amount_minor), 0))
        .filter(BillingPayment.paid_on.like(f"{month_key}%"))
        .scalar()
        or 0
    )
    lifetime_minor = db.query(func.coalesce(func.sum(BillingPayment.amount_minor), 0)).scalar() or 0

    invoices = db.query(BillingDocument).filter(BillingDocument.doc_type == "invoice").all()
    outstanding_minor = 0
    overdue_minor = 0
    overdue_count = 0
    open_count = 0
    draft_count = 0
    for doc in invoices:
        status = B.effective_status(doc)
        if status == "draft":
            draft_count += 1
            continue
        if status == "void":
            continue
        balance = B.document_balance(doc)
        if balance > 0:
            open_count += 1
            outstanding_minor += balance
            if status == "overdue":
                overdue_count += 1
                overdue_minor += balance

    mrr_minor = 0
    active_subs = 0
    planless = 0
    plan_breakdown: Dict[str, dict] = {}
    for school in schools:
        sub = subs.get(school.id)
        if not sub or not sub.plan_id:
            if school.is_active:
                planless += 1
            continue
        if (sub.status or "").lower() in ("cancelled", "paused"):
            continue
        if not school.is_active:
            continue
        active_subs += 1
        net_plan_minor = int(round(int(sub.price_minor or 0) * (100 - int(sub.discount_percent or 0)) / 100))
        plan_minor = B.monthly_value_minor(net_plan_minor, sub.billing_cycle)
        extra_minor = sum(
            B.monthly_value_minor(int(s.amount_minor or 0) * int(s.quantity or 1), s.cycle)
            for s in services_by_school.get(school.id, [])
        )
        mrr_minor += plan_minor + extra_minor
        key = sub.plan_name or "Custom"
        bucket = plan_breakdown.setdefault(key, {"plan": key, "count": 0, "mrr_minor": 0})
        bucket["count"] += 1
        bucket["mrr_minor"] += plan_minor + extra_minor

    renewals = []
    for school in schools:
        sub = subs.get(school.id)
        if not sub or (sub.status or "").lower() in ("cancelled", "paused"):
            continue
        days = B.days_until(sub.renews_on)
        if days is None or days > 30:
            continue
        renewals.append(
            {
                "school_id": school.id,
                "school_name": school.school_name,
                "plan_name": sub.plan_name or "Custom",
                "renews_on": sub.renews_on or "",
                "days": days,
                "amount": B.to_major(sub.price_minor),
                "status": sub.status or "active",
            }
        )
    renewals.sort(key=lambda item: item["days"])

    recent_invoices = (
        db.query(BillingDocument)
        .filter(BillingDocument.doc_type == "invoice", BillingDocument.status != "void")
        .order_by(BillingDocument.id.desc())
        .limit(6)
        .all()
    )
    recent_payments = db.query(BillingPayment).order_by(BillingPayment.id.desc()).limit(6).all()
    payment_lookup = {doc.id: doc for doc in db.query(BillingDocument).filter(BillingDocument.doc_type == "invoice").all()}

    return {
        "currency": "INR",
        "clients_total": len(schools),
        "clients_active": active_subs,
        "clients_missing_subscription": planless,
        "mrr": B.to_major(mrr_minor),
        "mrr_minor": mrr_minor,
        "arr": B.to_major(mrr_minor * 12),
        "collected_this_month": B.to_major(collected_minor),
        "collected_lifetime": B.to_major(lifetime_minor),
        "outstanding": B.to_major(outstanding_minor),
        "outstanding_minor": outstanding_minor,
        "overdue": B.to_major(overdue_minor),
        "overdue_count": overdue_count,
        "open_invoices": open_count,
        "draft_invoices": draft_count,
        "invoices_total": len(
            [d for d in invoices if B.effective_status(d) not in ("void", "draft")]
        ),
        "renewals_next_30": len(renewals),
        "renewals": renewals[:6],
        "by_plan": sorted(
            [
                {"plan": item["plan"], "count": item["count"], "mrr": B.to_major(item["mrr_minor"])}
                for item in plan_breakdown.values()
            ],
            key=lambda item: item["mrr"],
            reverse=True,
        ),
        "recent_invoices": [
            {
                **B.document_out(doc, include_lines=False),
                "client_name": doc.client_name or (payment_lookup.get(doc.id).client_name if payment_lookup.get(doc.id) else ""),
            }
            for doc in recent_invoices
        ],
        "recent_payments": [
            {
                "id": pay.id,
                "amount": B.to_major(pay.amount_minor),
                "method": pay.method,
                "reference": pay.reference or "",
                "paid_on": pay.paid_on or "",
                "document_id": pay.document_id,
                "number": (payment_lookup.get(pay.document_id).number if payment_lookup.get(pay.document_id) else ""),
                "client_name": (payment_lookup.get(pay.document_id).client_name if payment_lookup.get(pay.document_id) else ""),
            }
            for pay in recent_payments
        ],
        "mailer_ready": mailer_configured(),
    }


@router.get("/admin/billing/settings")
def get_billing_settings(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    return {"settings": B.billing_settings(db), "defaults": B.DEFAULT_SETTINGS}


@router.put("/admin/billing/settings")
def put_billing_settings(
    body: SettingsIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if "default_tax_percent" in patch:
        patch["default_tax_percent"] = max(0.0, min(float(patch["default_tax_percent"]), 100.0))
    settings = B.save_billing_settings(db, patch, _actor_label(actor))
    _audit(db, "billing.settings.saved", actor, target="billing", request=request, meta={"keys": sorted(patch)})
    return {"settings": settings, "defaults": B.DEFAULT_SETTINGS}


# ── plans ──────────────────────────────────────────────────────────────────
@router.get("/admin/billing/plans")
def list_plans(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    rows = db.query(BillingPlan).order_by(BillingPlan.sort_order.asc(), BillingPlan.id.asc()).all()
    return {
        "plans": [B.plan_out(plan, db) for plan in rows],
        "cycles": B.CYCLES,
        "catalog": P.catalog_out(),
    }


@router.get("/public/plans")
def public_plans(category: str = "", db: Session = Depends(get_db)):
    """Pricing page data — public, active plans only.

    The cards are category-neutral on purpose: no module chips are advertised
    unless the caller explicitly asks for a vertical (`?category=school`), because
    each tenant gets its own category's modules after signup.
    """
    rows = (
        db.query(BillingPlan)
        .filter(BillingPlan.is_active.is_(True), BillingPlan.is_public.is_(True))
        .order_by(BillingPlan.sort_order.asc(), BillingPlan.id.asc())
        .all()
    )
    cat = (category or "").strip().lower()
    return {
        "plans": [B.plan_out(plan, db, cat) for plan in rows],
        "catalog": P.catalog_out(),
    }


@router.get("/billing/me/entitlements")
def my_entitlements(
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    """Tenant-facing plan, limits, usage and the themes this plan unlocks."""
    school = actor["school"]
    category = (school.business_category or "school").strip().lower()
    theme_rows = (
        db.query(WebsiteTheme)
        .filter(WebsiteTheme.is_active.is_(True))
        .order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc())
        .all()
    )
    data = P.entitlements_out(db, school.id, category, theme_rows)
    data["category"] = category
    # Whether the CTA can actually charge a card right now.
    try:
        from app.core import payments

        data["payments"] = payments.config_out()
    except Exception:  # noqa: BLE001
        data["payments"] = {"configured": False, "code": "payments_disabled"}
    return data


class UpgradeRequestIn(BaseModel):
    plan_code: str = ""
    phone: Optional[str] = ""
    note: Optional[str] = ""


@router.post("/billing/me/upgrade-request")
def request_plan_upgrade(
    body: UpgradeRequestIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    """Tenant asks to move up a tier. Stored as a sales lead and emailed to the desk.

    Self-serve tenants cannot assign themselves a paid plan, so this is the polite
    hand-off: the platform team sees the request in Automation → Demo requests and
    hears about it by email immediately.
    """
    from app.models.models import SaasDemoEnquiry

    school = actor["school"]
    code = (body.plan_code or "").strip().lower()
    if not code:
        raise HTTPException(status_code=400, detail="Choose a plan first.")
    plan = (
        db.query(BillingPlan)
        .filter(BillingPlan.code == code, BillingPlan.is_active.is_(True))
        .first()
    )
    if plan is None:
        raise HTTPException(status_code=404, detail="Plan not found.")

    phone = (body.phone or "").strip()[:40] or (school.phone or "")[:40] or "—"
    row = SaasDemoEnquiry(
        name=((school.principal_name or school.school_name) or "")[:140],
        school_name=(school.school_name or "")[:180],
        phone=phone,
        email=(school.email or "")[:160],
        category=(school.business_category or "")[:40],
        plan_code=code[:40],
        source="upgrade_request",
        status="new",
        notes=(body.note or "").strip()[:2000],
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    try:
        from app.core.jobs import notify_async

        notify_async(
            None,
            name=row.name,
            email=row.email,
            phone=row.phone,
            source="upgrade_request",
            source_id=row.id,
            summary=f"Upgrade request · {school.school_name} · plan {plan.name} ({code})",
        )
    except Exception:  # noqa: BLE001 - the lead row is what matters
        pass

    _audit(
        db,
        "billing.upgrade.requested",
        actor,
        target=f"plan:{code}",
        request=request,
        school_id=school.id,
        meta={"lead": row.id},
    )
    return {
        "ok": True,
        "id": row.id,
        "plan": plan.name,
        "message": "Request sent. Our team will call you to activate this plan.",
    }


@router.get("/billing/payment-config")
def payment_config():
    """Public, secret-free payment state for the pricing and upgrade UI."""
    from app.core import payments

    return payments.config_out()


@router.post("/billing/checkout/{plan_code}")
def start_checkout(
    plan_code: str,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_school_actor),
):
    """Create a gateway checkout for this tenant. Disabled by default."""
    from app.core import payments

    school = actor["school"]
    result = payments.create_checkout(db, school.id, plan_code)
    if not result.get("configured"):
        raise HTTPException(
            status_code=402,
            detail={
                "message": "Online payment is not enabled yet. Send an upgrade request and our team will activate the plan.",
                "code": "payments_disabled",
            },
        )
    return result


@router.post("/billing/webhook/{provider_name}")
async def payment_webhook(provider_name: str, request: Request, db: Session = Depends(get_db)):
    """Gateway callback: signature-verified and idempotent.

    Never trusts the body for the tenant or the plan — the reference a checkout
    handed out is the only thing read from the payload.
    """
    from app.core import payments

    body = await request.body()
    signature = request.headers.get("x-razorpay-signature") or request.headers.get("X-Razorpay-Signature") or ""
    if not payments.verify_webhook(provider_name, body, signature):
        raise HTTPException(status_code=401, detail="Invalid payment signature.")

    event = payments.parse_event(body)
    payment = ((event.get("payload") or {}).get("payment") or {}).get("entity") or {}
    notes = payment.get("notes") or {}
    ref = notes.get("reference") or payment.get("receipt") or ""
    parsed = payments.decode_reference(ref)
    if not parsed:
        return {"ok": False, "reason": "no_reference"}

    status = (payment.get("status") or event.get("event") or "").lower()
    if "captured" not in status and "paid" not in status and "succeeded" not in status:
        return {"ok": False, "reason": "not_paid"}

    result = payments.activate_paid_plan(
        db,
        int(parsed["school_id"]),
        parsed["plan_code"],
        provider_ref=payment.get("id") or "",
        amount_minor=int(payment.get("amount") or 0) or None,
        change_id=int(parsed["change_id"]) if parsed.get("change_id") else None,
    )
    return {"ok": bool(result.get("ok")), **result}


@router.get("/admin/billing/catalog")
def plan_catalog(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    """Quota + feature fields and the module catalogue the Plans editor renders."""
    data = P.catalog_out()
    categories = catalog_rows(db)
    data["categories"] = [
        {
            "key": row["key"],
            "label": row["label"],
            "modules": list(row.get("modules") or []),
            "module_labels": dict(row.get("module_labels") or {}),
        }
        for row in categories
    ]
    module_rows = db.query(FeatureModule).order_by(FeatureModule.sort_order, FeatureModule.id).all()
    data["modules"] = [
        {
            "key": row.module_key,
            "label": row.label,
            "group": row.group_label or "",
            "icon": row.icon or "LayoutGrid",
            "path": row.path or "",
            "is_core": bool(row.is_core),
        }
        for row in module_rows
    ]
    data["minimum_modules"] = list(P.MINIMUM_PLAN_MODULES)
    return data


@router.post("/admin/billing/plans/preview")
def preview_plan(
    body: PlanIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    """Card lines + live entitlement resolution for an unsaved draft.

    Read-only: no row, no audit. The editor calls this while typing so its
    preview cannot drift from what `GET /public/plans` will publish.
    """
    code = (body.code or body.name or "").strip().lower().replace(" ", "-")[:40]
    limits, modules_doc = P.sync_plan_entitlements(
        body.limits,
        {"all": body.modules or [], "by_category": body.modules_by_category or {}},
        P.default_limits_for_code(code) if body.limits is None else P.SAFE_DEFAULTS,
    )
    modules_doc = sanitize_plan_modules(db, modules_doc)
    uses_defaults = not modules_doc["all"] and not modules_doc["by_category"]
    resolved_main = (
        P.resolve_plan_module_keys(modules_doc["all"], limits)
        if modules_doc["all"]
        else (
            P.resolve_plan_module_keys([], limits, list(P.BASE_PLAN_MODULES))
            if uses_defaults
            else []
        )
    )
    resolved_by_category: Dict[str, list] = {}
    if not uses_defaults:
        for row in catalog_rows(db):
            cat_key = row["key"]
            cat_keys = (
                modules_doc["by_category"][cat_key]
                if cat_key in modules_doc["by_category"]
                else (modules_doc["all"] or row.get("modules") or [])
            )
            allowed = set(row.get("modules") or [])
            resolved_by_category[cat_key] = [
                key for key in P.resolve_plan_module_keys(cat_keys, limits) if key in allowed
            ]
    resolved_union = list(resolved_main)
    for keys in resolved_by_category.values():
        for module_key in keys:
            if module_key not in resolved_union:
                resolved_union.append(module_key)
    module_labels: Dict[str, str] = {}
    if resolved_union:
        label_rows = (
            db.query(FeatureModule)
            .filter(FeatureModule.module_key.in_(resolved_union))
            .all()
        )
        module_labels = {r.module_key: (r.label or r.module_key) for r in label_rows}
    features = [str(f).strip() for f in (body.features or []) if str(f).strip()]
    not_included = [str(f).strip() for f in (body.not_included or []) if str(f).strip()]
    return {
        "code": code,
        "billing_cycle": B.normalize_cycle(body.billing_cycle),
        "billing_cycle_label": B.cycle_label(body.billing_cycle),
        "limits": limits,
        "features": features,
        "not_included": not_included,
        "modules": modules_doc["all"],
        "modules_by_category": modules_doc["by_category"],
        "resolved_modules": resolved_union,
        "resolved_modules_by_category": resolved_by_category,
        "module_labels": module_labels,
        "uses_category_defaults": uses_defaults,
        **B.plan_card_out(limits, features, not_included),
    }


@router.post("/admin/billing/plans")
def create_plan(
    body: PlanIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    name = (body.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Plan name is required.")
    code = (body.code or name).strip().lower().replace(" ", "-")[:40] or f"plan-{int(datetime.now().timestamp())}"
    if db.query(BillingPlan).filter(BillingPlan.code == code).first():
        raise HTTPException(status_code=409, detail="A plan with this code already exists.")
    limits, modules_doc = P.sync_plan_entitlements(
        body.limits,
        {"all": body.modules or [], "by_category": body.modules_by_category or {}},
        P.default_limits_for_code(code) if body.limits is None else P.SAFE_DEFAULTS,
    )
    modules_doc = sanitize_plan_modules(db, modules_doc)
    features = P.sync_ai_quota_bullet(body.features, limits.get("ai_generations_per_month"))
    plan = BillingPlan(
        code=code,
        name=name[:120],
        description=(body.description or "")[:1000],
        price_minor=B.resolve_money(body.price, body.price_minor),
        currency="INR",
        billing_cycle=B.normalize_cycle(body.billing_cycle),
        features_json=json.dumps(features),
        not_included_json=json.dumps(
            [str(f).strip() for f in (body.not_included or []) if str(f).strip()]
        ),
        limits_json=P.dump_limits(limits),
        modules_json=P.dump_modules(modules_doc),
        custom_price=bool(body.custom_price),
        is_active=bool(body.is_active),
        is_public=bool(body.is_public),
        is_featured=bool(body.is_featured),
        sort_order=int(body.sort_order or 100),
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    _audit(db, "billing.plan.created", actor, target=plan.code, request=request, meta={"plan": plan.name})
    return B.plan_out(plan)


@router.put("/admin/billing/plans/{plan_id}")
def update_plan(
    plan_id: int,
    body: PlanIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    plan = db.query(BillingPlan).filter(BillingPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found.")
    # The free tier is the signup contract: every new tenant is provisioned onto
    # it, so it cannot be renamed away or switched off from the console.
    if (plan.code or "").strip().lower() == P.ENTRY_PLAN_CODE:
        wanted_code = (body.code or "").strip().lower().replace(" ", "-")[:40]
        if wanted_code and wanted_code != P.ENTRY_PLAN_CODE:
            raise HTTPException(
                status_code=400,
                detail="The Free plan is the default entry tier and its code cannot be changed.",
            )
        if not body.is_active:
            raise HTTPException(
                status_code=400,
                detail="The Free plan is the default entry tier and cannot be deactivated.",
            )
    if body.name.strip():
        plan.name = body.name.strip()[:120]
    if body.code and body.code.strip() and body.code.strip().lower() != plan.code:
        code = body.code.strip().lower().replace(" ", "-")[:40]
        clash = db.query(BillingPlan).filter(BillingPlan.code == code, BillingPlan.id != plan.id).first()
        if clash:
            raise HTTPException(status_code=409, detail="A plan with this code already exists.")
        plan.code = code
    if body.description is not None:
        plan.description = body.description[:1000]
    if body.price_minor is not None or body.price is not None:
        plan.price_minor = B.resolve_money(body.price, body.price_minor)
    plan.billing_cycle = B.normalize_cycle(body.billing_cycle)
    if body.features is not None:
        plan.features_json = json.dumps([str(f).strip() for f in body.features if str(f).strip()])
    if body.not_included is not None:
        plan.not_included_json = json.dumps(
            [str(f).strip() for f in body.not_included if str(f).strip()]
        )
    old_limits = P.parse_limits(plan.limits_json, P.default_limits_for_code(plan.code))
    current_modules = P.normalize_modules(getattr(plan, "modules_json", None))
    raw_limits = body.limits if body.limits is not None else old_limits
    raw_modules = {
        "all": body.modules if body.modules is not None else current_modules["all"],
        "by_category": (
            body.modules_by_category
            if body.modules_by_category is not None
            else current_modules["by_category"]
        ),
    }
    plan_limits, modules_doc = P.sync_plan_entitlements(raw_limits, raw_modules, old_limits)
    modules_doc = sanitize_plan_modules(db, modules_doc)
    entitlements_changed = old_limits != plan_limits or current_modules != modules_doc
    plan.limits_json = P.dump_limits(plan_limits)
    plan.modules_json = P.dump_modules(modules_doc)
    try:
        plan_features = [str(f).strip() for f in json.loads(plan.features_json or "[]") if str(f).strip()]
        synced = P.sync_ai_quota_bullet(plan_features, plan_limits.get("ai_generations_per_month"))
        if synced != plan_features:
            plan.features_json = json.dumps(synced, ensure_ascii=False)
    except Exception:
        pass
    if body.custom_price is not None:
        plan.custom_price = bool(body.custom_price)
    if body.is_featured is not None:
        plan.is_featured = bool(body.is_featured)
    if body.proration_policy is not None:
        policy_text = (body.proration_policy or "").strip().lower()
        plan.proration_policy = policy_text if policy_text in ("", "prorate", "none") else ""
    plan.is_active = bool(body.is_active)
    plan.is_public = bool(body.is_public)
    plan.sort_order = int(body.sort_order or plan.sort_order or 100)
    db.commit()
    db.refresh(plan)
    _audit(db, "billing.plan.updated", actor, target=plan.code, request=request, meta={"plan": plan.name})
    if entitlements_changed:
        subscriber_ids = [
            row[0]
            for row in db.query(ClientSubscription.school_id)
            .filter(ClientSubscription.plan_id == plan.id)
            .all()
        ]
        for school_id in subscriber_ids:
            try:
                P.apply_plan_entitlements(db, int(school_id), revoke=True)
            except Exception:  # noqa: BLE001 - plan save must not fail on one tenant
                log.warning("plan entitlement reapply failed for school %s", school_id, exc_info=True)
    return B.plan_out(plan)


@router.post("/admin/billing/plans/{plan_id}/duplicate")
def duplicate_plan(
    plan_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    """Copy a plan as a starting point (e.g. a per-category variant).

    The copy starts hidden and inactive so it can never leak onto the public
    pricing page before someone reviews its price and entitlements.
    """
    source = db.query(BillingPlan).filter(BillingPlan.id == plan_id).first()
    if not source:
        raise HTTPException(status_code=404, detail="Plan not found.")
    base_code = (source.code or "plan")[:32]
    code = f"{base_code}-copy"
    suffix = 2
    while db.query(BillingPlan).filter(BillingPlan.code == code).first():
        code = f"{base_code}-copy-{suffix}"[:40]
        suffix += 1
    clone = BillingPlan(
        code=code,
        name=f"{source.name or base_code} (copy)"[:120],
        description=source.description or "",
        price_minor=int(source.price_minor or 0),
        currency=source.currency or "INR",
        billing_cycle=source.billing_cycle or "monthly",
        features_json=source.features_json or "[]",
        not_included_json=getattr(source, "not_included_json", None) or "[]",
        limits_json=P.dump_limits(
            P.parse_limits(getattr(source, "limits_json", None), P.default_limits_for_code(source.code))
        ),
        modules_json=P.dump_modules(P.normalize_modules(getattr(source, "modules_json", None))),
        custom_price=bool(getattr(source, "custom_price", False)),
        is_featured=False,
        is_active=False,
        is_public=False,
        sort_order=int(source.sort_order or 100) + 1,
    )
    db.add(clone)
    db.commit()
    db.refresh(clone)
    _audit(
        db,
        "billing.plan.duplicated",
        actor,
        target=clone.code,
        request=request,
        meta={"from": source.code},
    )
    return B.plan_out(clone, db)


@router.delete("/admin/billing/plans/{plan_id}")
def delete_plan(
    plan_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    plan = db.query(BillingPlan).filter(BillingPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found.")
    if (plan.code or "").strip().lower() == P.ENTRY_PLAN_CODE:
        raise HTTPException(
            status_code=400,
            detail="The Free plan is the default entry tier and cannot be deleted.",
        )
    in_use = db.query(ClientSubscription).filter(ClientSubscription.plan_id == plan.id).count()
    if in_use:
        raise HTTPException(
            status_code=400,
            detail=f"This plan is assigned to {in_use} client(s). Deactivate it instead of deleting.",
        )
    target = plan.code
    db.delete(plan)
    db.commit()
    _audit(db, "billing.plan.deleted", actor, target=target, request=request)
    return {"message": "Plan deleted."}


# ── clients ────────────────────────────────────────────────────────────────
@router.get("/admin/billing/clients")
def list_billing_clients(
    q: str = "",
    status: str = Query("all", description="all | active | due_soon | overdue | missing | trial"),
    limit: int = 2000,
    page: int = 1,
    page_size: int = 0,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    query = db.query(School).filter(School.role != "super_admin")
    needle = (q or "").strip()
    if needle:
        like = f"%{needle}%"
        query = query.filter(
            or_(
                School.school_name.ilike(like),
                School.email.ilike(like),
                School.phone.ilike(like),
                School.city.ilike(like),
            )
        )
    schools = query.order_by(School.school_name.asc()).limit(max(1, min(limit, 2000))).all()
    school_ids = [s.id for s in schools]
    subs = {sub.school_id: sub for sub in db.query(ClientSubscription).filter(ClientSubscription.school_id.in_(school_ids)).all()} if school_ids else {}
    services_map: Dict[int, List[ClientService]] = {}
    if school_ids:
        for item in db.query(ClientService).filter(ClientService.school_id.in_(school_ids)).all():
            services_map.setdefault(item.school_id, []).append(item)
    stats = _doc_stats(db, school_ids)

    rows = [
        _client_billing_row(db, school, subs.get(school.id), services_map.get(school.id, []), stats)
        for school in schools
    ]

    filter_key = (status or "all").lower()
    if filter_key != "all":
        rows = [
            row
            for row in rows
            if row["billing_status"] == filter_key
            or (filter_key == "missing" and not row["subscription"]["configured"])
        ]

    summary = {
        "total": len(rows),
        "active": len([r for r in rows if r["billing_status"] in ("active", "trial")]),
        "due_soon": len([r for r in rows if r["billing_status"] == "due_soon"]),
        "overdue": len([r for r in rows if r["billing_status"] == "overdue"]),
        "missing": len([r for r in rows if r["billing_status"] == "missing" or not r["subscription"]["configured"]]),
        "mrr": round(
            sum(
                B.to_major(
                    B.monthly_value_minor(
                        int(round(r["subscription"]["price_minor"] * (100 - int(r["subscription"]["discount_percent"] or 0)) / 100)),
                        r["subscription"]["billing_cycle"],
                    )
                )
                + r["services_monthly"]
                for r in rows
                if r["billing_status"] in ("active", "trial")
            ),
            2,
        ),
    }
    page = max(1, int(page or 1))
    size = max(0, min(int(page_size or 0), 500))
    window = rows
    if size:
        start = (page - 1) * size
        window = rows[start : start + size]
    return {
        "clients": window,
        "summary": summary,
        "page": page if size else 1,
        "page_size": size or len(rows),
        "total_rows": len(rows),
    }


@router.get("/admin/billing/clients/{school_id}")
def billing_client_detail(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    school = _school_or_404(db, school_id)
    sub = _subscription(db, school_id)
    services = _services(db, school_id)
    docs = (
        db.query(BillingDocument)
        .filter(BillingDocument.school_id == school_id)
        .order_by(BillingDocument.id.desc())
        .limit(60)
        .all()
    )
    payments = (
        db.query(BillingPayment)
        .filter(BillingPayment.school_id == school_id)
        .order_by(BillingPayment.id.desc())
        .limit(40)
        .all()
    )
    doc_map = {doc.id: doc for doc in docs}
    stats = _doc_stats(db, [school_id]).get(school_id, {})
    all_invoices = (
        db.query(BillingDocument)
        .filter(
            BillingDocument.school_id == school_id,
            BillingDocument.doc_type == "invoice",
            BillingDocument.status.notin_(["void", "draft", "paid"]),
        )
        .all()
    )
    outstanding = sum(B.document_balance(doc) for doc in all_invoices)
    return {
        "client": {
            "school_id": school.id,
            "school_name": school.school_name,
            "email": school.email,
            "phone": school.phone or "",
            "city": school.city or "",
            "category": (getattr(school, "business_category", "") or "school"),
            "account_status": school.status or "active",
            "created_at": school.created_at.isoformat() if school.created_at else "",
        },
        "subscription": _subscription_out(db, school, sub),
        "entitlements": P.entitlements_out(
            db,
            school.id,
            (school.business_category or "school"),
            db.query(WebsiteTheme)
            .filter(WebsiteTheme.is_active.is_(True))
            .order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc())
            .all(),
        ),
        "services": [_service_out(item) for item in services],
        "documents": [B.document_out(doc) for doc in docs],
        "payments": [
            {
                "id": pay.id,
                "amount": B.to_major(pay.amount_minor),
                "method": pay.method,
                "reference": pay.reference or "",
                "paid_on": pay.paid_on or "",
                "note": pay.note or "",
                "document_id": pay.document_id,
                "number": (doc_map.get(pay.document_id).number if doc_map.get(pay.document_id) else ""),
                "created_at": pay.created_at.isoformat() if pay.created_at else "",
            }
            for pay in payments
        ],
        "totals": {
            "outstanding": B.to_major(outstanding),
            "lifetime_billed": stats.get("billed", 0.0),
            "invoice_count": stats.get("count", 0),
        },
    }


@router.put("/admin/billing/clients/{school_id}/subscription")
def save_subscription(
    school_id: int,
    body: SubscriptionIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    school = _school_or_404(db, school_id)
    sub = _subscription(db, school_id)
    if not sub:
        sub = ClientSubscription(school_id=school.id, plan_name="")
        db.add(sub)

    # A plan *switch* goes through the prorated engine: one quote, one order, one
    # entitlement pass. The plain assignment below stays for manual overrides
    # (price, seats, dates) that the engine deliberately does not touch.
    if (body.mode or "assignment").strip().lower() == "change" and body.plan_id is not None:
        from app.core import plan_changes as PC

        created = PC.create_change(
            db,
            school.id,
            body.plan_id,
            to_cycle=body.billing_cycle or None,
            source="admin",
            note=body.notes or "",
            created_by="",
            status="quoted",
        )
        if not created.get("id"):
            raise HTTPException(status_code=404, detail="Plan not found.")
        change = PC.open_change(db, school.id, created["id"])
        if created.get("effective_on") and created["effective_on"] > _today():
            PC.schedule(db, change)
            created["status"] = "scheduled"
        else:
            result = PC.apply_change(db, change, source="admin")
            created["status"] = "applied"
            created["enabled_modules"] = result.get("enabled_modules", [])
            created["disabled_modules"] = result.get("disabled_modules", [])
        # Truthful response: the client's sidebar reads this same payload.
        out = _subscription_out(db, school, _subscription(db, school.id))
        out["plan_change"] = created
        return out

    # Snapshot what the client had before this save. An order is only written when
    # the plan itself changes — a price tweak or an unassign is not a purchase.
    previous_plan_id = sub.plan_id
    previous_plan_name = (sub.plan_name or "").strip()
    granted_plan = None
    unassigning = body.plan_id is None and "plan_id" in getattr(body, "model_fields_set", set())

    if body.plan_id is not None:
        plan = db.query(BillingPlan).filter(BillingPlan.id == body.plan_id).first()
        if not plan:
            raise HTTPException(status_code=404, detail="Plan not found.")
        sub.plan_id = plan.id
        sub.plan_name = plan.name
        if body.price is None and body.price_minor is None and not sub.price_minor:
            sub.price_minor = int(plan.price_minor or 0)
        if body.billing_cycle is None and not sub.billing_cycle:
            sub.billing_cycle = plan.billing_cycle
        sub.currency = plan.currency or "INR"
        granted_plan = plan
    elif unassigning:
        # Explicit null = leave the paid tier and land on Free, the same floor
        # an expired subscription returns to. A tenant with no plan at all is
        # not a supported billing state.
        free_plan = P._ensure_entry_plan_row(db)
        if free_plan is None:
            raise HTTPException(status_code=500, detail="Free plan is not configured.")
        sub.plan_id = free_plan.id
        sub.plan_name = free_plan.name
        sub.price_minor = 0
        sub.currency = free_plan.currency or "INR"
        sub.status = "active"
        granted_plan = free_plan

    if body.status is not None:
        status = (body.status or "active").lower()
        if status not in ("active", "trial", "past_due", "cancelled", "paused", "none"):
            raise HTTPException(status_code=400, detail="Unknown subscription status.")
        sub.status = "active" if status == "none" else status
    if body.billing_cycle is not None:
        sub.billing_cycle = B.normalize_cycle(body.billing_cycle)
    if body.price is not None or body.price_minor is not None:
        sub.price_minor = B.resolve_money(body.price, body.price_minor)
    if body.discount_percent is not None:
        sub.discount_percent = max(0, min(int(body.discount_percent), 100))
    if body.seats is not None:
        sub.seats = max(1, min(int(body.seats), 9999))
    if body.started_on is not None:
        sub.started_on = B.iso(body.started_on)
    if body.renews_on is not None:
        sub.renews_on = B.iso(body.renews_on)
    if body.trial_ends_on is not None:
        sub.trial_ends_on = B.iso(body.trial_ends_on)
    if body.auto_renew is not None:
        sub.auto_renew = bool(body.auto_renew)
    if body.notes is not None:
        sub.notes = body.notes.strip()[:2000]
    if body.limits is not None:
        # Negotiated overrides on this client's plan ("0 / false = keep the plan
        # value"). Only the keys that really differ are stored, so a later
        # catalogue change in Billing -> Plans still reaches this client — a full
        # snapshot used to freeze the tier forever (a Starter client kept
        # `theme_editor: false` long after the plan turned it on).
        plan_row = (
            db.query(BillingPlan).filter(BillingPlan.id == sub.plan_id).first()
            if sub.plan_id
            else None
        )
        base = P.parse_limits(
            getattr(plan_row, "limits_json", None),
            P.default_limits_for_code(
                ((plan_row.code if plan_row else sub.plan_name) or "").lower()
            ),
        )
        merged = P.normalize_limits(body.limits, base)
        delta = {key: value for key, value in merged.items() if value != base.get(key)}
        sub.limits_json = json.dumps(delta) if delta else "{}"

    if not sub.started_on:
        sub.started_on = _today()
    if not sub.renews_on and (sub.status or "active") != "cancelled":
        sub.renews_on = B.next_renewal(sub.started_on, sub.billing_cycle)
    if (sub.status or "").lower() == "cancelled":
        sub.cancelled_at = sub.cancelled_at or _today()

    if unassigning:
        # The desk form may still carry the paid price and limits. Free is the
        # floor, so those values must not follow the client down.
        free_plan = granted_plan or P._ensure_entry_plan_row(db)
        if free_plan is None:
            raise HTTPException(status_code=500, detail="Free plan is not configured.")
        sub.plan_id = free_plan.id
        sub.plan_name = free_plan.name
        sub.price_minor = 0
        sub.currency = free_plan.currency or "INR"
        sub.status = "active"
        sub.discount_percent = 0
        sub.limits_json = "{}"
        sub.billing_cycle = free_plan.billing_cycle or "monthly"
        granted_plan = free_plan

    db.commit()
    db.refresh(sub)
    # Append to the client's order history when the plan actually changed.
    plan_changed = bool(granted_plan) and (
        previous_plan_id != sub.plan_id or previous_plan_name != (sub.plan_name or "").strip()
    )
    if plan_changed:
        try:
            from app.core.orders import record_plan_order

            record_plan_order(
                db,
                school.id,
                plan=granted_plan,
                status=sub.status or "active",
                source="admin",
                started_on=sub.started_on or "",
                renews_on=sub.renews_on or "",
                price_minor=int(sub.price_minor or 0),
                cycle=sub.billing_cycle,
            )
        except Exception:  # noqa: BLE001 - the assignment itself already committed
            db.rollback()
    # Assigning a plan is what turns its modules on in the client sidebar — and a
    # downgrade turns the ones the new tier does not include back off.
    applied = P.apply_plan_entitlements(db, school.id, revoke=True)
    _audit(
        db,
        "billing.subscription.saved",
        actor,
        school_id=school.id,
        target=school.school_name,
        request=request,
        meta={
            "plan": sub.plan_name,
            "status": sub.status,
            "renews_on": sub.renews_on,
            "modules": applied.get("enabled_modules", []),
            "disabled_modules": applied.get("disabled_modules", []),
        },
    )
    out = _subscription_out(db, school, sub)
    out["enabled_modules"] = applied.get("enabled_modules", [])
    out["disabled_modules"] = applied.get("disabled_modules", [])
    return out


@router.delete("/admin/billing/clients/{school_id}/subscription")
def delete_subscription(
    school_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    school = _school_or_404(db, school_id)
    sub = _subscription(db, school_id)
    if not sub:
        raise HTTPException(status_code=404, detail="No subscription to remove.")
    # Removing the row used to leave the tenant with no plan and an empty
    # sidebar. The supported floor is Free, same as expiry and unassign.
    from app.core import subscriptions as S

    S.downgrade_to_free(db, sub, reason="unassigned", notify=False)
    P.apply_plan_entitlements(db, school.id, revoke=True)
    _audit(db, "billing.subscription.removed", actor, school_id=school.id, target=school.school_name, request=request)
    return {"message": "Client returned to the Free plan."}


@router.post("/admin/billing/clients/{school_id}/services")
def add_service(
    school_id: int,
    body: ServiceIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    school = _school_or_404(db, school_id)
    name = (body.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Service name is required.")
    item = ClientService(
        school_id=school.id,
        name=name[:140],
        description=(body.description or "")[:1000],
        amount_minor=B.resolve_money(body.amount, body.amount_minor),
        currency="INR",
        cycle=B.normalize_cycle(body.cycle, "one_time"),
        quantity=max(1, min(int(body.quantity or 1), 9999)),
        is_active=bool(body.is_active),
        started_on=B.iso(body.started_on) or _today(),
        renews_on=B.iso(body.renews_on),
        sort_order=int(body.sort_order or 100),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    _audit(db, "billing.service.added", actor, school_id=school.id, target=name, request=request, meta={"amount": B.to_major(item.amount_minor)})
    return _service_out(item)


@router.put("/admin/billing/clients/{school_id}/services/{service_id}")
def update_service(
    school_id: int,
    service_id: int,
    body: ServiceIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    _school_or_404(db, school_id)
    item = db.query(ClientService).filter(ClientService.id == service_id, ClientService.school_id == school_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Service not found.")
    if body.name.strip():
        item.name = body.name.strip()[:140]
    if body.description is not None:
        item.description = body.description[:1000]
    if body.amount is not None or body.amount_minor is not None:
        item.amount_minor = B.resolve_money(body.amount, body.amount_minor)
    item.cycle = B.normalize_cycle(body.cycle, "one_time")
    if body.quantity is not None:
        item.quantity = max(1, min(int(body.quantity), 9999))
    item.is_active = bool(body.is_active)
    if body.started_on is not None:
        item.started_on = B.iso(body.started_on)
    if body.renews_on is not None:
        item.renews_on = B.iso(body.renews_on)
    if body.sort_order is not None:
        item.sort_order = int(body.sort_order)
    db.commit()
    db.refresh(item)
    _audit(db, "billing.service.updated", actor, school_id=school_id, target=item.name, request=request)
    return _service_out(item)


@router.delete("/admin/billing/clients/{school_id}/services/{service_id}")
def delete_service(
    school_id: int,
    service_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    _school_or_404(db, school_id)
    item = db.query(ClientService).filter(ClientService.id == service_id, ClientService.school_id == school_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Service not found.")
    name = item.name
    db.delete(item)
    db.commit()
    _audit(db, "billing.service.removed", actor, school_id=school_id, target=name, request=request)
    return {"message": "Service removed."}


# ── documents ──────────────────────────────────────────────────────────────
@router.get("/admin/billing/documents")
def list_documents(
    doc_type: str = "",
    status: str = "",
    school_id: Optional[int] = None,
    q: str = "",
    month: str = "",
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    query = db.query(BillingDocument)
    kind = (doc_type or "").strip().lower()
    if kind in ("invoice", "quotation"):
        query = query.filter(BillingDocument.doc_type == kind)
    if status and status != "all":
        if status == "overdue":
            query = query.filter(
                BillingDocument.doc_type == "invoice",
                BillingDocument.status.in_(["sent", "partial"]),
                BillingDocument.due_date < _today(),
                BillingDocument.amount_paid_minor < BillingDocument.total_minor,
            )
        elif status == "expired":
            # A quotation past its validity date — computed, never stored.
            query = query.filter(
                BillingDocument.doc_type == "quotation",
                BillingDocument.status.in_(["sent", "draft"]),
                BillingDocument.due_date < _today(),
            )
        elif status == "sent":
            # "Sent" means still actionable; past-due ones are overdue/expired.
            query = query.filter(
                BillingDocument.status == "sent",
                or_(
                    BillingDocument.due_date.is_(None),
                    BillingDocument.due_date == "",
                    BillingDocument.due_date >= _today(),
                ),
            )
        else:
            query = query.filter(BillingDocument.status == status)
    if school_id:
        query = query.filter(BillingDocument.school_id == school_id)
    if month:
        query = query.filter(BillingDocument.issue_date.like(f"{month}%"))
    needle = (q or "").strip()
    if needle:
        like = f"%{needle}%"
        query = query.filter(
            or_(
                BillingDocument.number.ilike(like),
                BillingDocument.client_name.ilike(like),
                BillingDocument.client_email.ilike(like),
            )
        )
    total = query.count()
    docs = (
        query.order_by(BillingDocument.id.desc())
        .offset(max(0, offset))
        .limit(max(1, min(limit, 300)))
        .all()
    )
    buckets = {}
    for label in ("draft", "sent", "partial", "paid", "overdue", "void", "accepted", "declined", "expired"):
        buckets[label] = 0
    for doc in db.query(BillingDocument).filter(BillingDocument.doc_type == (kind or "invoice")).all():
        buckets[B.effective_status(doc)] = buckets.get(B.effective_status(doc), 0) + 1

    return {
        "documents": [B.document_out(doc) for doc in docs],
        "total": total,
        "limit": len(docs),
        "offset": max(0, offset),
        "statuses": buckets,
    }


@router.get("/admin/billing/documents/{doc_id}")
def get_document(
    doc_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    doc = _document_or_404(db, doc_id)
    payments = (
        db.query(BillingPayment)
        .filter(BillingPayment.document_id == doc.id)
        .order_by(BillingPayment.id.desc())
        .all()
    )
    return {
        "document": B.document_out(doc),
        "payments": [
            {
                "id": pay.id,
                "amount": B.to_major(pay.amount_minor),
                "method": pay.method,
                "reference": pay.reference or "",
                "paid_on": pay.paid_on or "",
                "note": pay.note or "",
                "recorded_by": pay.recorded_by or "",
            }
            for pay in payments
        ],
        "settings": B.billing_settings(db),
    }


@router.post("/admin/billing/documents")
def create_document(
    body: DocumentIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    settings = B.billing_settings(db)
    doc = BillingDocument(
        doc_type=(body.doc_type or "invoice").lower(),
        number="",
        public_token=B.new_public_token(),
        status="draft",
        created_by=_actor_label(actor),
    )
    doc = _apply_document(db, doc, body, settings, actor=_actor_label(actor))
    doc.number = B.next_document_number(db, doc.doc_type, settings)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    _audit(
        db,
        f"billing.{doc.doc_type}.created",
        actor,
        school_id=doc.school_id,
        target=doc.number,
        request=request,
        meta={"total": B.to_major(doc.total_minor), "client": doc.client_name},
    )
    return B.document_out(doc)


@router.put("/admin/billing/documents/{doc_id}")
def update_document(
    doc_id: int,
    body: DocumentIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    doc = _document_or_404(db, doc_id)
    if (doc.status or "").lower() == "paid" and body.lines is not None:
        raise HTTPException(status_code=400, detail="A paid invoice is locked. Void it and raise a new one if needed.")
    settings = B.billing_settings(db)
    _apply_document(db, doc, body, settings, actor=_actor_label(actor))
    db.commit()
    db.refresh(doc)
    _audit(db, f"billing.{doc.doc_type}.updated", actor, school_id=doc.school_id, target=doc.number, request=request)
    return B.document_out(doc)


@router.delete("/admin/billing/documents/{doc_id}")
def delete_document(
    doc_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    doc = _document_or_404(db, doc_id)
    if (doc.status or "").lower() == "paid":
        raise HTTPException(status_code=400, detail="A paid invoice cannot be deleted.")
    if (doc.status or "").lower() not in ("draft", "void"):
        raise HTTPException(status_code=400, detail="Only drafts or void documents can be deleted.")
    # Payments are money received: deleting them would silently rewrite revenue.
    paid_count = db.query(BillingPayment).filter(BillingPayment.document_id == doc.id).count()
    if paid_count:
        raise HTTPException(
            status_code=400,
            detail=f"This document has {paid_count} payment(s) recorded. Keep it as void instead of deleting.",
        )
    number = doc.number
    db.delete(doc)
    db.commit()
    _audit(db, "billing.document.deleted", actor, target=number, request=request)
    return {"message": "Document deleted."}


@router.post("/admin/billing/documents/{doc_id}/void")
def void_document(
    doc_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    doc = _document_or_404(db, doc_id)
    if (doc.status or "").lower() == "paid":
        raise HTTPException(status_code=400, detail="A paid invoice cannot be voided. Record a refund instead.")
    doc.status = "void"
    db.commit()
    _audit(db, "billing.document.voided", actor, school_id=doc.school_id, target=doc.number, request=request)
    return B.document_out(doc)


@router.post("/admin/billing/documents/{doc_id}/payments")
def record_payment(
    doc_id: int,
    body: PaymentIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    doc = _document_or_404(db, doc_id)
    if doc.doc_type != "invoice":
        raise HTTPException(status_code=400, detail="Quotations cannot receive payments. Convert it to an invoice first.")
    if (doc.status or "").lower() == "void":
        raise HTTPException(status_code=400, detail="This invoice is void.")
    amount_minor = B.resolve_money(body.amount, body.amount_minor)
    if amount_minor <= 0:
        raise HTTPException(status_code=400, detail="Enter a payment amount greater than zero.")
    balance = B.document_balance(doc)
    if balance <= 0:
        raise HTTPException(status_code=400, detail="This invoice is already fully paid.")
    if amount_minor > balance:
        amount_minor = balance

    method = (body.method or "upi").lower()
    if method not in ("upi", "bank", "cash", "card", "cheque", "other"):
        raise HTTPException(status_code=400, detail="Unknown payment method.")

    payment = BillingPayment(
        document_id=doc.id,
        school_id=doc.school_id,
        amount_minor=amount_minor,
        currency=doc.currency or "INR",
        method=method,
        reference=(body.reference or "").strip()[:120],
        paid_on=B.iso(body.paid_on) or _today(),
        note=(body.note or "").strip()[:1000],
        recorded_by=_actor_label(actor),
    )
    db.add(payment)
    doc.amount_paid_minor = int(doc.amount_paid_minor or 0) + amount_minor
    if B.document_balance(doc) <= 0:
        doc.status = "paid"
        doc.paid_at = datetime.now(timezone.utc)
    else:
        doc.status = "partial"
    db.commit()
    db.refresh(doc)
    db.refresh(payment)
    _audit(
        db,
        "billing.payment.recorded",
        actor,
        school_id=doc.school_id,
        target=doc.number,
        request=request,
        meta={"amount": B.to_major(amount_minor), "method": method, "reference": payment.reference},
    )
    return {
        "document": B.document_out(doc),
        "payment": {
            "id": payment.id,
            "amount": B.to_major(payment.amount_minor),
            "method": payment.method,
            "reference": payment.reference,
            "paid_on": payment.paid_on,
        },
    }


@router.post("/admin/billing/documents/{doc_id}/convert")
def convert_document(
    doc_id: int,
    body: ConvertIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    quote = _document_or_404(db, doc_id)
    if quote.doc_type != "quotation":
        raise HTTPException(status_code=400, detail="Only quotations can be converted.")
    if quote.converted_document_id:
        raise HTTPException(status_code=400, detail="This quotation was already converted.")
    settings = B.billing_settings(db)
    issue_date = B.iso(body.issue_date) or _today()
    invoice = BillingDocument(
        doc_type="invoice",
        number=B.next_document_number(db, "invoice", settings),
        school_id=quote.school_id,
        client_name=quote.client_name,
        client_email=quote.client_email,
        client_phone=quote.client_phone,
        client_address=quote.client_address,
        status="draft",
        issue_date=issue_date,
        due_date=B.iso(body.due_date) or (B.parse_date(issue_date) + timedelta(days=7)).isoformat(),
        period_start=B.iso(body.period_start) or quote.period_start,
        period_end=B.iso(body.period_end) or quote.period_end,
        currency=quote.currency,
        line_items_json=quote.line_items_json,
        subtotal_minor=quote.subtotal_minor,
        discount_minor=quote.discount_minor,
        tax_percent=quote.tax_percent,
        tax_minor=quote.tax_minor,
        total_minor=quote.total_minor,
        amount_paid_minor=0,
        notes=quote.notes,
        terms=quote.terms,
        public_token=B.new_public_token(),
        converted_from_id=quote.id,
        created_by=_actor_label(actor),
    )
    db.add(invoice)
    db.flush()
    quote.converted_document_id = invoice.id
    quote.status = "accepted"
    db.commit()
    db.refresh(invoice)
    _audit(
        db,
        "billing.quotation.converted",
        actor,
        school_id=invoice.school_id,
        target=quote.number,
        request=request,
        meta={"invoice": invoice.number},
    )
    return B.document_out(invoice)


@router.post("/admin/billing/documents/{doc_id}/duplicate")
def duplicate_document(
    doc_id: int,
    body: ConvertIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    """Renewal helper: copy an invoice into the next period."""
    source = _document_or_404(db, doc_id)
    if source.doc_type != "invoice":
        raise HTTPException(status_code=400, detail="Only invoices can be renewed.")
    settings = B.billing_settings(db)
    issue_date = B.iso(body.issue_date) or _today()
    clone = BillingDocument(
        doc_type="invoice",
        number=B.next_document_number(db, "invoice", settings),
        school_id=source.school_id,
        client_name=source.client_name,
        client_email=source.client_email,
        client_phone=source.client_phone,
        client_address=source.client_address,
        status="draft",
        issue_date=issue_date,
        due_date=B.iso(body.due_date) or (B.parse_date(issue_date) + timedelta(days=7)).isoformat(),
        period_start=B.iso(body.period_start),
        period_end=B.iso(body.period_end),
        currency=source.currency,
        line_items_json=source.line_items_json,
        subtotal_minor=source.subtotal_minor,
        discount_minor=source.discount_minor,
        tax_percent=source.tax_percent,
        tax_minor=source.tax_minor,
        total_minor=source.total_minor,
        amount_paid_minor=0,
        notes=source.notes,
        terms=source.terms,
        public_token=B.new_public_token(),
        created_by=_actor_label(actor),
    )
    db.add(clone)
    db.commit()
    db.refresh(clone)
    _audit(db, "billing.invoice.duplicated", actor, school_id=clone.school_id, target=clone.number, request=request, meta={"from": source.number})
    return B.document_out(clone)


@router.post("/admin/billing/documents/{doc_id}/send")
def send_document(
    doc_id: int,
    body: SendIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    doc = _document_or_404(db, doc_id)
    settings = B.billing_settings(db)
    to = (body.to or doc.client_email or "").strip()
    if not to or "@" not in to:
        raise HTTPException(status_code=400, detail="Add a recipient email before sending.")
    if not mailer_configured():
        raise HTTPException(
            status_code=400,
            detail="Email gateway is not configured. Set it in Automation → Email first.",
        )

    payload = B.document_out(doc)
    public_url = _public_url(request, doc)
    is_quote = doc.doc_type == "quotation"
    title = "Quotation" if is_quote else "Invoice"
    subject = (body.subject or "").strip() or (
        f"{title} {doc.number} · {settings.get('company_name') or 'SELECTION AIM'}"
    )
    default_message = (
        f"Hi {doc.client_name or 'there'},\n\n"
        + (
            f"Please find our quotation {doc.number} for the services discussed. "
            "It is valid until the date shown below.\n\n"
            if is_quote
            else f"Please find invoice {doc.number} for the current billing period.\n\n"
        )
        + f"Amount: {B.fmt_money(doc.total_minor, doc.currency)}\n"
        + (f"Due date: {doc.due_date}\n" if doc.due_date and not is_quote else "")
        + "\nReply to this email with any questions — happy to help."
    )
    message = (body.message or "").strip() or default_message

    html = B.render_document_html(
        payload,
        settings,
        public_url=public_url,
        for_email=True,
        message=message,
    )
    text = (
        f"{message}\n\n"
        f"{title} {doc.number}\n"
        f"Client: {doc.client_name}\n"
        f"Total: {B.fmt_money(doc.total_minor, doc.currency)}\n"
        f"View: {public_url}\n"
    )
    ok, detail = send_email(
        to,
        subject,
        text,
        html=html,
        from_name=settings.get("company_name") or "SELECTION AIM",
        reply_to=settings.get("email") or "",
    )
    if ok and body.mark_sent and (doc.status or "").lower() == "draft":
        doc.status = "sent"
        doc.sent_at = datetime.now(timezone.utc)
        db.commit()
    elif ok:
        doc.sent_at = datetime.now(timezone.utc)
        db.commit()

    _audit(
        db,
        "billing.document.emailed",
        actor,
        school_id=doc.school_id,
        target=doc.number,
        request=request,
        meta={"to": to, "ok": ok, "detail": (detail or "")[:200], "subject": subject[:160]},
    )
    if not ok:
        raise HTTPException(status_code=502, detail=f"Email could not be sent: {detail}"[:400])
    return {"ok": True, "to": to, "subject": subject, "public_url": public_url, "document": B.document_out(doc)}


# ── generate from subscription (POS quick action) ──────────────────────────
@router.post("/admin/billing/clients/{school_id}/generate-invoice")
def generate_invoice(
    school_id: int,
    body: GenerateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    school = _school_or_404(db, school_id)
    sub = _subscription(db, school_id)
    if not sub or not (sub.plan_name or sub.price_minor):
        raise HTTPException(status_code=400, detail="Set up this client's subscription before generating an invoice.")
    settings = B.billing_settings(db)

    cycle = sub.billing_cycle or "monthly"
    months = B.cycle_months(cycle) or 1
    today = B.parse_date(_today()) or date.today()

    if body.period_start:
        period_start_date = B.parse_date(body.period_start) or today
    else:
        last_invoice = (
            db.query(BillingDocument)
            .filter(
                BillingDocument.school_id == school.id,
                BillingDocument.doc_type == "invoice",
                BillingDocument.status != "void",
            )
            .order_by(BillingDocument.id.desc())
            .first()
        )
        last_end = B.parse_date(last_invoice.period_end) if last_invoice else None
        if last_end:
            period_start_date = last_end + timedelta(days=1)
        else:
            period_start_date = B.parse_date(sub.started_on, today) or today

    period_start = period_start_date.isoformat()
    period_end = B.iso(body.period_end) or (B.add_months(period_start_date, months) - timedelta(days=1)).isoformat()

    lines: List[Dict[str, Any]] = [
        {
            "description": f"{sub.plan_name or 'Subscription'} — {B.cycle_label(cycle)} plan",
            "quantity": 1,
            "rate_minor": int(sub.price_minor or 0),
            "note": f"Service period {period_start} to {period_end}",
        }
    ]
    if body.include_services:
        for item in _services(db, school_id):
            if not item.is_active:
                continue
            lines.append(
                {
                    "description": item.name,
                    "quantity": int(item.quantity or 1),
                    "rate_minor": int(item.amount_minor or 0),
                    "note": item.description or "",
                }
            )
    if all(int(line["rate_minor"]) == 0 for line in lines):
        raise HTTPException(status_code=400, detail="Subscription and services total ₹0 — set a price first.")

    discount_percent = body.discount_percent if body.discount_percent is not None else int(sub.discount_percent or 0)
    subtotal_minor = sum(int(line["rate_minor"]) * int(line["quantity"]) for line in lines)
    discount_minor = int(round(subtotal_minor * max(0, min(int(discount_percent), 100)) / 100.0))
    tax_percent = body.tax_percent if body.tax_percent is not None else float(settings.get("default_tax_percent") or 0)
    due_days = body.due_days if body.due_days is not None else 7
    issue_date = _today()
    doc_type = (body.doc_type or "invoice").lower()
    if doc_type not in ("invoice", "quotation"):
        doc_type = "invoice"

    body_in = DocumentIn(
        doc_type=doc_type,
        school_id=school.id,
        client_name=school.school_name,
        client_email=school.email,
        client_phone=school.phone or "",
        client_address=", ".join([p for p in (school.city or "", "India") if p]),
        status="draft",
        issue_date=issue_date,
        due_date=(date.today() + timedelta(days=max(1, due_days))).isoformat(),
        period_start=period_start,
        period_end=period_end,
        lines=[LineIn(**line) for line in lines],
        discount_minor=discount_minor,
        tax_percent=tax_percent,
        notes=body.notes or "",
    )

    doc = BillingDocument(
        doc_type=doc_type,
        number="",
        public_token=B.new_public_token(),
        status="draft",
        created_by=_actor_label(actor),
    )
    _apply_document(db, doc, body_in, settings, actor=_actor_label(actor))
    doc.number = B.next_document_number(db, doc_type, settings)
    db.add(doc)

    # Move the renewal anchor forward so the next generate lands on the next cycle.
    if doc_type == "invoice":
        end_date = B.parse_date(period_end)
        if end_date:
            sub.renews_on = (end_date + timedelta(days=1)).isoformat()
    db.commit()
    db.refresh(doc)
    _audit(
        db,
        f"billing.{doc_type}.generated",
        actor,
        school_id=school.id,
        target=doc.number,
        request=request,
        meta={"total": B.to_major(doc.total_minor), "period": [period_start, period_end]},
    )
    return {"document": B.document_out(doc), "subscription": _subscription_out(db, school, sub)}


@router.post("/admin/billing/renewal-reminders")
def renewal_reminders(
    body: ReminderIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    """Bulk reminder run: invoice + email everyone renewing inside `days`."""
    horizon = date.today() + timedelta(days=max(1, min(int(body.days or 14), 120)))
    query = db.query(ClientSubscription).filter(ClientSubscription.renews_on.isnot(None))
    if body.school_ids:
        query = query.filter(ClientSubscription.school_id.in_(body.school_ids))
    subs = query.all()

    sent: List[dict] = []
    skipped: List[dict] = []
    for sub in subs:
        if (sub.status or "").lower() in ("cancelled", "paused"):
            continue
        renew = B.parse_date(sub.renews_on)
        if not renew or renew > horizon:
            continue
        school = db.query(School).filter(School.id == sub.school_id).first()
        if not school:
            continue
        doc_out = None
        if body.create_invoice:
            try:
                gen = generate_invoice(
                    sub.school_id,
                    GenerateIn(
                        doc_type="invoice",
                        tax_percent=body.tax_percent,
                        due_days=7,
                        include_services=True,
                    ),
                    request,
                    db,
                    actor,
                )
                doc_out = gen["document"]
            except HTTPException as exc:
                skipped.append({"school": school.school_name, "reason": str(exc.detail)})
                continue
        if body.send_email and doc_out:
            try:
                result = send_document(
                    doc_out["id"],
                    SendIn(
                        to=school.email or "",
                        subject=f"Renewal reminder · {school.school_name}",
                        message=(
                            f"Hi {school.school_name} team,\n\n"
                            f"Your {sub.plan_name or 'subscription'} renews on {sub.renews_on}. "
                            "Invoice attached below for the next period — thank you for continuing with us.\n"
                        ),
                    ),
                    request,
                    db,
                    actor,
                )
                sent.append({"school": school.school_name, "to": result["to"], "invoice": doc_out["number"]})
            except HTTPException as exc:
                skipped.append({"school": school.school_name, "reason": str(exc.detail)})
        else:
            sent.append({"school": school.school_name, "invoice": doc_out["number"] if doc_out else "", "to": ""})

    _audit(
        db,
        "billing.renewals.reminded",
        actor,
        target=str(body.days),
        request=request,
        meta={"sent": len(sent), "skipped": len(skipped)},
    )
    return {"sent": sent, "skipped": skipped, "mailer_ready": mailer_configured()}


# ── public document view (no auth, random token) ───────────────────────────
@router.get("/public/billing/{token}", response_class=HTMLResponse)
def public_document(token: str, preview: bool = False, db: Session = Depends(get_db)):
    doc = db.query(BillingDocument).filter(BillingDocument.public_token == token).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    if (doc.status or "").lower() == "draft" and not preview:
        raise HTTPException(status_code=404, detail="This document has not been issued yet.")
    settings = B.billing_settings(db)
    return HTMLResponse(
        B.render_document_html(
            B.document_out(doc),
            settings,
            public_url="",
            for_email=False,
        ),
        headers={"Cache-Control": "no-store"} if preview else None,
    )


# ── tenant read-only view ──────────────────────────────────────────────────
@router.get("/billing/me")
def my_billing(
    db: Session = Depends(get_db),
    actor: dict = Depends(get_current_actor),
):
    school = actor.get("school")
    if school is None:
        raise HTTPException(status_code=403, detail="Only client accounts have billing documents.")
    sub = _subscription(db, school.id)
    docs = (
        db.query(BillingDocument)
        .filter(
            BillingDocument.school_id == school.id,
            BillingDocument.doc_type == "invoice",
            BillingDocument.status.notin_(["draft", "void"]),
        )
        .order_by(BillingDocument.id.desc())
        .limit(50)
        .all()
    )
    return {
        "subscription": _subscription_out(db, school, sub),
        "invoices": [B.document_out(doc) for doc in docs],
        "settings": B.billing_settings(db),
    }


# ── My Orders: the plans this tenant actually received ─────────────────────
def _reject_quote_only_plan(db: Session, plan_id: int) -> None:
    """A `custom_price` tier has no list price, so a client cannot self-serve it.

    Custom / Enterprise is quoted by the platform desk (it is publicly listed as
    "Talk to us"). Without this guard a tenant could post the Custom plan id to
    /billing/me/plan-change, get a 0 total and hand itself plugins, API and white
    label. The desk path (/admin/billing/clients/{id}/plan-change) stays open.
    """
    plan = db.query(BillingPlan).filter(BillingPlan.id == int(plan_id)).first()
    if plan is not None and bool(getattr(plan, "custom_price", False)):
        raise HTTPException(
            status_code=400,
            detail=(
                "Custom plans are quoted by our team. Send an upgrade request and we will "
                "activate it for your account."
            ),
        )


@router.get("/billing/me/plan-change/quote")
def my_plan_change_quote(
    plan_id: int = Query(..., ge=1),
    billing_cycle: str = Query(""),
    db: Session = Depends(get_db),
    school: School = Depends(require_school_codes_school("billing.read")),
):
    """What would this switch cost today? Pure read — safe on every keystroke."""
    from app.core import plan_changes as PC

    _reject_quote_only_plan(db, plan_id)
    return PC.quote(db, school.id, plan_id, billing_cycle or None)


@router.post("/billing/me/plan-change")
def my_plan_change(
    body: PlanChangeIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_current_actor),
):
    """Quote, then record the intent, then (when nothing is owed) apply it.

    The tenant is always taken from the token, never the body. A change that
    costs money waits for payment; a zero-cost change (a scheduled downgrade, or
    an upgrade the credit fully covers) lands immediately.
    """
    from app.core import plan_changes as PC

    school = actor.get("school")
    if school is None:
        raise HTTPException(status_code=403, detail="Only client accounts change their plan.")
    if body.plan_id is None:
        raise HTTPException(status_code=400, detail="Choose a plan first.")
    _reject_quote_only_plan(db, body.plan_id)
    can_change = "billing.change" in set(actor.get("perms") or ())
    if not can_change:
        raise HTTPException(status_code=403, detail="You are not allowed to change this plan.")

    priced = PC.quote(db, school.id, body.plan_id, body.billing_cycle or None)
    if not priced.get("ok"):
        raise HTTPException(status_code=404, detail="Plan not found.")
    if not body.confirm:
        return priced

    created = PC.create_change(
        db,
        school.id,
        body.plan_id,
        to_cycle=body.billing_cycle or None,
        source="client",
        note=body.note,
        created_by=getattr(actor.get("user"), "email", "") or "",
        status="quoted",
    )
    if not created.get("id"):
        raise HTTPException(status_code=400, detail="Could not price this change.")

    change = PC.open_change(db, school.id, created["id"])
    # Nothing to collect, or an admin-driven immediate change: land it now.
    if int(created.get("total_minor") or 0) <= 0 or body.apply_now:
        result = PC.apply_change(db, change, source="client")
        _audit(
            db,
            "billing.plan_change.applied",
            actor,
            school_id=school.id,
            target=f"plan:{created.get('to_plan_code')}",
            request=request,
            meta={"change_id": created["id"], "total_minor": created.get("total_minor")},
        )
        return {"ok": True, "status": "applied", "change": created, "result": result}

    if created.get("effective_on") and created.get("effective_on") > _today():
        PC.schedule(db, change)
        created["status"] = "scheduled"

    _audit(
        db,
        "billing.plan_change.quoted",
        actor,
        school_id=school.id,
        target=f"plan:{created.get('to_plan_code')}",
        request=request,
        meta={
            "change_id": created["id"],
            "type": created.get("change_type"),
            "credit_minor": created.get("credit_minor"),
            "total_minor": created.get("total_minor"),
        },
    )
    return {
        "ok": True,
        "status": created.get("status") or "awaiting_payment",
        "change": created,
        "payments_configured": _payments_configured(),
    }


@router.delete("/billing/me/plan-change/{change_id}")
def my_cancel_plan_change(
    change_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(get_current_actor),
):
    """Withdraw a scheduled change or an unpaid quote. Tenant-scoped lookup."""
    from app.core import plan_changes as PC

    school = actor.get("school")
    if school is None:
        raise HTTPException(status_code=403, detail="Only client accounts cancel a change.")
    change = PC.open_change(db, school.id, change_id)
    if change is None:
        raise HTTPException(status_code=404, detail="Change not found.")
    result = PC.cancel_change(
        db, change, actor=getattr(actor.get("user"), "email", "") or "client"
    )
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail="This change has already been applied.")
    _audit(
        db,
        "billing.plan_change.cancelled",
        actor,
        school_id=school.id,
        target=f"change:{change_id}",
        request=request,
    )
    return result


def _payments_configured() -> bool:
    try:
        from app.core import payments

        return bool(payments.provider_configured())
    except Exception:  # noqa: BLE001
        return False


@router.get("/billing/me/orders")
def my_orders(
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    school: School = Depends(require_school_codes_school("billing.read")),
):
    """Tenant-scoped purchase history. Reads only its own `school_id`.

    The guard is a permission code, so a staff seat without `billing.read` gets
    403 while the account owner always sees the list. Pending upgrade requests
    are leads, not orders, and are deliberately absent.
    """
    from app.core import orders as O

    # Reading the ledger is the moment a client notices a lapse, so settle the
    # lifecycle first: one tenant, idempotent, and the response then tells the
    # truth about the plan they are actually on.
    try:
        from app.core.subscriptions import ensure_current

        ensure_current(db, school.id)
    except Exception:  # noqa: BLE001 - history must still render
        db.rollback()

    rows = O.client_orders(db, school.id, limit=limit)
    items = [O.order_out(row) for row in rows]
    sub = _subscription(db, school.id)
    total_paid = sum(int(row.price_minor or 0) for row in rows if (row.source or "") == "payment")
    return {
        "orders": items,
        "summary": {
            "count": len(items),
            "paid_count": sum(1 for row in rows if (row.source or "") == "payment"),
            "total_paid_minor": total_paid,
            "total_paid": round(total_paid / 100, 2),
            "currency": items[0]["currency"] if items else ((sub.currency if sub else "") or "INR"),
        },
        "subscription": _subscription_out(db, school, sub),
    }


@router.post("/admin/billing/expire-sweep")
def admin_expire_sweep(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    """Force the plan-expiry pass now instead of waiting for the scheduler.

    Used by the Billing desk after a renewal batch (or to repair an environment
    where the worker was not running). Safe to run repeatedly — the engine skips
    anything already downgraded.
    """
    from app.core.jobs import run_plan_expiry

    return run_plan_expiry(force=True)


@router.get("/admin/billing/plan-changes")
def admin_plan_changes(
    school_id: Optional[int] = None,
    status: str = "",
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    """Scheduled / applied plan changes across tenants, newest first."""
    from app.core import plan_changes as PC
    from app.models.models import ClientPlanChange

    query = db.query(ClientPlanChange)
    if school_id:
        query = query.filter(ClientPlanChange.school_id == int(school_id))
    wanted = (status or "").strip().lower()
    if wanted and wanted in PC.CHANGE_TYPES + PC.FINAL_STATUSES + PC.OPEN_STATUSES:
        query = query.filter(ClientPlanChange.status == wanted)
    rows = query.order_by(ClientPlanChange.id.desc()).limit(limit).all()
    return {"items": [PC.change_out(db, row) for row in rows], "count": len(rows)}


@router.get("/admin/billing/clients/{school_id}/plan-change/quote")
def admin_plan_change_quote(
    school_id: int,
    plan_id: int = Query(..., ge=1),
    billing_cycle: str = Query(""),
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    """The same proration the client sees, for the desk to read out or override."""
    from app.core import plan_changes as PC

    _school_or_404(db, school_id)
    return PC.quote(db, school_id, plan_id, billing_cycle or None)


@router.post("/admin/billing/clients/{school_id}/plan-change")
def admin_plan_change(
    school_id: int,
    body: PlanChangeIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    """Quote, record, and (optionally) apply a plan change on a client's behalf."""
    from app.core import plan_changes as PC

    school = _school_or_404(db, school_id)
    if body.plan_id is None:
        raise HTTPException(status_code=400, detail="Choose a plan first.")

    if not body.confirm:
        return PC.quote(db, school.id, body.plan_id, body.billing_cycle or None)

    created = PC.create_change(
        db,
        school.id,
        body.plan_id,
        to_cycle=body.billing_cycle or None,
        source="admin",
        note=body.note,
        created_by="",
        status="quoted",
    )
    if not created.get("id"):
        raise HTTPException(status_code=400, detail="Could not price this change.")

    change = PC.open_change(db, school.id, created["id"])
    if body.apply_now:
        result = PC.apply_change(db, change, source="admin")
        created["status"] = "applied"
    elif created.get("effective_on") and created.get("effective_on") > _today():
        PC.schedule(db, change)
        created["status"] = "scheduled"
        result = None
    else:
        created["status"] = "awaiting_payment"
        result = None

    _audit(
        db,
        "billing.plan_change.admin",
        actor,
        school_id=school.id,
        target=f"plan:{created.get('to_plan_code')}",
        request=request,
        meta={
            "change_id": created["id"],
            "type": created.get("change_type"),
            "applied": bool(body.apply_now),
            "total_minor": created.get("total_minor"),
        },
    )
    return {"ok": True, "change": created, "result": result}


@router.post("/admin/billing/plan-changes/{change_id}/apply")
def admin_apply_plan_change(
    change_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    """Land a scheduled or unpaid change now (a confirmed bank transfer, say)."""
    from app.core import plan_changes as PC
    from app.models.models import ClientPlanChange

    change = db.query(ClientPlanChange).filter(ClientPlanChange.id == int(change_id)).first()
    if change is None:
        raise HTTPException(status_code=404, detail="Change not found.")
    result = PC.apply_change(db, change, source="admin")
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail=result.get("reason") or "Could not apply this change.")
    _audit(
        db,
        "billing.plan_change.applied",
        actor,
        school_id=int(change.school_id),
        target=f"change:{change_id}",
        request=request,
    )
    return result


@router.post("/admin/billing/plan-changes/{change_id}/cancel")
def admin_cancel_plan_change(
    change_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_billing")),
):
    from app.core import plan_changes as PC
    from app.models.models import ClientPlanChange

    change = db.query(ClientPlanChange).filter(ClientPlanChange.id == int(change_id)).first()
    if change is None:
        raise HTTPException(status_code=404, detail="Change not found.")
    result = PC.cancel_change(db, change, actor="platform team")
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail="This change has already been applied.")
    _audit(
        db,
        "billing.plan_change.cancelled",
        actor,
        school_id=int(change.school_id),
        target=f"change:{change_id}",
        request=request,
    )
    return result


@router.get("/admin/billing/orders")
def admin_orders(
    q: str = "",
    school_id: Optional[int] = None,
    status: str = "",
    source: str = "",
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_billing")),
):
    """Every tenant's order ledger, for the Billing desk's Orders tab."""
    from app.core import orders as O
    from app.models.models import ClientOrder

    query = db.query(ClientOrder)
    if school_id:
        query = query.filter(ClientOrder.school_id == int(school_id))
    if (status or "").strip():
        query = query.filter(ClientOrder.status == status.strip().lower())
    if (source or "").strip():
        query = query.filter(ClientOrder.source == source.strip().lower())
    term = (q or "").strip()
    if term:
        like = f"%{term}%"
        school_ids = [
            row.id
            for row in db.query(School.id)
            .filter(
                or_(
                    School.school_name.ilike(like),
                    School.email.ilike(like),
                    School.phone.ilike(like),
                )
            )
            .limit(200)
            .all()
        ]
        query = query.filter(
            or_(
                ClientOrder.plan_name.ilike(like),
                ClientOrder.plan_code.ilike(like),
                ClientOrder.reference.ilike(like),
                ClientOrder.school_id.in_(school_ids) if school_ids else False,
            )
        )

    total = query.count()
    rows = (
        query.order_by(ClientOrder.created_at.desc(), ClientOrder.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    schools = {
        row.id: row
        for row in db.query(School)
        .filter(School.id.in_([r.school_id for r in rows] or [0]))
        .all()
    }
    items = []
    for row in rows:
        item = O.order_out(row)
        school = schools.get(row.school_id)
        item["client_name"] = (getattr(school, "school_name", "") or "")[:180]
        item["client_email"] = (getattr(school, "email", "") or "")[:180]
        items.append(item)
    return {"items": items, "total": int(total), "limit": limit, "offset": offset}

