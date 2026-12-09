"""SaaS payment gateway — provider-agnostic scaffold.

Deliberately inert by default: with `PAYMENT_PROVIDER=none` (the shipped default)
`provider_configured()` is false, every checkout call answers
`payments_disabled`, and the UI keeps offering the sales enquiry form instead.

To go live, set `PAYMENT_PROVIDER=razorpay` plus the three Razorpay secrets and
restart. Nothing else in the app has to change: the pricing CTA reads
`/billing/payment-config`, the checkout route starts returning a URL, and the
webhook activates the plan through `activate_paid_plan()` — the same path an
admin would use by hand.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
from datetime import date, timedelta
from typing import Any, Dict, Optional

from app.core import billing as B
from sqlalchemy.orm import Session

log = logging.getLogger("eduvault.payments")

PROVIDERS = ("none", "razorpay")


def _settings():
    from app.core.config import get_settings

    return get_settings()


def provider() -> str:
    name = (getattr(_settings(), "PAYMENT_PROVIDER", "") or "none").strip().lower()
    return name if name in PROVIDERS else "none"


def provider_configured() -> bool:
    """True only when a provider is selected *and* its secrets are present."""
    name = provider()
    if name == "razorpay":
        cfg = _settings()
        return bool(
            getattr(cfg, "RAZORPAY_KEY_ID", "")
            and getattr(cfg, "RAZORPAY_KEY_SECRET", "")
            and getattr(cfg, "RAZORPAY_WEBHOOK_SECRET", "")
        )
    return False


def config_out() -> Dict[str, Any]:
    """Public (non-secret) payment state for the pricing / upgrade UI."""
    cfg = _settings()
    return {
        "provider": provider(),
        "configured": provider_configured(),
        "public_key": (getattr(cfg, "RAZORPAY_KEY_ID", "") or "") if provider() == "razorpay" else "",
        "currency": "INR",
        "code": "" if provider_configured() else "payments_disabled",
    }


def create_checkout(db: Session, school_id: int, plan_code: str) -> Dict[str, Any]:
    """Start a checkout for one tenant + plan.

    Returns a provider payload the frontend can open. With payments disabled this
    is a plain refusal — the caller is expected to fall back to the enquiry form.
    """
    if not provider_configured():
        return {"configured": False, "code": "payments_disabled", "provider": provider()}

    from app.models.models import BillingPlan

    plan = (
        db.query(BillingPlan)
        .filter(BillingPlan.code == (plan_code or "").strip().lower(), BillingPlan.is_active.is_(True))
        .first()
    )
    if plan is None:
        return {"configured": True, "code": "plan_not_found", "provider": provider()}
    if bool(getattr(plan, "custom_price", False)) or int(plan.price_minor or 0) <= 0:
        return {"configured": True, "code": "contact_sales", "provider": provider()}

    cfg = _settings()
    # A plan change is charged at its quoted total (proration already applied),
    # never at the list price. A plain purchase quotes the plan's own price.
    from app.core import plan_changes as PC

    priced = PC.quote(db, int(school_id), plan.id)
    amount = int(priced.get("total_minor") or 0) if priced.get("ok") else 0
    if amount <= 0:
        amount = max(100, int(plan.price_minor or 0))
    change_id = ""
    if priced.get("ok") and priced.get("prorated") and priced.get("is_charge"):
        created = PC.create_change(db, int(school_id), plan.id, source="client", status="awaiting_payment")
        if created.get("id"):
            change_id = str(created["id"])
    # Razorpay runs on its own hosted checkout page, so the backend only has to
    # hand over the public key + amount and let the browser collect the payment.
    return {
        "configured": True,
        "code": "ok",
        "provider": "razorpay",
        "key_id": getattr(cfg, "RAZORPAY_KEY_ID", ""),
        "amount_minor": amount,
        "currency": plan.currency or "INR",
        "plan_code": plan.code,
        "plan_name": plan.name,
        "school_id": int(school_id),
        "reference": f"{school_id}:{plan.code}" + (f":{change_id}" if change_id else ""),
        "change_id": change_id or None,
        "quote": priced if priced.get("ok") else None,
    }


def verify_webhook(provider_name: str, body: bytes, signature: str) -> bool:
    """Constant-time signature check for a gateway callback."""
    if not provider_configured():
        return False
    cfg = _settings()
    if (provider_name or "").strip().lower() != "razorpay":
        return False
    secret = (getattr(cfg, "RAZORPAY_WEBHOOK_SECRET", "") or "").encode()
    if not secret or not signature:
        return False
    expected = hmac.new(secret, body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def activate_paid_plan(
    db: Session,
    school_id: int,
    plan_code: str,
    *,
    provider_ref: str = "",
    days: Optional[int] = None,
    amount_minor: Optional[int] = None,
    change_id: Optional[int] = None,
) -> Dict[str, Any]:
    """Move a tenant onto a paid plan after a successful payment.

    One place, one audit trail: the subscription row is upserted, the modules are
    re-applied with `revoke=True` (so a downgrade really downgrades), and the
    cycle dates are stamped. Safe to call twice for the same payment reference —
    the second call simply re-stamps the same tier.

    When the payment belongs to a prorated plan change, that change is applied
    instead of granting a fresh full period: the change already holds the agreed
    price, the credit and the anchor. `days` is only honoured for a plain
    purchase, and even then defaults to the plan's own cycle length.
    """
    from app.core import plans as P
    from app.models.models import BillingPlan, ClientSubscription

    if change_id:
        from app.core import plan_changes as PC

        change = PC.open_change(db, int(school_id), int(change_id))
        if change is not None:
            if (change.status or "") in PC.FINAL_STATUSES and change.status != "applied":
                return {"ok": False, "reason": "change_cancelled"}
            result = PC.apply_change(db, change, source="webhook", reference=provider_ref)
            if result.get("ok"):
                return {"ok": True, "plan": change.to_plan_code, "renews_on": change.renewal_on, "change_id": change.id}
            return {"ok": False, "reason": result.get("reason") or "change_failed"}

    plan = (
        db.query(BillingPlan)
        .filter(BillingPlan.code == (plan_code or "").strip().lower(), BillingPlan.is_active.is_(True))
        .first()
    )
    if plan is None:
        return {"ok": False, "reason": "plan_not_found"}

    today = date.today()
    # Cycle length is data: a yearly plan buys twelve months, not "30 days".
    cycle = (plan.billing_cycle or "monthly")
    months = B.cycle_months(cycle)
    if days is not None and int(days) > 0 and months <= 0:
        renews = today + timedelta(days=int(days))
    elif months > 0:
        renews = B.add_months(today, months)
    else:
        renews = today + timedelta(days=int(days or 30))  # one-time / legacy rows
    sub = (
        db.query(ClientSubscription)
        .filter(ClientSubscription.school_id == int(school_id))
        .first()
    )
    if sub is None:
        sub = ClientSubscription(school_id=int(school_id), started_on=today.isoformat())
        db.add(sub)
    sub.plan_id = plan.id
    sub.plan_name = plan.name
    sub.status = "active"
    sub.billing_cycle = cycle
    sub.price_minor = int(plan.price_minor or 0)
    sub.currency = plan.currency or "INR"
    sub.started_on = today.isoformat()
    sub.renews_on = renews.isoformat()
    sub.trial_ends_on = ""
    sub.limits_json = "{}"
    db.commit()

    # The client's order receipt. Keyed by the gateway payment id, so a retried
    # webhook updates nothing and duplicates nothing.
    try:
        from app.core.orders import record_plan_order

        record_plan_order(
            db,
            int(school_id),
            plan=plan,
            status="active",
            source="payment",
            reference=provider_ref or None,
            started_on=today.isoformat(),
            renews_on=renews.isoformat(),
            price_minor=int(amount_minor) if amount_minor is not None else None,
            cycle=cycle,
            change_type="renewal",
        )
    except Exception:  # noqa: BLE001 - a paid upgrade must not fail on history
        db.rollback()
        log.debug("payment order write skipped")

    P.apply_plan_entitlements(db, int(school_id), revoke=True)
    try:
        from app.core.audit import write_audit

        write_audit(
            db,
            "billing.payment.activated",
            school_id=int(school_id),
            target=f"plan:{plan.code}",
            meta={"provider": provider(), "ref": (provider_ref or "")[:120]},
        )
    except Exception:  # noqa: BLE001 - audit must never undo a paid upgrade
        log.debug("payment audit write skipped")

    return {"ok": True, "plan": plan.code, "renews_on": renews.isoformat()}


def decode_reference(reference: str) -> Optional[Dict[str, str]]:
    """Split `"<school_id>:<plan_code>[:<change_id>]"`.

    The optional third segment is the prorated plan change the checkout was
    started for; older two-part references (and plain purchases) still parse.
    """
    raw = (reference or "").strip()
    if ":" not in raw:
        return None
    parts = raw.split(":")
    head, tail = parts[0], parts[1]
    if not head.isdigit() or not tail:
        return None
    change_id = parts[2].strip() if len(parts) > 2 else ""
    return {
        "school_id": head,
        "plan_code": tail,
        "change_id": change_id if change_id.isdigit() else "",
    }


def b64(value: str) -> str:
    return base64.b64encode(value.encode()).decode()


def parse_event(body: bytes) -> Dict[str, Any]:
    try:
        data = json.loads(body.decode("utf-8") or "{}")
    except (ValueError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}
