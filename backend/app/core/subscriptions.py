"""Subscription lifecycle: what happens when a plan reaches its renewal date.

The industry rule this implements, and the reason it lives here instead of in a
cron script:

1. A plan is **active** until its anchor date (`renews_on`, else `trial_ends_on`,
   else one cycle after `started_on`).
2. Past the anchor the account is **past_due** — full access for a short grace
   window, because a card/bank delay must never cut a paying client's website
   mid-day. This is the same shape Stripe/Chargebee use.
3. Past the grace window the account is moved to the **Free** plan automatically.
   Nothing is deleted: the website, students and data stay, and the client can
   upgrade again. A downgrade is recorded in the order ledger and the audit log.

Everything is idempotent: the sweep runs on every scheduler tick, so a second run
must see "already downgraded" and do nothing. Free plans are never time-boxed.
"""

from __future__ import annotations

import logging
import os
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional

from app.core import billing as B
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

# Days of full access after the anchor date before the downgrade lands.
GRACE_DAYS = max(0, int(os.getenv("PLAN_GRACE_DAYS", "7") or 7))

# A 60s scheduler tick must not sweep the whole table on every pass; a real
# downgrade only becomes due once a day, so a 15-minute floor is plenty.
SWEEP_MIN_SECONDS = 15 * 60
_LAST_SWEEP: Optional[datetime] = None

# Statuses that are allowed to expire. `cancelled`/`paused` were decided by a
# human and must not be silently rewritten; `none` has no plan to expire.
LIVE_STATUSES = ("active", "trial", "past_due")

STATE_NONE = "none"
STATE_FREE = "free"
STATE_CANCELLED = "cancelled"
STATE_ACTIVE = "active"
STATE_GRACE = "grace"
STATE_EXPIRED = "expired"


def anchor_date(sub, today: Optional[date] = None) -> Optional[date]:
    """The date this subscription's current access runs out.

    `renews_on` is the platform's own column and wins. A trial carries
    `trial_ends_on`. Legacy/manual rows may have neither, so one cycle from
    `started_on` is the honest fallback — never "today", which would expire a
    freshly assigned plan on the next sweep.
    """
    today = today or date.today()
    renews = B.parse_date(getattr(sub, "renews_on", ""))
    if renews:
        return renews
    trial = B.parse_date(getattr(sub, "trial_ends_on", ""))
    if trial:
        return trial
    started = B.parse_date(getattr(sub, "started_on", ""))
    if not started:
        return None
    months = B.cycle_months(getattr(sub, "billing_cycle", "monthly"))
    if months <= 0:
        return None  # one-time plan: access does not lapse
    return B.parse_date(B.next_renewal(started, getattr(sub, "billing_cycle", "monthly")))


def _is_free_plan(sub) -> bool:
    """A zero-priced, non-trial plan is the free tier: it never expires."""
    if (getattr(sub, "status", "") or "").lower() == "trial":
        return False
    if (getattr(sub, "plan_name", "") or "").strip().lower() in ("free", "free trial", "free plan"):
        return True
    return int(getattr(sub, "price_minor", 0) or 0) <= 0 and not (getattr(sub, "trial_ends_on", "") or "")


def expiry_state(sub, today: Optional[date] = None) -> Dict[str, Any]:
    """Read-only view of where one subscription sits in its lifecycle."""
    today = today or date.today()
    status = (getattr(sub, "status", "") or "active").lower()
    anchor = anchor_date(sub, today)
    grace_ends = (anchor + timedelta(days=GRACE_DAYS)) if anchor else None

    def pack(state: str) -> Dict[str, Any]:
        return {
            "state": state,
            "anchor": anchor.isoformat() if anchor else "",
            "grace_days": GRACE_DAYS,
            "grace_ends_on": grace_ends.isoformat() if grace_ends else "",
            "days_left": (anchor - today).days if anchor else None,
            "days_into_grace": (today - anchor).days if anchor else None,
        }

    if sub is None or not (getattr(sub, "plan_name", "") or "").strip() and not getattr(sub, "plan_id", None):
        return pack(STATE_NONE)
    if status in ("cancelled", "paused"):
        return pack(STATE_CANCELLED)
    if status not in LIVE_STATUSES:
        return pack(STATE_NONE)
    if _is_free_plan(sub):
        return pack(STATE_FREE)
    if anchor is None:
        return pack(STATE_ACTIVE)
    if today <= anchor:
        return pack(STATE_ACTIVE)
    if today <= grace_ends:
        return pack(STATE_GRACE)
    return pack(STATE_EXPIRED)


