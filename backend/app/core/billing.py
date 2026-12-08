"""Billing domain helpers: money, cycles, numbering, settings, documents.

All amounts are carried as integer **minor units** (paise for INR) and only
converted to a display float at the API edge. Dates are ISO `YYYY-MM-DD`
strings, which keeps renewals stable across SQLite and Postgres.
"""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from app.core import plans as P
from app.models.models import BillingDocument, BillingPlan, PlatformSetting
from sqlalchemy import func
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

BILLING_SETTINGS_KEY = "billing_settings"

CYCLES: Dict[str, Dict[str, Any]] = {
    "monthly": {"label": "Monthly", "months": 1},
    "quarterly": {"label": "Quarterly", "months": 3},
    "half_yearly": {"label": "Half-yearly", "months": 6},
    "yearly": {"label": "Yearly", "months": 12},
    "one_time": {"label": "One-time", "months": 0},
}

DOC_STATUSES = (
    "draft",
    "sent",
    "partial",
    "paid",
    "overdue",
    "void",
    "accepted",
    "declined",
    "expired",
)

DEFAULT_SETTINGS: Dict[str, Any] = {
    "company_name": "SELECTION AIM",
    "legal_name": "",
    "email": "",
    "phone": "",
    "website": "",
    "address": "",
    "gstin": "",
    "pan": "",
    "logo_url": "",
    "currency": "INR",
    "invoice_prefix": "INV",
    "quotation_prefix": "QUO",
    "default_tax_percent": 18,
    "default_terms": (
        "Payment due within 7 days of the invoice date. "
        "Services are billed in advance for the selected cycle."
    ),
    "footer_note": "Thank you for your business.",
    "account_holder": "",
    "bank_name": "",
    "bank_account": "",
    "ifsc_code": "",
    "upi_id": "",
    "paypal_link": "",
    "payoneer_link": "",
    "bank_details": "",
    "payment_link": "",
    "brand_color": "#EE6330",
}


# ── money ──────────────────────────────────────────────────────────────────
def to_minor(value: Any) -> int:
    """Rupees (float/str/int) → paise, with sane rounding."""
    try:
        return int(round(float(value or 0) * 100))
    except (TypeError, ValueError):
        return 0


def to_major(minor: Any) -> float:
    try:
        return round(int(minor or 0) / 100, 2)
    except (TypeError, ValueError):
        return 0.0


def fmt_money(minor: Any, currency: str = "") -> str:
    """Format minor units for display. Currency resolves from the billing setting
    when not supplied, so `₹` is never baked into a shared template."""
    code = (currency or "").upper()
    symbol = "₹" if code in ("", "INR") else f"{code} "
    amount = to_major(minor)
    body = f"{amount:,.2f}".rstrip("0").rstrip(".") if amount % 1 else f"{amount:,.0f}"
    return f"{symbol}{body}"


# ── cycles & dates ─────────────────────────────────────────────────────────
def normalize_cycle(value: str, default: str = "monthly") -> str:
    key = (value or "").strip().lower().replace("-", "_").replace(" ", "_")
    aliases = {
        "month": "monthly",
        "monthly": "monthly",
        "quarter": "quarterly",
        "quarterly": "quarterly",
        "halfyearly": "half_yearly",
        "half_yearly": "half_yearly",
        "semiannual": "half_yearly",
        "year": "yearly",
        "annual": "yearly",
        "annually": "yearly",
        "yearly": "yearly",
        "one_time": "one_time",
        "onetime": "one_time",
        "one-time": "one_time",
        "lifetime": "one_time",
    }
    return aliases.get(key, default)


def cycle_label(cycle: str) -> str:
    return CYCLES.get(normalize_cycle(cycle), CYCLES["monthly"])["label"]


def cycle_months(cycle: str) -> int:
    return int(CYCLES.get(normalize_cycle(cycle), CYCLES["monthly"])["months"])


def parse_date(value: Any, fallback: Optional[date] = None) -> Optional[date]:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    text = (str(value) if value is not None else "").strip()[:10]
    if not text:
        return fallback
    try:
        return datetime.strptime(text, "%Y-%m-%d").date()
    except ValueError:
        return fallback


def iso(value: Any) -> str:
    parsed = parse_date(value)
    return parsed.isoformat() if parsed else ""


def add_months(anchor: date, months: int) -> date:
    if months <= 0:
        return anchor
    month_index = anchor.month - 1 + months
    year = anchor.year + month_index // 12
    month = month_index % 12 + 1
    # Clamp to the last valid day of the month (31 Jan + 1 month → 28/29 Feb).
    for day in (anchor.day, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20):
        try:
            return date(year, month, day)
        except ValueError:
            continue
    return date(year, month, 1)


def next_renewal(anchor: Any, cycle: str, fallback_today: bool = True) -> str:
    base = parse_date(anchor, date.today() if fallback_today else None)
    if not base:
        return ""
    return add_months(base, cycle_months(cycle)).isoformat()


def monthly_value_minor(amount_minor: Any, cycle: str) -> int:
    months = cycle_months(cycle)
    if months <= 0:
        return 0
    return int(round(int(amount_minor or 0) / months))


