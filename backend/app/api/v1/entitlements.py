"""Entitlement control plane.

Plan enforcement used to be scattered inside `api/v1/billing.py` next to invoices
and payments: one file owned money *and* quotas, so quota bugs needed billing
context. These routes move here, unchanged in path, and the enforcement helpers
(`core/plans.consume`, `require_entitlement`) stay the only authority.
"""

from __future__ import annotations

import json
from typing import Any, Dict, Optional

from app.core import plans as P
from app.core.audit import write_audit
from app.core.auth import get_school_actor, require_admin_perm
from app.db.database import get_db
from app.models.models import ClientSubscription, School, WebsiteTheme
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(tags=["entitlements"])

MANAGE_BILLING = require_admin_perm("manage_billing")


def _audit(db: Session, action: str, request: Request, actor: dict, **kwargs: Any) -> None:
    user = actor.get("user") if isinstance(actor, dict) else None
    write_audit(
        db,
        action,
        actor_user_id=getattr(user, "id", None),
        ip=(request.client.host if request and request.client else "")[:60],
        **kwargs,
    )


def _school_or_404(db: Session, school_id: int) -> School:
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client not found.")
    return school


def _subscription(db: Session, school_id: int) -> Optional[ClientSubscription]:
    return db.query(ClientSubscription).filter(ClientSubscription.school_id == int(school_id)).first()


def _entitlement_payload(db: Session, school: School) -> Dict[str, Any]:
    category = (school.business_category or "school").strip().lower()
    theme_rows = (
        db.query(WebsiteTheme)
        .filter(WebsiteTheme.is_active.is_(True))
        .order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc())
        .all()
    )
    data = P.entitlements_out(db, school.id, category, theme_rows)
    data["category"] = category
    data["school"] = {"id": school.id, "name": school.school_name, "email": school.email}
    return data


@router.get("/admin/billing/clients/{school_id}/entitlements")
def client_entitlements(school_id: int, db: Session = Depends(get_db), _: dict = Depends(MANAGE_BILLING)):
    """Effective plan limits, this month's usage and the unlocked themes."""
    return _entitlement_payload(db, _school_or_404(db, school_id))


@router.get("/admin/clients/{school_id}/entitlements")
def client_entitlements_alias(school_id: int, db: Session = Depends(get_db), _: dict = Depends(MANAGE_BILLING)):
    """Same payload under the Client Control namespace (one call per panel)."""
    school = _school_or_404(db, school_id)
    data = _entitlement_payload(db, school)
    limits, meta = P.resolve_limits(db, school.id)
    data["quotas"] = {
        "ai_build": P.quota_snapshot(db, school.id, "ai_build"),
        "theme_edit": P.quota_snapshot(db, school.id, "theme_edit"),
    }
    data["plan_assigned"] = bool(meta.get("assigned", True))
    data["limits"] = limits
    return data


@router.post("/admin/billing/clients/{school_id}/entitlements/reset")
def reset_client_usage(
    school_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(MANAGE_BILLING),
):
    """Clear this month's meters (theme edits / AI builds) for one client."""
    school = _school_or_404(db, school_id)
    removed = P.reset_usage(db, school.id)
    db.commit()
    _audit(db, "billing.entitlements.usage_reset", request, actor, school_id=school.id, target=school.school_name)
    return {"message": "Usage reset for this month.", "cleared": removed}