def downgrade_to_free(db: Session, sub, *, reason: str = "expired", notify: bool = True) -> Dict[str, Any]:
    """Move one tenant onto the Free plan, keeping every byte of their data.

    Idempotent: a subscription already on the free tier is left alone, and the
    last order row is checked so a repeated sweep cannot append a second
    "expired" order even when the ledger has no gateway reference to dedupe on.
    """
    from app.core import orders as O
    from app.core import plans as P
    from app.models.models import ClientOrder

    if sub is None:
        return {"changed": False, "reason": "no_subscription"}
    if _is_free_plan(sub):
        return {"changed": False, "reason": "already_free"}

    free_plan = P._ensure_entry_plan_row(db)
    if free_plan is None:
        return {"changed": False, "reason": "no_entry_plan"}

    school_id = int(sub.school_id)
    from_plan = (sub.plan_name or "").strip()
    from_code = (sub.plan_name or "").strip().lower()

    last = (
        db.query(ClientOrder)
        .filter(ClientOrder.school_id == school_id)
        .order_by(ClientOrder.id.desc())
        .first()
    )
    if last is not None and (last.source or "") == "expiry" and (last.plan_code or "") == (
        free_plan.code or ""
    ).lower():
        return {"changed": False, "reason": "already_recorded"}

    today = date.today()
    sub.plan_id = free_plan.id
    sub.plan_name = free_plan.name
    sub.price_minor = 0
    sub.currency = free_plan.currency or "INR"
    sub.billing_cycle = free_plan.billing_cycle or "monthly"
    sub.status = "active"
    sub.started_on = today.isoformat()
    sub.renews_on = ""
    sub.trial_ends_on = ""
    sub.auto_renew = False
    sub.discount_percent = 0
    # An admin's negotiated overrides belonged to the paid tier; keeping them
    # would hand a lapsed client features the free plan does not sell.
    sub.limits_json = "{}"
    db.commit()
    db.refresh(sub)

    try:
        O.record_plan_order(
            db,
            school_id,
            plan=free_plan,
            status="active",
            source="expiry",
            started_on=today.isoformat(),
            price_minor=0,
        )
    except Exception:  # noqa: BLE001 - history must not undo the downgrade
        db.rollback()
        log.debug("expiry order write skipped for school %s", school_id)

    try:
        P.apply_plan_entitlements(db, school_id, revoke=True)
    except Exception:  # noqa: BLE001
        db.rollback()
        log.warning("could not revoke modules after expiry for school %s", school_id, exc_info=True)

    try:
        from app.core.audit import write_audit

        write_audit(
            db,
            "billing.subscription.expired",
            school_id=school_id,
            target=f"plan:{from_code or from_plan}",
            meta={"from_plan": from_plan, "to_plan": free_plan.name, "reason": reason},
        )
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()

    if notify:
        _notify_downgrade(db, school_id, from_plan, free_plan.name)

    return {
        "changed": True,
        "from_plan": from_plan,
        "to_plan": free_plan.name,
        "reason": reason,
    }


def _notify_downgrade(db: Session, school_id: int, from_plan: str, to_plan: str) -> None:
    """One email to the client. Best-effort — a mail hiccup never undoes access."""
    try:
        from app.core.mailer import is_configured as mailer_ready
        from app.core.mailer import send_email
        from app.models.models import School

        if not mailer_ready():
            return
        school = db.query(School).filter(School.id == int(school_id)).first()
        if school is None or not (school.email or "").strip():
            return
        subject = "Your plan has moved to Free"
        text = (
            f"Hi {(school.principal_name or school.school_name or 'there')},\n\n"
            f"Your {from_plan or 'paid'} plan reached its renewal date and was not renewed, "
            f"so the account is now on the {to_plan} plan.\n\n"
            "Nothing has been deleted: your website, pages and data are all still there. "
            "Upgrade again from My Orders whenever you are ready and everything switches back on.\n\n"
            "If this is a mistake or you need more time, reply to this email and our team will help.\n"
        )
        send_email(school.email, subject, text)
    except Exception:  # noqa: BLE001 - notifications are not a security boundary
        log.debug("expiry email skipped for school %s", school_id)


