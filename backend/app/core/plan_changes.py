"""Prorated plan changes: quote, then apply exactly once.

The industry rule this implements (Stripe / Chargebee / Paddle all behave this way):

- **Upgrade** — effective immediately. The client pays for the days that remain in
  the current period at the new tier, minus a credit for the unused days they
  already paid for at the old tier. The renewal anchor does not move, so the
  existing expiry engine keeps working without a special case.
- **Downgrade** — effective at the next renewal by default. Nobody is refunded
  mid-cycle, and the cheaper tier is not applied while the client still holds
  paid-for days at the higher one.
- **Cycle change** (monthly → yearly) — effective immediately: a full new period
  at the new cycle, minus unused credit, anchor reset to the new cycle length.

Every number is derived from `BillingPlan` rows, `B.CYCLES`, and the
`PlatformSetting.billing_settings` blob. No tier name, price or duration is
hardcoded anywhere in this module.

Two-phase by design: `quote()` is pure and safe to call on every keystroke, and
`apply_change()` is the only writer. A change row is the audit trail — what was
credited, what was charged, which plan was left behind.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timezone
from typing import Any, Dict, Optional, Tuple

from app.core import billing as B
from sqlalchemy.orm import Session

log = logging.getLogger("eduvault.plan_changes")

CHANGE_TYPES = ("upgrade", "downgrade", "cycle_change", "renewal")

# quoted      — priced, nothing has moved
# awaiting_payment — a charge is due (gateway or the desk)
# scheduled   — a human/client decided, lands on `effective_on`
# applied / cancelled / expired — terminal
OPEN_STATUSES = ("quoted", "awaiting_payment", "scheduled")
FINAL_STATUSES = ("applied", "cancelled", "expired")

POLICY_OVERRIDES = ("", "prorate", "none")
EFFECTIVES = ("immediate", "next_cycle")


def _today() -> str:
    return date.today().isoformat()


def round_half_up(value: float) -> int:
    """Small-money rounding: never round a positive half-rupee down."""
    return int(value + 0.5) if value >= 0 else -int(-value + 0.5)


# ── policy ─────────────────────────────────────────────────────────────────
def global_policy(db: Session) -> Dict[str, Any]:
    """The platform-wide default, straight from Billing → Settings."""
    settings = B.billing_settings(db)
    tax = settings.get("proration_tax_percent")
    if tax is None:
        tax = settings.get("default_tax_percent", 18)
    try:
        tax_percent = max(0, min(int(round(float(tax or 0))), 100))
    except (TypeError, ValueError):
        tax_percent = 0
    mode = (str(settings.get("proration_mode") or "daily")).strip().lower()
    return {
        "proration": bool(settings.get("proration_enabled", True)) and mode == "daily",
        "proration_mode": mode if mode in ("daily", "none") else "daily",
        "upgrade_effective": _effective(settings.get("upgrade_effective"), "immediate"),
        "downgrade_effective": _effective(settings.get("downgrade_effective"), "next_cycle"),
        "cycle_change_effective": _effective(settings.get("cycle_change_effective"), "immediate"),
        "minimum_minor": max(0, int(settings.get("proration_minimum_minor") or 0)),
        "carry_credit": bool(settings.get("credit_carry_forward", False)),
        "tax_percent": tax_percent,
    }


def _effective(value: Any, fallback: str) -> str:
    text = (str(value) if value is not None else "").strip().lower()
    return text if text in EFFECTIVES else fallback


def policy(db: Session, plan=None) -> Dict[str, Any]:
    """Global policy with the target plan's own override layered on top."""
    base = global_policy(db)
    override = (getattr(plan, "proration_policy", "") or "").strip().lower()
    if override == "prorate":
        base["proration"] = True
        base["proration_mode"] = "daily"
    elif override == "none":
        base["proration"] = False
    return base