@router.post("/admin/billing/clients/{school_id}/entitlements/unlock-theme")
def unlock_client_theme(
    school_id: int,
    body: Dict[str, Any],
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(MANAGE_BILLING),
):
    """Grant one extra theme edit this month without changing the plan."""
    school = _school_or_404(db, school_id)
    theme_key = str((body or {}).get("theme_key") or "").strip().lower()
    if not theme_key:
        raise HTTPException(status_code=400, detail="theme_key is required.")
    P.record_theme_edit(db, school.id, theme_key)
    sub = _subscription(db, school_id)
    limits, _meta = P.resolve_limits(db, school.id)
    cap = int(limits.get("theme_edits_per_month") or 0)
    # Raise the negotiated cap so the grant sticks for the rest of the month.
    # Stored as a delta: writing the whole resolved map would freeze this client
    # on today's plan forever (later catalogue edits would never reach it).
    if sub is not None and cap:
        # Stored as a delta: writing the whole resolved map would freeze this
        # client on today's plan forever (later catalogue edits would never reach it).
        limits["theme_edits_per_month"] = cap + 1
        sub.limits_json = json.dumps({"theme_edits_per_month": cap + 1})
    db.commit()
    _audit(
        db,
        "billing.entitlements.theme_unlocked",
        request,
        actor,
        school_id=school.id,
        target=school.school_name,
        meta={"theme": theme_key},
    )
    return {"message": f"Theme '{theme_key}' unlocked for this client.", "limits": limits}


@router.post("/admin/billing/clients/{school_id}/entitlements/apply-modules")
def apply_plan_modules(
    school_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(MANAGE_BILLING),
):
    """Enable the sidebar modules this client's plan includes (additive only)."""
    school = _school_or_404(db, school_id)
    result = P.apply_plan_entitlements(db, school.id)
    _audit(
        db,
        "billing.entitlements.modules_applied",
        request,
        actor,
        school_id=school.id,
        target=school.school_name,
        meta=result,
    )
    return {"message": "Plan modules applied.", **result}


@router.post("/admin/billing/clients/{school_id}/entitlements/grant-ai")
def grant_ai_credits(
    school_id: int,
    body: Dict[str, Any],
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(MANAGE_BILLING),
):
    """Add AI builds to this client's monthly cap (negotiated grant)."""
    school = _school_or_404(db, school_id)
    try:
        amount = int((body or {}).get("amount") or 0)
    except (TypeError, ValueError):
        amount = 0
    if amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be a positive integer.")
    sub = _subscription(db, school_id)
    if not sub:
        raise HTTPException(status_code=400, detail="Assign a plan before granting credits.")
    limits, _meta = P.resolve_limits(db, school.id)
    limits["ai_generations_per_month"] = int(limits.get("ai_generations_per_month") or 0) + amount
    sub.limits_json = P.dump_limits(limits)
    db.commit()
    _audit(
        db,
        "billing.entitlements.ai_granted",
        request,
        actor,
        school_id=school.id,
        target=school.school_name,
        meta={"amount": amount},
    )
    return {"message": f"{amount} AI builds granted.", "limits": limits}


class CurrencyIn(BaseModel):
    code: str = "INR"
    symbol: str = ""


@router.put("/admin/billing/currency")
def set_currency(
    body: CurrencyIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(MANAGE_BILLING),
):
    """Platform billing currency (defaults for new plans/invoices)."""
    from app.core import billing as B

    code = (body.code or "INR").strip().upper()[:8]
    settings = B.save_billing_settings(
        db,
        {"currency": code, **({"currency_symbol": body.symbol.strip()[:8]} if body.symbol else {})},
        "platform",
    )
    _audit(db, "billing.currency.updated", request, actor, target="billing", meta={"currency": code})
    return {"settings": settings}


@router.get("/billing/me/quota")
def my_quota(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)):
    """Tenant-facing meters, used by the client dashboard to hide/annotate actions."""
    school = actor["school"]
    if getattr(school, "role", "") == "super_admin":
        return {"assigned": True, "quotas": {}}
    return {
        "assigned": bool(P.resolve_limits(db, school.id)[1].get("assigned", True)),
        "quotas": {
            "ai_build": P.quota_snapshot(db, school.id, "ai_build"),
            "theme_edit": P.quota_snapshot(db, school.id, "theme_edit"),
        },
        "limits": P.resolve_limits(db, school.id)[0],
    }
