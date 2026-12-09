"""The "My Orders" ledger: one append-only row per plan a client received.

`client_subscriptions` holds the live plan and is overwritten on every change, so
on its own it cannot answer "what have I bought?". This module writes the history
instead of a second copy of the current state:

- `record_plan_order()` is called from the three places a plan is actually
  granted — free signup, a verified gateway payment, and an admin assignment.
- `backfill_client_orders()` seeds one row for tenants that subscribed before the
  ledger existed, so a demo client is never shown an empty history.

Nothing here is a security boundary: the endpoints filter by `school_id` and the
catalogue is read-only. Recording must never break an activation, so callers are
expected to treat a failure as non-fatal.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Any, Dict, List, Optional

from app.models.models import ClientOrder
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

SOURCES = ("signup", "payment", "admin", "backfill", "expiry")


def _plan_field(plan: Any, name: str, default: Any = "") -> Any:
    return getattr(plan, name, default) if plan is not None else default


def record_plan_order(
    db: Session,
    school_id: int,
    *,
    plan: Any,
    status: str = "active",
    source: str = "admin",
    reference: Optional[str] = None,
    started_on: str = "",
    renews_on: str = "",
    price_minor: Optional[int] = None,
    cycle: Optional[str] = None,
    change_type: str = "",
    from_plan_code: str = "",
    credit_minor: int = 0,
    amount_due_minor: Optional[int] = None,
    plan_change_id: Optional[int] = None,
) -> Optional[ClientOrder]:
    """Append one order for a plan the tenant has just been granted.

    Idempotent per gateway reference: a webhook retried with the same payment id
    returns the existing row instead of duplicating the sale. `reference` is
    stored as NULL when absent, because SQL NULL never collides in the unique
    constraint — free signups and admin changes may legitimately repeat.
    """
    if int(school_id or 0) <= 0:
        return None

    ref = (reference or "").strip()[:120] or None
    if ref:
        existing = (
            db.query(ClientOrder)
            .filter(ClientOrder.school_id == int(school_id), ClientOrder.reference == ref)
            .first()
        )
        if existing is not None:
            return existing

    price = int(price_minor) if price_minor is not None else int(_plan_field(plan, "price_minor", 0) or 0)
    row = ClientOrder(
        school_id=int(school_id),
        plan_id=getattr(plan, "id", None),
        plan_code=(_plan_field(plan, "code", "") or "").strip().lower()[:40],
        plan_name=(_plan_field(plan, "name", "") or "")[:120],
        billing_cycle=(cycle or _plan_field(plan, "billing_cycle", "monthly") or "monthly")[:20],
        price_minor=price,
        currency=(_plan_field(plan, "currency", "INR") or "INR")[:8],
        status=(status or "active")[:20],
        source=(source if source in SOURCES else "admin")[:16],
        reference=ref,
        started_on=(started_on or date.today().isoformat())[:10],
        renews_on=(renews_on or "")[:10],
        change_type=(change_type or "")[:20],
        from_plan_code=(from_plan_code or "").strip().lower()[:40],
        credit_minor=max(0, int(credit_minor or 0)),
        amount_due_minor=max(0, int(amount_due_minor if amount_due_minor is not None else price)),
        plan_change_id=int(plan_change_id) if plan_change_id else None,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def order_no(row: ClientOrder) -> str:
    """Stable human reference: ORD-000123. Derived, never stored."""
    return f"ORD-{int(row.id or 0):06d}"


def order_out(row: ClientOrder) -> Dict[str, Any]:
    from app.core import billing as B

    price_minor = int(row.price_minor or 0)
    return {
        "id": int(row.id),
        "order_no": order_no(row),
        "school_id": int(row.school_id),
        "plan_id": row.plan_id,
        "plan_code": row.plan_code or "",
        "plan_name": row.plan_name or "",
        "billing_cycle": row.billing_cycle or "monthly",
        "billing_cycle_label": B.cycle_label(row.billing_cycle or "monthly"),
        "price_minor": price_minor,
        "price": round(price_minor / 100, 2),
        "currency": row.currency or "INR",
        "is_free": price_minor <= 0,
        "status": row.status or "active",
        "source": row.source or "admin",
        "reference": row.reference or "",
        "started_on": row.started_on or "",
        "renews_on": row.renews_on or "",
        "change_type": row.change_type or "",
        "from_plan_code": row.from_plan_code or "",
        "credit_minor": int(row.credit_minor or 0),
        "credit": round(int(row.credit_minor or 0) / 100, 2),
        "amount_due_minor": int(row.amount_due_minor or 0),
        "amount_due": round(int(row.amount_due_minor or 0) / 100, 2),
        "plan_change_id": row.plan_change_id,
        "created_at": row.created_at.isoformat() if row.created_at else "",
    }


def client_orders(db: Session, school_id: int, limit: int = 100) -> List[ClientOrder]:
    """Newest first, always tenant-filtered by the caller's school id."""
    return (
        db.query(ClientOrder)
        .filter(ClientOrder.school_id == int(school_id))
        .order_by(ClientOrder.created_at.desc(), ClientOrder.id.desc())
        .limit(max(1, min(int(limit or 100), 500)))
        .all()
    )


def backfill_client_orders(db: Session) -> int:
    """Give legacy subscriptions a first order row. Idempotent, best-effort.

    A tenant that already has any order is skipped, so re-running on every boot
    cannot duplicate history. An unassigned subscription (no plan) is skipped too:
    it is not a purchase.
    """
    from app.models.models import BillingPlan, ClientSubscription

    created = 0
    try:
        subs = db.query(ClientSubscription).all()
    except Exception as exc:  # noqa: BLE001 - a missing table must not stop boot
        log.warning("client orders backfill skipped: %s", exc)
        return 0

    for sub in subs:
        if not sub.plan_id and not (sub.plan_name or "").strip():
            continue
        has_any = db.query(ClientOrder.id).filter(ClientOrder.school_id == sub.school_id).first()
        if has_any:
            continue
        plan = (
            db.query(BillingPlan).filter(BillingPlan.id == sub.plan_id).first()
            if sub.plan_id
            else None
        )
        snapshot = plan or type(
            "PlanSnapshot",
            (),
            {
                "id": sub.plan_id,
                "code": (sub.plan_name or "").strip().lower(),
                "name": sub.plan_name or "",
                "billing_cycle": sub.billing_cycle or "monthly",
                "price_minor": int(sub.price_minor or 0),
                "currency": sub.currency or "INR",
            },
        )()
        db.add(
            ClientOrder(
                school_id=int(sub.school_id),
                plan_id=getattr(snapshot, "id", None),
                plan_code=(getattr(snapshot, "code", "") or "").strip().lower()[:40],
                plan_name=(getattr(snapshot, "name", "") or "")[:120],
                billing_cycle=(getattr(snapshot, "billing_cycle", "monthly") or "monthly")[:20],
                price_minor=int(getattr(snapshot, "price_minor", 0) or 0),
                currency=(getattr(snapshot, "currency", "INR") or "INR")[:8],
                status=(sub.status or "active")[:20],
                source="backfill",
                reference=None,
                started_on=(sub.started_on or "")[:10],
                renews_on=(sub.renews_on or "")[:10],
            )
        )
        created += 1

    if created:
        db.commit()
    return created