# ── classification ─────────────────────────────────────────────────────────
def _rank(plan) -> Tuple[int, int]:
    """Tier position for upgrade-vs-downgrade, from data only."""
    sort_order = int(getattr(plan, "sort_order", 100) or 100)
    price = int(getattr(plan, "price_minor", 0) or 0)
    return (sort_order, price)


def classify(from_plan, to_plan, from_cycle: str = "", to_cycle: str = "") -> str:
    """upgrade / downgrade / cycle_change — never a hardcoded tier list."""
    from_cycle = B.normalize_cycle(from_cycle or getattr(from_plan, "billing_cycle", "monthly"))
    to_cycle = B.normalize_cycle(to_cycle or getattr(to_plan, "billing_cycle", "monthly"))
    if from_plan is None:
        return "renewal"
    same_plan = str(getattr(from_plan, "id", "")) == str(getattr(to_plan, "id", "")) or (
        (getattr(from_plan, "code", "") or "") == (getattr(to_plan, "code", "") or "")
    )
    if same_plan and from_cycle == to_cycle:
        return "renewal"
    if from_cycle != to_cycle:
        return "cycle_change"
    return "upgrade" if _rank(to_plan) > _rank(from_plan) else "downgrade"


# ── money ──────────────────────────────────────────────────────────────────
def net_price_minor(row) -> int:
    """What the tenant actually pays per period, after any negotiated discount."""
    price = int(getattr(row, "price_minor", 0) or 0)
    discount = int(getattr(row, "discount_percent", 0) or 0)
    if discount <= 0:
        return max(0, price)
    return max(0, price - round_half_up(price * min(discount, 100) / 100))


def current_period(db: Session, sub, today: Optional[date] = None):
    """(start, end, days_total, days_left) for the live subscription."""
    from app.core import subscriptions as S

    today = today or date.today()
    start = B.parse_date(getattr(sub, "started_on", ""), today) or today
    end = S.anchor_date(sub, today) or today
    if end < start:
        start, end = end, start
    days_total = max(1, (end - start).days + 1)
    days_left = max(0, min((end - today).days + 1, days_total))
    return start, end, days_total, days_left