def sync_subscription(
    db: Session,
    sub,
    *,
    today: Optional[date] = None,
    notify: bool = True,
) -> Dict[str, Any]:
    """Bring one subscription up to date with today's date.

    Inside the grace window the status becomes `past_due` (the UI explains that
    access survives), and past it the downgrade runs. Returns what changed so a
    caller can report it.
    """
    if sub is None:
        return {"changed": False, "state": STATE_NONE}
    today = today or date.today()

    # A scheduled plan change wins over the expiry fallback: the client chose to
    # move tiers, so land that first and re-evaluate the new row.
    try:
        from app.core import plan_changes as PC

        change = PC.pending_change(db, int(sub.school_id))
        if change is not None and (change.effective_on or "") <= today.isoformat():
            PC.apply_change(db, change, source="job")
            db.refresh(sub)
    except Exception:  # noqa: BLE001 - the expiry path must still run
        db.rollback()

    info = expiry_state(sub, today)
    state = info["state"]

    if state == STATE_GRACE:
        if (sub.status or "").lower() != "past_due":
            sub.status = "past_due"
            db.commit()
            return {"changed": True, "state": state, "status": "past_due", **info}
        return {"changed": False, "state": state, **info}

    if state == STATE_EXPIRED:
        result = downgrade_to_free(db, sub, reason="expired", notify=notify)
        return {"changed": bool(result.get("changed")), "state": STATE_FREE if result.get("changed") else state, **result}

    if state == STATE_ACTIVE and (sub.status or "").lower() == "past_due":
        # A renewal/assignment landed: leave the grace state behind.
        sub.status = "active"
        db.commit()
        return {"changed": True, "state": state, "status": "active", **info}

    return {"changed": False, "state": state, **info}


def ensure_current(db: Session, school_id: int, *, notify: bool = True) -> Dict[str, Any]:
    """Cheap per-tenant check for read paths (login, orders, entitlements)."""
    from app.models.models import ClientSubscription

    sub = (
        db.query(ClientSubscription)
        .filter(ClientSubscription.school_id == int(school_id))
        .first()
    )
    if sub is None:
        return {"changed": False, "state": STATE_NONE}
    return sync_subscription(db, sub, notify=notify)


def sweep_expired(db: Session, *, today: Optional[date] = None, force: bool = False) -> Dict[str, Any]:
    """Run the lifecycle for every live subscription. Safe to call repeatedly.

    Rate-limited unless `force`, so the 60-second job tick does not re-read the
    whole table on every pass; a manual admin trigger passes `force=True`.
    """
    global _LAST_SWEEP
    now = datetime.now(timezone.utc)
    if not force and _LAST_SWEEP is not None:
        if (now - _LAST_SWEEP).total_seconds() < SWEEP_MIN_SECONDS:
            return {"skipped": "recent", "checked": 0, "downgraded": 0, "past_due": 0}
    _LAST_SWEEP = now

    from app.models.models import ClientSubscription

    rows = (
        db.query(ClientSubscription)
        .filter(ClientSubscription.status.in_(LIVE_STATUSES))
        .all()
    )
    downgraded = 0
    past_due = 0
    for sub in rows:
        try:
            result = sync_subscription(db, sub, today=today)
        except Exception:  # noqa: BLE001 - one bad row must not stop the sweep
            db.rollback()
            log.warning("plan expiry sync failed for school %s", sub.school_id, exc_info=True)
            continue
        if result.get("state") == STATE_FREE and result.get("changed"):
            downgraded += 1
        elif result.get("state") == STATE_GRACE and result.get("changed"):
            past_due += 1

    return {
        "checked": len(rows),
        "downgraded": downgraded,
        "past_due": past_due,
        "grace_days": GRACE_DAYS,
        "at": now.isoformat(),
    }