def days_until(value: Any) -> Optional[int]:
    target = parse_date(value)
    if not target:
        return None
    return (target - date.today()).days


# ── totals ─────────────────────────────────────────────────────────────────
def normalize_line(raw: Dict[str, Any]) -> Dict[str, Any]:
    qty = raw.get("quantity", raw.get("qty", 1))
    try:
        qty_value = max(0.0, float(qty if qty is not None else 1))
    except (TypeError, ValueError):
        qty_value = 1.0
    if "rate_minor" in raw:
        rate_minor = int(raw.get("rate_minor") or 0)
    else:
        rate_minor = to_minor(raw.get("rate"))
    amount_minor = int(round(rate_minor * qty_value))
    return {
        "description": str(raw.get("description") or "").strip()[:240],
        "quantity": round(qty_value, 2),
        "rate_minor": rate_minor,
        "amount_minor": amount_minor,
        "note": str(raw.get("note") or "").strip()[:240],
    }


def normalize_lines(items: Optional[Iterable[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    return [line for line in (normalize_line(item or {}) for item in (items or [])) if line["description"] or line["amount_minor"]]


def compute_totals(
    lines: List[Dict[str, Any]],
    discount_minor: int = 0,
    tax_percent: Any = 0,
    tax_inclusive: bool = False,
) -> Dict[str, int]:
    subtotal = sum(int(line.get("amount_minor") or 0) for line in lines)
    discount = max(0, min(int(discount_minor or 0), subtotal))
    taxable = subtotal - discount

    # GST is usually quoted exclusive in India; inclusive mode backs the tax out
    # of the taxable value so the invoice total still matches the quoted price.
    try:
        rate = max(0.0, min(float(tax_percent or 0), 100.0))
    except (TypeError, ValueError):
        rate = 0.0
    if tax_inclusive and rate:
        tax = int(round(taxable - (taxable / (1 + rate / 100.0))))
    else:
        tax = int(round(taxable * rate / 100.0))
    total = taxable + tax if not tax_inclusive else taxable
    return {
        "subtotal_minor": subtotal,
        "discount_minor": discount,
        "tax_minor": tax,
        "total_minor": total,
        "taxable_minor": taxable,
    }


def document_balance(doc: BillingDocument) -> int:
    return max(0, int(doc.total_minor or 0) - int(doc.amount_paid_minor or 0))


def effective_status(doc: BillingDocument) -> str:
    """Persisted status, corrected for a passed due date on open documents."""
    status = (doc.status or "draft").lower()
    if status in ("paid", "void", "draft", "accepted", "declined", "expired"):
        return status
    due = parse_date(doc.due_date)
    if due and due < date.today() and document_balance(doc) > 0:
        # A quotation never becomes "overdue" — its due date is a validity date.
        if (doc.doc_type or "invoice") == "quotation":
            return "expired"
        return "overdue"
    return status


# ── settings ───────────────────────────────────────────────────────────────
def billing_settings(db: Session) -> Dict[str, Any]:
    row = db.query(PlatformSetting).filter(PlatformSetting.key == BILLING_SETTINGS_KEY).first()
    stored: Dict[str, Any] = {}
    if row:
        try:
            parsed = json.loads(row.value_json or "{}")
            if isinstance(parsed, dict):
                stored = parsed
        except (TypeError, ValueError):
            stored = {}
    merged = dict(DEFAULT_SETTINGS)
    merged.update({k: v for k, v in stored.items() if v is not None})
    return merged


def save_billing_settings(db: Session, patch: Dict[str, Any], actor: str = "") -> Dict[str, Any]:
    current = billing_settings(db)
    allowed = set(DEFAULT_SETTINGS.keys())
    for key, value in (patch or {}).items():
        if key not in allowed:
            continue
        current[key] = value.strip() if isinstance(value, str) else value
    row = db.query(PlatformSetting).filter(PlatformSetting.key == BILLING_SETTINGS_KEY).first()
    if not row:
        row = PlatformSetting(key=BILLING_SETTINGS_KEY, value_json="{}")
        db.add(row)
    row.value_json = json.dumps(current, ensure_ascii=False)
    row.updated_by = actor
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    return current


# ── numbering & tokens ─────────────────────────────────────────────────────
NUMBER_SEQ_KEY = "billing.number_seq"


def next_document_number(db: Session, doc_type: str, settings: Dict[str, Any]) -> str:
    """Sequential per type per calendar year, e.g. INV-2026-0042.

    The sequence is persisted in `platform_settings` so deleting a document can
    never rewind the counter (and never reuse an already-issued number).
    """
    year = date.today().year
    prefix = (settings.get("quotation_prefix") if doc_type == "quotation" else settings.get("invoice_prefix")) or (
        "QUO" if doc_type == "quotation" else "INV"
    )
    prefix = str(prefix).strip().upper()[:10] or ("QUO" if doc_type == "quotation" else "INV")
    stem = f"{prefix}-{year}-"
    existing = (
        db.query(BillingDocument.number)
        .filter(BillingDocument.doc_type == doc_type, BillingDocument.number.like(f"{stem}%"))
        .all()
    )
    highest = 0
    for (number,) in existing:
        try:
            highest = max(highest, int(str(number).rsplit("-", 1)[1]))
        except (IndexError, ValueError):
            continue

    row = db.query(PlatformSetting).filter(PlatformSetting.key == NUMBER_SEQ_KEY).first()
    seq: Dict[str, Any] = {}
    if row:
        try:
            parsed = json.loads(row.value_json or "{}")
            if isinstance(parsed, dict):
                seq = parsed
        except (TypeError, ValueError):
            seq = {}
    bucket = seq.get(doc_type) if isinstance(seq.get(doc_type), dict) else {}
    stored = 0
    try:
        stored = int(bucket.get(str(year)) or 0)
    except (TypeError, ValueError):
        stored = 0
    next_no = max(highest, stored) + 1

    bucket[str(year)] = next_no
    seq[doc_type] = bucket
    if not row:
        row = PlatformSetting(key=NUMBER_SEQ_KEY, value_json="{}")
        db.add(row)
    row.value_json = json.dumps(seq, ensure_ascii=False)
    db.flush()
    return f"{stem}{next_no:04d}"


def new_public_token() -> str:
    import secrets

    return secrets.token_urlsafe(24)


# ── serialisers ────────────────────────────────────────────────────────────
def plan_out(plan: BillingPlan, db=None, category: str = "") -> Dict[str, Any]:
    try:
        features = json.loads(plan.features_json or "[]")
    except (TypeError, ValueError):
        features = []
    if not isinstance(features, list):
        features = []
    try:
        not_included = json.loads(getattr(plan, "not_included_json", None) or "[]")
    except (TypeError, ValueError):
        not_included = []
    if not isinstance(not_included, list):
        not_included = []
    limits = P.parse_limits(getattr(plan, "limits_json", None), P.default_limits_for_code(plan.code))
    # Module list as this plan resolves for one business category. Without a DB
    # session the plan's own document is all we can promise, so the caller only
    # gets `modules` / `modules_by_category` from `plan_modules_out`.
    #
    # Only an explicit category is resolved: the public pricing cards must stay
    # category-neutral, so no school/module chips are advertised by default.
    resolved = None
    module_labels: Dict[str, str] = {}
    if db is not None and (category or "").strip():
        resolved = P.plan_modules_for_category(
            plan, (category or "school").strip().lower() or "school", db, limits
        )
        if resolved:
            from app.models.models import FeatureModule

            label_rows = db.query(FeatureModule).filter(FeatureModule.module_key.in_(resolved)).all()
            module_labels = {r.module_key: (r.label or r.module_key) for r in label_rows}
    return {
        "id": plan.id,
        "code": plan.code,
        "name": plan.name,
        "description": plan.description or "",
        "price": to_major(plan.price_minor),
        "price_minor": int(plan.price_minor or 0),
        "currency": plan.currency or "INR",
        "billing_cycle": normalize_cycle(plan.billing_cycle),
        "billing_cycle_label": cycle_label(plan.billing_cycle),
        "features": [str(f).strip() for f in features if str(f).strip()],
        "not_included": [str(f).strip() for f in not_included if str(f).strip()],
        "limits": limits,
        "limit_lines": P.public_limits_lines(limits),
        **P.plan_modules_out(plan),
        "resolved_modules": list(resolved or []),
        "module_labels": module_labels,
        "module_limits": P.module_limits_map(limits),
        "custom_price": bool(getattr(plan, "custom_price", False)),
        "is_active": bool(plan.is_active),
        "is_public": bool(plan.is_public),
        "is_featured": bool(getattr(plan, "is_featured", False)),
        "sort_order": int(plan.sort_order or 100),
    }


def document_out(doc: BillingDocument, *, include_lines: bool = True) -> Dict[str, Any]:
    try:
        lines_raw = json.loads(doc.line_items_json or "[]")
    except (TypeError, ValueError):
        lines_raw = []
    lines = []
    for item in lines_raw if isinstance(lines_raw, list) else []:
        rate_minor = int(item.get("rate_minor") or 0)
        amount_minor = int(item.get("amount_minor") or 0)
        lines.append(
            {
                "description": item.get("description") or "",
                "quantity": item.get("quantity", 1),
                "rate": to_major(rate_minor),
                "rate_minor": rate_minor,
                "amount": to_major(amount_minor),
                "amount_minor": amount_minor,
                "note": item.get("note") or "",
            }
        )
    balance = document_balance(doc)
    status = effective_status(doc)
    # A void (or still-draft) document owes nothing — never show a balance on it.
    if status in ("void", "draft", "declined", "expired"):
        balance = 0
    return {
        "id": doc.id,
        "doc_type": doc.doc_type,
        "number": doc.number,
        "school_id": doc.school_id,
        "client_name": doc.client_name or "",
        "client_email": doc.client_email or "",
        "client_phone": doc.client_phone or "",
        "client_address": doc.client_address or "",
        "status": status,
        "issue_date": doc.issue_date or "",
        "due_date": doc.due_date or "",
        "period_start": doc.period_start or "",
        "period_end": doc.period_end or "",
        "currency": doc.currency or "INR",
        "lines": lines if include_lines else [],
        "subtotal": to_major(doc.subtotal_minor),
        "discount": to_major(doc.discount_minor),
        "tax_percent": doc.tax_percent or 0,
        "tax": to_major(doc.tax_minor),
        "total": to_major(doc.total_minor),
        "amount_paid": to_major(doc.amount_paid_minor),
        "balance": to_major(balance),
        "balance_minor": balance,
        "total_minor": int(doc.total_minor or 0),
        "amount_paid_minor": int(doc.amount_paid_minor or 0),
        "notes": doc.notes or "",
        "terms": doc.terms or "",
        "public_token": doc.public_token,
        "sent_at": doc.sent_at.isoformat() if doc.sent_at else "",
        "paid_at": doc.paid_at.isoformat() if doc.paid_at else "",
        "converted_document_id": doc.converted_document_id,
        "converted_from_id": doc.converted_from_id,
        "created_by": doc.created_by or "",
        "created_at": doc.created_at.isoformat() if doc.created_at else "",
        "days_to_due": days_until(doc.due_date),
    }


def resolve_money(body_value: Any, body_minor: Any = None) -> int:
    """Accept either `amount` (rupees) or `amount_minor`; prefer minor."""
    if body_minor is not None:
        try:
            return int(body_minor)
        except (TypeError, ValueError):
            return 0
    return to_minor(body_value)


# ── invoice HTML (public page + email) ─────────────────────────────────────
def _h(value: Any) -> str:
    return (
        str(value if value is not None else "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def render_document_html(
    doc: Dict[str, Any],
    settings: Dict[str, Any],
    *,
    public_url: str = "",
    for_email: bool = False,
    message: str = "",
) -> str:
    """Print-ready invoice/quotation, reused as the email body.

    `for_email` drops the toolbar and widens the container so Gmail/Outlook
    render it inside their own frame without a horizontal scroll.
    """
    colour = settings.get("brand_color") or "#EE6330"
    currency = doc.get("currency") or settings.get("currency") or "INR"
    is_quote = doc.get("doc_type") == "quotation"
    title = "Quotation" if is_quote else "Tax Invoice"
    status = str(doc.get("status") or "").lower()
    badge_colours = {
        "paid": ("#ecfdf5", "#047857"),
        "partial": ("#fffbeb", "#b45309"),
        "overdue": ("#fef2f2", "#b91c1c"),
        "void": ("#f1f5f9", "#475569"),
        "draft": ("#f1f5f9", "#475569"),
        "sent": ("#eff6ff", "#1d4ed8"),
        "accepted": ("#ecfdf5", "#047857"),
    }
    badge_bg, badge_fg = badge_colours.get(status, ("#f1f5f9", "#475569"))

    rows = []
    for index, line in enumerate(doc.get("lines") or [], start=1):
        amount = fmt_money(line.get("amount_minor"), currency)
        rate = fmt_money(line.get("rate_minor"), currency)
        rows.append(
            f'<tr>'
            f'<td style="padding:10px 12px;border-bottom:1px solid #eef1f6;color:#94a3b8;font-size:12px;">{index}</td>'
            f'<td style="padding:10px 12px;border-bottom:1px solid #eef1f6;color:#0f172a;font-size:13px;">'
            f'<b>{_h(line.get("description"))}</b>'
            + (
                f'<div style="color:#94a3b8;font-size:11px;margin-top:2px;">{_h(line.get("note"))}</div>'
                if line.get("note")
                else ""
            )
            + f'</td>'
            f'<td style="padding:10px 12px;border-bottom:1px solid #eef1f6;text-align:center;color:#475569;font-size:13px;">{_h(line.get("quantity", 1))}</td>'
            f'<td style="padding:10px 12px;border-bottom:1px solid #eef1f6;text-align:right;color:#475569;font-size:13px;">{rate}</td>'
            f'<td style="padding:10px 12px;border-bottom:1px solid #eef1f6;text-align:right;color:#0f172a;font-size:13px;font-weight:600;">{amount}</td>'
            f"</tr>"
        )

    discount_row = ""
    if doc.get("discount"):
        discount_row = (
            '<tr><td style="padding:4px 0;color:#64748b;font-size:13px;">Discount</td>'
            f'<td style="padding:4px 0;text-align:right;color:#0f172a;font-size:13px;">−{fmt_money(to_minor(doc.get("discount")), currency)}</td></tr>'
        )
    tax_row = ""
    if doc.get("tax"):
        tax_row = (
            f'<tr><td style="padding:4px 0;color:#64748b;font-size:13px;">GST ({_h(doc.get("tax_percent"))}%)</td>'
            f'<td style="padding:4px 0;text-align:right;color:#0f172a;font-size:13px;">{fmt_money(to_minor(doc.get("tax")), currency)}</td></tr>'
        )
    paid_row = ""
    if doc.get("amount_paid"):
        paid_row = (
            '<tr><td style="padding:4px 0;color:#047857;font-size:13px;">Amount received</td>'
            f'<td style="padding:4px 0;text-align:right;color:#047857;font-size:13px;">−{fmt_money(to_minor(doc.get("amount_paid")), currency)}</td></tr>'
        )
    balance_label = "Balance due" if not is_quote else "Estimated total"
    balance_value = doc.get("balance") if not is_quote else doc.get("total")

    payment_block = ""
    if not is_quote:
        bits = []
        bank_rows = []
        if settings.get("account_holder"):
            bank_rows.append(f"A/C Name: <b>{_h(settings.get('account_holder'))}</b>")
        if settings.get("bank_name"):
            bank_rows.append(f"BANK: <b>{_h(settings.get('bank_name'))}</b>")
        if settings.get("bank_account"):
            bank_rows.append(f"A/C No: <b>{_h(settings.get('bank_account'))}</b>")
        if settings.get("ifsc_code"):
            bank_rows.append(f"IFSC CODE: <b>{_h(settings.get('ifsc_code'))}</b>")
        if bank_rows:
            bits.extend(bank_rows)
        if settings.get("upi_id"):
            bits.append(f"UPI: <b>{_h(settings.get('upi_id'))}</b>")
        if settings.get("paypal_link"):
            bits.append(
                f'PayPal: <a href="{_h(settings.get("paypal_link"))}" style="color:{colour};">'
                f'{_h(settings.get("paypal_link"))}</a>'
            )
        if settings.get("payoneer_link"):
            bits.append(
                f'Payoneer: <a href="{_h(settings.get("payoneer_link"))}" style="color:{colour};">'
                f'{_h(settings.get("payoneer_link"))}</a>'
            )
        if settings.get("bank_details"):
            bits.append(_h(settings.get("bank_details")).replace("\n", "<br>"))
        if settings.get("payment_link"):
            bits.append(f'<a href="{_h(settings.get("payment_link"))}" style="color:{colour};">Pay online</a>')
        if bits:
            payment_block = (
                '<div style="margin:18px 0 0;padding:14px 16px;border:1px dashed #dbe3ee;border-radius:10px;'
                'font-size:12px;color:#475569;line-height:1.7;">'
                '<div style="font-weight:700;color:#0f172a;margin-bottom:4px;">Payment details</div>'
                + "".join(f"<div>{b}</div>" for b in bits)
                + "</div>"
            )

    logo = ""
    if settings.get("logo_url"):
        logo = (
            f'<img src="{_h(settings.get("logo_url"))}" alt="" '
            'style="height:44px;width:auto;border-radius:8px;margin-bottom:10px;" />'
        )

    period = ""
    if doc.get("period_start") or doc.get("period_end"):
        period = (
            f'<div style="color:#64748b;font-size:12px;margin-top:2px;">Service period: '
            f'{_h(doc.get("period_start"))} → {_h(doc.get("period_end"))}</div>'
        )

    message_block = ""
    if message.strip():
        message_block = (
            '<div style="margin:0 0 18px;padding:14px 16px;background:#f8fafc;border-left:3px solid '
            f'{colour};border-radius:0 8px 8px 0;font-size:13px;color:#334155;line-height:1.7;white-space:pre-line;">'
            f"{_h(message.strip())}</div>"
        )

    toolbar = ""
    if not for_email:
        toolbar = (
            '<div class="toolbar" style="max-width:820px;margin:16px auto 0;text-align:right;">'
            '<button onclick="window.print()" style="border:0;border-radius:999px;padding:11px 22px;'
            f'background:{colour};color:#fff;font-size:13px;font-weight:700;cursor:pointer;">Print / Save PDF</button>'
            "</div>"
        )

    container = "820px" if not for_email else "100%"
    wrapper_pad = "18px" if not for_email else "0"

    html = f"""<!doctype html>
<html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{_h(doc.get("number"))} · {title}</title>
<style>
  @media print {{ .toolbar {{ display:none !important; }} body {{ background:#fff !important; }} .sheet {{ box-shadow:none !important; border:0 !important; }} }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0;padding:{wrapper_pad};background:#f4f6fb;font-family:'Segoe UI',system-ui,-apple-system,Arial,sans-serif; }}
</style></head>
<body>
{toolbar}
<div class="sheet" style="max-width:{container};margin:0 auto;background:#fff;border:1px solid #e8edf5;border-radius:14px;overflow:hidden;">
  <div style="height:5px;background:{colour};"></div>
  <div style="padding:28px 30px 22px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:top;">
        {logo}
        <div style="font-size:17px;font-weight:800;color:#0f172a;letter-spacing:-0.2px;">{_h(settings.get("company_name") or "SELECTION AIM")}</div>
        <div style="font-size:11px;color:#64748b;line-height:1.7;margin-top:4px;">
          {_h(settings.get("address"))}{"<br>" if settings.get("address") else ""}
          {_h(settings.get("email"))}{" · " if settings.get("email") and settings.get("phone") else ""}{_h(settings.get("phone"))}
          {"<br>" if settings.get("gstin") else ""}{("GSTIN: " + _h(settings.get("gstin"))) if settings.get("gstin") else ""}
        </div>
      </td>
      <td style="vertical-align:top;text-align:right;width:250px;">
        <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#94a3b8;font-weight:700;">{title}</div>
        <div style="font-size:20px;font-weight:800;color:#0f172a;margin-top:4px;">{_h(doc.get("number"))}</div>
        <div style="margin-top:8px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:{badge_bg};color:{badge_fg};font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;">{_h(status or "draft")}</span></div>
        <div style="color:#64748b;font-size:12px;margin-top:10px;line-height:1.8;">
          Issued: <b style="color:#0f172a;">{_h(doc.get("issue_date"))}</b><br>
          {"Valid until" if is_quote else "Due"}: <b style="color:#0f172a;">{_h(doc.get("due_date"))}</b>
        </div>
      </td>
    </tr></table>

    <div style="height:1px;background:#eef1f6;margin:20px 0;"></div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:top;width:50%;">
        <div style="font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:#94a3b8;font-weight:700;margin-bottom:5px;">Billed to</div>
        <div style="font-size:14px;font-weight:700;color:#0f172a;">{_h(doc.get("client_name"))}</div>
        <div style="font-size:12px;color:#64748b;line-height:1.7;margin-top:3px;">
          {_h(doc.get("client_email"))}{"<br>" if doc.get("client_email") else ""}
          {_h(doc.get("client_phone"))}{"<br>" if doc.get("client_phone") else ""}
          {_h(doc.get("client_address")).replace(chr(10), "<br>")}
        </div>
      </td>
      <td style="vertical-align:top;width:50%;text-align:right;">
        {period}
      </td>
    </tr></table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;border:1px solid #eef1f6;border-radius:10px;overflow:hidden;">
      <tr style="background:#f8fafc;">
        <th style="text-align:left;padding:9px 12px;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#94a3b8;">#</th>
        <th style="text-align:left;padding:9px 12px;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#94a3b8;">Description</th>
        <th style="text-align:center;padding:9px 12px;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#94a3b8;">Qty</th>
        <th style="text-align:right;padding:9px 12px;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#94a3b8;">Rate</th>
        <th style="text-align:right;padding:9px 12px;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#94a3b8;">Amount</th>
      </tr>
      {"".join(rows) or '<tr><td colspan="5" style="padding:18px;text-align:center;color:#94a3b8;font-size:12px;">No line items</td></tr>'}
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr>
      <td style="vertical-align:top;width:55%;padding-right:18px;">
        {message_block}
        {('<div style="font-size:12px;color:#475569;line-height:1.7;"><b style="color:#0f172a;">Notes:</b> ' + _h(doc.get("notes")).replace(chr(10), "<br>") + "</div>") if doc.get("notes") else ""}
        {payment_block}
      </td>
      <td style="vertical-align:top;width:45%;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="padding:4px 0;color:#64748b;font-size:13px;">Subtotal</td>
              <td style="padding:4px 0;text-align:right;color:#0f172a;font-size:13px;">{fmt_money(to_minor(doc.get("subtotal")), currency)}</td></tr>
          {discount_row}{tax_row}{paid_row}
          <tr><td colspan="2" style="padding:8px 0 0;"><div style="height:1px;background:#eef1f6;"></div></td></tr>
          <tr>
            <td style="padding:10px 0 0;color:#0f172a;font-size:13px;font-weight:700;">{balance_label}</td>
            <td style="padding:10px 0 0;text-align:right;color:{colour};font-size:20px;font-weight:800;">{fmt_money(to_minor(balance_value), currency)}</td>
          </tr>
        </table>
      </td>
    </tr></table>

    {('<div style="margin-top:18px;padding-top:14px;border-top:1px solid #eef1f6;font-size:11px;color:#64748b;line-height:1.7;"><b style="color:#0f172a;">Terms:</b> ' + _h(doc.get("terms")).replace(chr(10), "<br>") + "</div>") if doc.get("terms") else ""}
    {f'<div style="margin-top:10px;font-size:11px;color:#94a3b8;">{_h(settings.get("footer_note"))}</div>' if settings.get("footer_note") else ""}
    {f'<div style="margin-top:8px;font-size:11px;"><a href="{_h(public_url)}" style="color:{colour};">View online</a></div>' if public_url and for_email else ""}
  </div>
</div>
<div style="max-width:{container};margin:12px auto 24px;text-align:center;font-size:10px;color:#94a3b8;">
  Generated by {_h(settings.get("company_name") or "SELECTION AIM")} · {_h(doc.get("number"))}
</div>
</body></html>"""
    return html


# ── seed ───────────────────────────────────────────────────────────────────
# The catalogue lives in `db/seed/plans.json` (single source of truth). Nothing
# re-prices or migrates plans in code any more: once seeded, the rows are owned
# by Billing → Plans, exactly like any other admin-managed record.
_SEED_FILE = Path(__file__).resolve().parent.parent / "db" / "seed" / "plans.json"


def _load_seed_plans() -> List[Dict[str, Any]]:
    try:
        data = json.loads(_SEED_FILE.read_text(encoding="utf-8"))
        plans = data.get("plans") if isinstance(data, dict) else data
        return [p for p in (plans or []) if p.get("code")]
    except Exception:  # pragma: no cover - only when the seed file is missing
        return []


DEFAULT_PLANS: List[Dict[str, Any]] = _load_seed_plans()


def seed_billing_plans(db: Session) -> int:
    """Idempotent: fills an empty catalogue from `db/seed/plans.json` only.

    Never re-prices, renames or migrates an existing row — after first run the
    catalogue belongs to Billing → Plans.
    """
    created = 0
    if db.query(func.count(BillingPlan.id)).scalar():
        return 0
    for item in DEFAULT_PLANS:
        limits = P.normalize_limits(item.get("limits") or P.default_limits_for_code(item["code"]))
        db.add(
            BillingPlan(
                code=item["code"],
                name=item["name"],
                description=item.get("description", ""),
                price_minor=to_minor(item.get("price")),
                currency="INR",
                billing_cycle=item.get("billing_cycle", "monthly"),
                features_json=json.dumps(item.get("features", [])),
                not_included_json=json.dumps(item.get("not_included", [])),
                limits_json=P.dump_limits(limits),
                modules_json=P.dump_modules(item.get("modules") or {}),
                custom_price=bool(item.get("custom_price", False)),
                is_featured=bool(item.get("is_featured", False)),
                sort_order=item.get("sort_order", (created + 1) * 10),
                is_active=True,
                is_public=bool(item.get("is_public", True)),
            )
        )
        created += 1
    db.commit()
    P.sync_plan_rows(db)
    return created


def ensure_seed_plan_codes(db: Session) -> int:
    """Additively insert seed plans whose code is missing from the catalogue.

    Used once the catalogue already exists, so a newly introduced tier (the free
    plan) appears without touching any priced row the platform team has edited.
    """
    existing = {code for (code,) in db.query(BillingPlan.code).all()}
    created = 0
    for item in DEFAULT_PLANS:
        code = str(item.get("code") or "").strip().lower()
        if not code or code in existing:
            continue
        limits = P.normalize_limits(item.get("limits") or P.default_limits_for_code(code))
        db.add(
            BillingPlan(
                code=code,
                name=item.get("name") or code.title(),
                description=item.get("description", ""),
                price_minor=to_minor(item.get("price")),
                currency="INR",
                billing_cycle=item.get("billing_cycle", "monthly"),
                features_json=json.dumps(item.get("features", [])),
                not_included_json=json.dumps(item.get("not_included", [])),
                limits_json=P.dump_limits(limits),
                modules_json=P.dump_modules(item.get("modules") or {}),
                custom_price=bool(item.get("custom_price", False)),
                is_featured=bool(item.get("is_featured", False)),
                sort_order=item.get("sort_order", (len(existing) + created + 1) * 10),
                is_active=True,
                is_public=bool(item.get("is_public", True)),
            )
        )
        created += 1
    if created:
        db.commit()
    P.sync_plan_rows(db)
    return created


def backfill_plan_flags(db: Session) -> int:
    """One-time, non-destructive data fixes for rows seeded before a field existed.

    Never overwrites an admin decision:
    * mark Growth as featured only when no plan is featured at all
    * Custom plans always include custom domains (0 there means "none")
    * hide the unused legacy Enterprise tier once Custom exists
    """
    from app.models.models import ClientSubscription

    changed = 0
    rows = db.query(BillingPlan).all()
    if not any(bool(p.is_featured) for p in rows):
        growth = next((p for p in rows if p.code == "growth"), None)
        if growth is not None:
            growth.is_featured = True
            changed += 1

    for plan in rows:
        if not getattr(plan, "custom_price", False):
            continue
        limits = P.parse_limits(getattr(plan, "limits_json", None), {})
        if int(limits.get("custom_domains") or 0) == 0:
            limits["custom_domains"] = 99
            plan.limits_json = P.dump_limits(limits)
            changed += 1

    custom = next((p for p in rows if p.code == "custom"), None)
    legacy = next((p for p in rows if p.code == "enterprise"), None)
    if custom is not None and legacy is not None and (legacy.is_public or legacy.is_active):
        in_use = db.query(ClientSubscription).filter(ClientSubscription.plan_id == legacy.id).count()
        if not in_use:
            legacy.is_public = False
            legacy.is_active = False
            changed += 1

    # ── Pricing ladder heal (free -> 499 -> 999 -> custom) ────────────────
    # Only legacy values this code itself seeded are rewritten; anything else is
    # a platform-team decision and is left exactly as stored.
    if custom is not None and (custom.name or "").strip().lower() in ("custom", "custom plan"):
        custom.name = "Enterprise"
        changed += 1

    base_modules = {"all": list(P.BASE_PLAN_MODULES), "by_category": {}}
    # The free tier used to seed the four base modules (enquiries included).
    legacy_free_modules = {"all": list(P.BASE_PLAN_MODULES) + ["inquiries"], "by_category": {}}
    # Marketing bullets that shipped with earlier ladders. Refreshed only when the
    # stored list is still exactly one of those legacy copies.
    legacy_features = {
        "free": [
            [
                "AI website build with 1 theme",
                "Theme edit & branding",
                "Dashboard & notice board",
                "No enquiry form, no email sending",
            ],
        ],
        "starter": [
            [
                "Managed school website",
                "Admissions & enquiry pipeline",
                "Student directory + fee register",
                "Email support",
            ],
            [
                "Everything in Free Trial",
                "5 website themes",
                "Enquiry form synced to your inbox",
                "1 custom domain (.com / .in)",
                "Email notifications on every enquiry",
                "Single user — no team accounts",
            ],
        ],
        "growth": [
            [
                "Everything in Starter",
                "Attendance & notices",
                "Lead automation (email drips)",
                "2 custom domains",
                "Priority support",
            ],
            [
                "Everything in Starter",
                "Every theme, unlimited theme edits",
                "Theme performance report (views & leads)",
                "Email marketing & automation",
                "Team roles & permissions",
            ],
        ],
        "custom": [
            [
                "Everything in Growth",
                "Unlimited themes & edits",
                "All plugins + backend add-ons",
                "API access & white label",
                "Dedicated account manager",
            ],
            [
                "Everything in Growth",
                "Custom modules built to your requirement",
                "API access & white label",
                "Dedicated account manager",
            ],
        ],
    }
    seed_features = {
        str(item.get("code")): list(item.get("features") or [])
        for item in DEFAULT_PLANS
    }
    seed_not_included = {
        str(item.get("code")): list(item.get("not_included") or [])
        for item in DEFAULT_PLANS
    }
    for plan in rows:
        variants = legacy_features.get(plan.code) or []
        if not variants or not seed_features.get(plan.code):
            continue
        try:
            stored_features = json.loads(plan.features_json or "[]")
        except (TypeError, ValueError):
            continue
        if isinstance(stored_features, list) and stored_features in variants:
            plan.features_json = json.dumps(seed_features[plan.code])
            changed += 1
        # `not_included` is new: write the seed copy when the row has none yet.
        if seed_not_included.get(plan.code):
            try:
                stored_missing = json.loads(getattr(plan, "not_included_json", None) or "[]")
            except (TypeError, ValueError):
                stored_missing = []
            if not stored_missing:
                plan.not_included_json = json.dumps(seed_not_included[plan.code])
                changed += 1

    for plan in rows:
        if plan.code not in ("free", "starter", "growth", "custom"):
            continue
        limits = P.parse_limits(getattr(plan, "limits_json", None), {})
        touched = False
        # ── Free: one theme, no enquiry form, no email, single user ────────
        if plan.code == "free":
            if int(limits.get("themes_available") or 0) == 0:
                limits["themes_available"] = 1
                touched = True
            if int(limits.get("staff_seats") or 0) != 1:
                limits["staff_seats"] = 1
                touched = True
            if int(limits.get("custom_domains") or 0) != 0:
                limits["custom_domains"] = 0
                touched = True
            for flag in ("theme_editor",):
                if not limits.get(flag):
                    limits[flag] = True
                    touched = True
            for flag in ("inquiry_dashboard", "email_send", "email_automation",
                         "team_roles", "theme_reports"):
                if limits.get(flag):
                    limits[flag] = False
                    touched = True
            if P.normalize_modules(getattr(plan, "modules_json", None)) in (legacy_free_modules, {}):
                plan.modules_json = P.dump_modules(base_modules)
                touched = True
        # ── Starter: 5 themes, one domain, email on, still single user ─────
        if plan.code == "starter":
            if int(limits.get("themes_available") or 0) == 0:
                limits["themes_available"] = 5
                touched = True
            if int(limits.get("staff_seats") or 0) != 1:
                limits["staff_seats"] = 1
                touched = True
            for flag in ("email_send", "theme_editor", "setup_support", "inquiry_dashboard"):
                if not limits.get(flag):
                    limits[flag] = True
                    touched = True
            for flag in ("team_roles", "theme_reports", "email_automation"):
                if limits.get(flag):
                    limits[flag] = False
                    touched = True
        # ── Growth: every theme, report + marketing + team roles ──────────
        if plan.code == "growth":
            if int(limits.get("themes_available") or 0) != 0:
                limits["themes_available"] = 0
                touched = True
            if int(limits.get("staff_seats") or 0) == 3:
                limits["staff_seats"] = 10
                touched = True
            for flag in ("email_send", "email_automation", "email_scheduler",
                         "team_roles", "theme_reports", "theme_editor",
                         "site_editor", "ai_studio", "inquiry_dashboard"):
                if not limits.get(flag):
                    limits[flag] = True
                    touched = True
        # ── Custom: every capability on ──────────────────────────────────
        if plan.code == "custom":
            for flag in P.FEATURE_KEYS:
                if not limits.get(flag):
                    limits[flag] = True
                    touched = True
        if touched:
            plan.limits_json = P.dump_limits(P.normalize_limits(limits))
            changed += 1
        # Starter used to be pinned to the four base modules; the paid tiers now
        # include their category's ERP modules, so the empty document means
        # "use the category bundle".
        if plan.code == "starter" and P.normalize_modules(getattr(plan, "modules_json", None)) in (base_modules, legacy_free_modules):
            plan.modules_json = "{}"
            changed += 1

    if changed:
        db.commit()
    return changed


def next_cycle_window(cycle: str, anchor: Any = None) -> Dict[str, str]:
    """Start/end dates for the next billing period of a cycle."""
    start = parse_date(anchor, date.today()) or date.today()
    months = cycle_months(cycle) or 1
    end = add_months(start, months) - timedelta(days=1)
    return {"period_start": start.isoformat(), "period_end": end.isoformat()}