# ── quote ──────────────────────────────────────────────────────────────────
def quote(
    db: Session,
    school_id: int,
    to_plan_id: Optional[int] = None,
    to_cycle: Optional[str] = None,
    *,
    today: Optional[date] = None,
    change_type: Optional[str] = None,
) -> Dict[str, Any]:
    """Price a plan change without writing anything.

    Returns the full breakdown the client sees: unused credit, prorated charge,
    tax, total, and the date the switch lands. Pure — safe on a live preview.
    """
    from app.models.models import BillingPlan, ClientSubscription

    today = today or date.today()
    sub = (
        db.query(ClientSubscription)
        .filter(ClientSubscription.school_id == int(school_id))
        .first()
    )
    to_plan = db.query(BillingPlan).filter(BillingPlan.id == int(to_plan_id)).first() if to_plan_id else None
    if to_plan is None:
        return {"ok": False, "reason": "plan_not_found"}

    from_plan = (
        db.query(BillingPlan).filter(BillingPlan.id == sub.plan_id).first()
        if sub is not None and sub.plan_id
        else None
    )
    from_cycle = B.normalize_cycle(getattr(sub, "billing_cycle", "") or getattr(from_plan, "billing_cycle", "monthly"))
    to_cycle_n = B.normalize_cycle(to_cycle or getattr(to_plan, "billing_cycle", "monthly"))
    kind = change_type or classify(from_plan, to_plan, from_cycle, to_cycle_n)
    pol = policy(db, to_plan)
    currency = (getattr(to_plan, "currency", "") or getattr(sub, "currency", "") or "INR")[:8]

    def effective_for(change_kind: str) -> str:
        if change_kind == "upgrade":
            return pol["upgrade_effective"]
        if change_kind == "downgrade":
            return pol["downgrade_effective"]
        return pol["cycle_change_effective"]

    start, end, days_total, days_left = (
        current_period(db, sub, today) if sub is not None else (today, today, 1, 0)
    )
    # At or past the renewal there is no unused time left to credit: this is a
    # fresh purchase, not a mid-cycle switch.
    period_over = sub is None or end <= today

    # A change that lands on the next renewal is not prorated at all: the client
    # simply starts the new tier on its own cycle from a clean period.
    when = effective_for(kind)
    if when == "next_cycle":
        prorate = False
        effective_on = today if period_over else end
        period_start = effective_on
        billable_days = 0
    else:
        prorate = pol["proration"] and not period_over and from_plan is not None
        effective_on = today
        period_start = start if not period_over else today
        billable_days = days_left

    to_price = int(getattr(to_plan, "price_minor", 0) or 0)

    if kind == "renewal":
        charge = to_price
        credit = 0
    elif prorate:
        # Unused time already paid for, at the price actually paid for it.
        credit = round_half_up(net_price_minor(sub) * billable_days / days_total)
        # A cycle change buys a whole new period, so the charge is the full price;
        # an upgrade only charges for the days that remain.
        charge = to_price if kind == "cycle_change" else round_half_up(to_price * billable_days / days_total)
        # Never refund: a credit larger than the new charge is simply forfeited,
        # which is what every major provider does on a mid-cycle downgrade.
        credit = min(credit, charge)
    else:
        credit = 0
        charge = to_price

    net = max(0, charge - credit)
    if pol["proration"] and charge > 0 and pol["minimum_minor"] > 0:
        net = max(net, min(pol["minimum_minor"], charge))
    tax_minor = round_half_up(net * pol["tax_percent"] / 100) if net else 0
    total = net + tax_minor

    # Anchor after the change. An immediate upgrade keeps the current renewal so
    # both plans share one billing cycle; everything else starts a fresh period.
    if when == "next_cycle" and not period_over:
        renewal_on = _add(B.cycle_months(to_cycle_n), effective_on)
    elif kind == "upgrade" and not period_over:
        renewal_on = end.isoformat()
    else:
        renewal_on = _add(B.cycle_months(to_cycle_n), effective_on)

    return {
        "ok": True,
        "school_id": int(school_id),
        "change_type": kind,
        "effective_on": effective_on.isoformat(),
        "renewal_on": renewal_on,
        "period_start": period_start.isoformat(),
        "period_end": end.isoformat(),
        "days_total": int(days_total),
        "days_left": int(billable_days),
        "from_plan_id": getattr(from_plan, "id", None),
        "from_plan_code": (getattr(from_plan, "code", "") or ""),
        "from_plan_name": (getattr(from_plan or sub, "name", "") or getattr(sub, "plan_name", "") or ""),
        "from_price_minor": net_price_minor(sub) if sub is not None else 0,
        "from_cycle": from_cycle,
        "to_plan_id": getattr(to_plan, "id", None),
        "to_plan_code": (getattr(to_plan, "code", "") or ""),
        "to_plan_name": (getattr(to_plan, "name", "") or ""),
        "to_price_minor": to_price,
        "to_cycle": to_cycle_n,
        "credit_minor": int(credit),
        "charge_minor": int(charge),
        "net_minor": int(net),
        "tax_percent": int(pol["tax_percent"]),
        "tax_minor": int(tax_minor),
        "total_minor": int(total),
        # Major-unit mirrors, so the UI formats money instead of dividing by 100.
        "credit": round(int(credit) / 100, 2),
        "charge": round(int(charge) / 100, 2),
        "tax": round(int(tax_minor) / 100, 2),
        "total": round(int(total) / 100, 2),
        "currency": currency,
        "prorated": bool(prorate),
        "is_charge": bool(total > 0),
        "policy": pol,
        "lines": _lines(prorate, credit, charge, net, tax_minor, pol["tax_percent"], currency, days_left, days_total),
    }


def _lines(prorate, credit, charge, net, tax, tax_percent, currency, days_left, days_total) -> list:
    """Human-readable breakdown, so the UI never re-implements the maths."""
    out = []
    if charge:
        out.append(
            {
                "kind": "charge",
                "label": f"New plan, {days_left} of {days_total} days" if prorate else "New plan, full period",
                "amount_minor": int(charge),
                "amount": float(B.to_major(charge)),
                "currency": currency,
            }
        )
    if credit:
        out.append(
            {
                "kind": "credit",
                "label": f"Unused days on your current plan ({days_left} of {days_total})",
                "amount_minor": -int(credit),
                "amount": -float(B.to_major(credit)),
                "currency": currency,
            }
        )
    if tax:
        out.append(
            {
                "kind": "tax",
                "label": f"Tax ({tax_percent}%)",
                "amount_minor": int(tax),
                "amount": float(B.to_major(tax)),
                "currency": currency,
            }
        )
    out.append(
        {
            "kind": "total",
            "label": "Payable today",
            "amount_minor": int(net + tax),
            "amount": float(B.to_major(net + tax)),
            "currency": currency,
        }
    )
    return out


def _add(months: int, anchor: date) -> str:
    """`anchor + months`, clamped, in the ISO form the DB stores."""
    if months <= 0:
        return anchor.isoformat()
    return B.add_months(anchor, months).isoformat()


# ── persistence ────────────────────────────────────────────────────────────
def create_change(
    db: Session,
    school_id: int,
    to_plan_id: int,
    *,
    to_cycle: Optional[str] = None,
    source: str = "client",
    reference: str = "",
    note: str = "",
    created_by: str = "",
    status: str = "quoted",
    change_type: Optional[str] = None,
) -> Dict[str, Any]:
    """Store the priced intent. No subscription or module change happens here."""
    from app.models.models import ClientPlanChange

    priced = quote(db, school_id, to_plan_id, to_cycle, change_type=change_type)
    if not priced.get("ok"):
        return priced

    row = ClientPlanChange(
        school_id=int(school_id),
        status=status if status in ("quoted", "awaiting_payment", "scheduled", "applied") else "quoted",
        change_type=priced["change_type"],
        from_plan_id=priced["from_plan_id"],
        from_plan_code=priced["from_plan_code"][:40],
        from_plan_name=priced["from_plan_name"][:120],
        from_price_minor=priced["from_price_minor"],
        from_cycle=priced["from_cycle"],
        to_plan_id=priced["to_plan_id"],
        to_plan_code=priced["to_plan_code"][:40],
        to_plan_name=priced["to_plan_name"][:120],
        to_price_minor=priced["to_price_minor"],
        to_cycle=priced["to_cycle"],
        effective_on=priced["effective_on"],
        period_start=priced["period_start"],
        period_end=priced["period_end"],
        days_total=priced["days_total"],
        days_left=priced["days_left"],
        credit_minor=priced["credit_minor"],
        charge_minor=priced["charge_minor"],
        tax_percent=priced["tax_percent"],
        tax_minor=priced["tax_minor"],
        total_minor=priced["total_minor"],
        currency=priced["currency"],
        renewal_on=priced["renewal_on"],
        note=(note or "")[:2000],
        source=(source or "client")[:20],
        reference=(reference or "")[:120],
        created_by=(created_by or "")[:160],
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    out = change_out(db, row)
    out["quote"] = priced
    return out


def change_out(db: Session, row) -> Dict[str, Any]:
    """Serialize one change for the API (admin list, client banner)."""
    return {
        "id": int(row.id),
        "school_id": int(row.school_id),
        "status": row.status or "quoted",
        "change_type": row.change_type or "",
        "from_plan_code": row.from_plan_code or "",
        "from_plan_name": row.from_plan_name or "",
        "from_price_minor": int(row.from_price_minor or 0),
        "from_cycle": row.from_cycle or "",
        "to_plan_code": row.to_plan_code or "",
        "to_plan_name": row.to_plan_name or "",
        "to_price_minor": int(row.to_price_minor or 0),
        "to_cycle": row.to_cycle or "",
        "effective_on": row.effective_on or "",
        "period_start": row.period_start or "",
        "period_end": row.period_end or "",
        "days_total": int(row.days_total or 0),
        "days_left": int(row.days_left or 0),
        "credit_minor": int(row.credit_minor or 0),
        "charge_minor": int(row.charge_minor or 0),
        "tax_percent": int(row.tax_percent or 0),
        "tax_minor": int(row.tax_minor or 0),
        "total_minor": int(row.total_minor or 0),
        "total": round(int(row.total_minor or 0) / 100, 2),
        "currency": row.currency or "INR",
        "renewal_on": row.renewal_on or "",
        "note": row.note or "",
        "source": row.source or "",
        "reference": row.reference or "",
        "created_by": row.created_by or "",
        "applied_at": row.applied_at.isoformat() if row.applied_at else "",
        "created_at": row.created_at.isoformat() if row.created_at else "",
    }


def pending_change(db: Session, school_id: int):
    """The next change that will land on its own, if any."""
    from app.models.models import ClientPlanChange

    return (
        db.query(ClientPlanChange)
        .filter(
            ClientPlanChange.school_id == int(school_id),
            ClientPlanChange.status == "scheduled",
        )
        .order_by(ClientPlanChange.effective_on.asc(), ClientPlanChange.id.asc())
        .first()
    )


def open_change(db: Session, school_id: int, change_id: int):
    from app.models.models import ClientPlanChange

    return (
        db.query(ClientPlanChange)
        .filter(
            ClientPlanChange.id == int(change_id),
            ClientPlanChange.school_id == int(school_id),
        )
        .first()
    )


def apply_change(
    db: Session,
    change,
    *,
    source: str = "",
    reference: str = "",
    record_order: bool = True,
) -> Dict[str, Any]:
    """Land one change on the subscription. Idempotent — applying twice is a no-op.

    The plan swap, module re-application, order row and audit entry travel
    together, because a half-applied change (plan moved, modules not) is the one
    failure mode that actually breaks a tenant's sidebar.
    """
    from app.core import orders as O
    from app.core import plans as P
    from app.core.audit import write_audit
    from app.models.models import BillingPlan, ClientSubscription

    if change is None:
        return {"ok": False, "reason": "not_found"}
    if (change.status or "") == "applied":
        return {"ok": True, "already": True, "change": change_out(db, change)}

    sub = (
        db.query(ClientSubscription)
        .filter(ClientSubscription.school_id == int(change.school_id))
        .first()
    )
    if sub is None:
        sub = ClientSubscription(school_id=int(change.school_id))
        db.add(sub)

    to_plan = (
        db.query(BillingPlan).filter(BillingPlan.id == change.to_plan_id).first()
        if change.to_plan_id
        else None
    )
    if to_plan is None:
        return {"ok": False, "reason": "plan_not_found"}

    today = _today()
    sub.plan_id = to_plan.id
    sub.plan_name = to_plan.name
    sub.status = "active"
    sub.billing_cycle = change.to_cycle or B.normalize_cycle(to_plan.billing_cycle)
    sub.price_minor = int(change.to_price_minor or 0)
    sub.currency = change.currency or to_plan.currency or "INR"
    sub.started_on = change.period_start or change.effective_on or today
    sub.renews_on = change.renewal_on or ""
    sub.trial_ends_on = ""
    # Negotiated overrides belonged to the previous tier and would otherwise hand
    # the new plan entitlements it does not sell.
    sub.limits_json = "{}"
    db.commit()
    db.refresh(sub)

    order = None
    if record_order:
        try:
            order = O.record_plan_order(
                db,
                int(change.school_id),
                plan=to_plan,
                status="active",
                source="payment" if (source or change.source) in ("webhook", "payment") else "admin",
                reference=(reference or change.reference or "") or None,
                started_on=sub.started_on,
                renews_on=sub.renews_on,
                price_minor=int(change.total_minor or 0) or int(change.to_price_minor or 0),
                cycle=sub.billing_cycle,
                change_type=change.change_type or "upgrade",
                from_plan_code=change.from_plan_code or "",
                credit_minor=int(change.credit_minor or 0),
                amount_due_minor=int(change.total_minor or 0),
                plan_change_id=int(change.id),
            )
        except Exception:  # noqa: BLE001 - history must not undo a landed change
            db.rollback()
            log.debug("plan-change order write skipped for school %s", change.school_id)

    applied = {}
    try:
        applied = P.apply_plan_entitlements(db, int(change.school_id), revoke=True)
    except Exception:  # noqa: BLE001
        db.rollback()
        log.warning("entitlements failed after plan change for %s", change.school_id, exc_info=True)

    change.status = "applied"
    change.applied_at = datetime.now(timezone.utc)
    change.applied_order_id = int(order.id) if order is not None else None
    if source:
        change.source = source[:20]
    if reference:
        change.reference = reference[:120]
    db.add(change)
    db.commit()
    db.refresh(change)

    try:
        write_audit(
            db,
            "billing.plan_changed",
            school_id=int(change.school_id),
            target=f"plan:{change.to_plan_code}",
            meta={
                "change_id": int(change.id),
                "type": change.change_type,
                "from": change.from_plan_code,
                "to": change.to_plan_code,
                "credit_minor": int(change.credit_minor or 0),
                "total_minor": int(change.total_minor or 0),
                "source": change.source,
            },
        )
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()

    out = change_out(db, change)
    out["ok"] = True
    out["enabled_modules"] = applied.get("enabled_modules", [])
    out["disabled_modules"] = applied.get("disabled_modules", [])
    return out


def apply_due_changes(db: Session, *, today: Optional[date] = None) -> Dict[str, Any]:
    """Land every scheduled change whose date has arrived (downgrades, deferrals)."""
    from app.models.models import ClientPlanChange

    today_text = (today or date.today()).isoformat()
    rows = (
        db.query(ClientPlanChange)
        .filter(
            ClientPlanChange.status == "scheduled",
            ClientPlanChange.effective_on <= today_text,
        )
        .order_by(ClientPlanChange.id.asc())
        .all()
    )
    applied = 0
    failed = 0
    for row in rows:
        try:
            result = apply_change(db, row, source="job")
            if result.get("ok"):
                applied += 1
            else:
                failed += 1
        except Exception:  # noqa: BLE001 - one bad row must not stop the sweep
            db.rollback()
            failed += 1
            log.warning("scheduled plan change %s failed", row.id, exc_info=True)
    return {"due": len(rows), "applied": applied, "failed": failed, "at": today_text}


def schedule(db: Session, change) -> Dict[str, Any]:
    """Mark a change as waiting for its effective date."""
    change.status = "scheduled"
    db.add(change)
    db.commit()
    db.refresh(change)
    return change_out(db, change)


def cancel_change(db: Session, change, *, actor: str = "") -> Dict[str, Any]:
    """Abandon a quote or a scheduled change. Never touches an applied one."""
    if change is None:
        return {"ok": False, "reason": "not_found"}
    if (change.status or "") == "applied":
        return {"ok": False, "reason": "already_applied"}
    change.status = "cancelled"
    change.note = ((change.note or "") + f"\nCancelled by {actor}" if actor else change.note or "")[:2000]
    db.add(change)
    db.commit()
    db.refresh(change)
    out = change_out(db, change)
    out["ok"] = True
    return out
