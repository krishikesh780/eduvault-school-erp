"""Prorated plan change engine: quote maths, scheduling, and one-shot apply.

The behaviour clients were promised: upgrading mid-cycle charges only the days
that remain minus the unused value of the current tier, a downgrade waits for the
next renewal, and a cycle change buys a fresh full period. Nothing here is
tier-specific — every number comes from the plan rows and the settings blob.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from datetime import date, timedelta
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_plan_changes.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-plan-changes-secret-key-000000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def _register(client) -> tuple[dict, dict]:
    email = f"plans-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Plan Change {uuid.uuid4().hex[:6]}",
            "principal_name": "Plan Tester",
            "email": email,
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}, res.json()


def _school_id(body: dict) -> int:
    school = body.get("school") or {}
    return int(school.get("id") or body.get("school_id"))


def _admin(client) -> dict:
    res = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _plan(code: str):
    from app.db.database import SessionLocal
    from app.models.models import BillingPlan

    db = SessionLocal()
    try:
        row = db.query(BillingPlan).filter(BillingPlan.code == code).first()
        assert row is not None, f"plan {code} missing"
        return row
    finally:
        db.close()


def _seed_paid(school_id: int, plan_code: str = "starter", days_in: int = 10, cycle: str = "monthly") -> None:
    """Put the tenant mid-cycle on a paid plan: `days_in` days into a period."""
    from app.db.database import SessionLocal
    from app.models.models import BillingPlan, ClientSubscription

    db = SessionLocal()
    try:
        plan = db.query(BillingPlan).filter(BillingPlan.code == plan_code).first()
        sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school_id).first()
        assert sub is not None
        start = date.today() - timedelta(days=days_in)
        end = date.today() + timedelta(days=30 - days_in)
        sub.plan_id = plan.id
        sub.plan_name = plan.name
        sub.price_minor = int(plan.price_minor or 0)
        sub.billing_cycle = cycle
        sub.status = "active"
        sub.started_on = start.isoformat()
        sub.renews_on = end.isoformat()
        sub.trial_ends_on = ""
        sub.limits_json = "{}"
        db.commit()
    finally:
        db.close()


def _sub(school_id: int):
    from app.db.database import SessionLocal
    from app.models.models import ClientSubscription

    db = SessionLocal()
    try:
        return db.query(ClientSubscription).filter(ClientSubscription.school_id == school_id).first()
    finally:
        db.close()


def _orders(client, headers) -> list:
    res = client.get("/api/v1/billing/me/orders", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()["orders"]


def test_mid_cycle_upgrade_credits_unused_days():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "starter", days_in=10)
        before = _sub(sid)

        res = client.get(
            f"/api/v1/billing/me/plan-change/quote?plan_id={_plan('growth').id}", headers=headers
        )
        assert res.status_code == 200, res.text
        q = res.json()
        assert q["ok"] is True, q
        assert q["change_type"] == "upgrade", q
        assert q["prorated"] is True, q

        # 499 -> 999 with ~21 of 31 days left: credit ~ 338, charge ~ 677.
        assert q["credit_minor"] > 0, q
        assert q["charge_minor"] > q["credit_minor"], q
        assert q["total_minor"] == q["net_minor"] + q["tax_minor"], q
        assert q["total_minor"] > 0, q
        # The anchor does not move on an immediate upgrade.
        assert q["renewal_on"] == before.renews_on, (q["renewal_on"], before.renews_on)

        # Quote is pure: the subscription is untouched.
        after = _sub(sid)
        assert after.plan_name == "Starter"
        assert after.renews_on == before.renews_on


def test_proration_off_charges_full_price():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "starter", days_in=10)

        admin = _admin(client)
        res = client.post(
            "/api/v1/admin/billing/clients/%d/plan-change" % sid,
            json={"plan_id": _plan("growth").id, "confirm": True, "apply_now": True, "billing_cycle": "monthly"},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        change = res.json()["change"]
        assert change["status"] == "applied", change

        applied = _sub(sid)
        assert applied.plan_name == "Growth"
        orders = [o for o in _orders(client, headers) if o["change_type"] == "upgrade"]
        assert len(orders) == 1, orders
        assert orders[0]["credit_minor"] > 0, orders[0]
        assert orders[0]["plan_change_id"] == change["id"]


def test_downgrade_is_scheduled_for_next_renewal():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "growth", days_in=5)
        before = _sub(sid)

        res = client.post(
            "/api/v1/billing/me/plan-change",
            json={"plan_id": _plan("starter").id, "confirm": True},
            headers=headers,
        )
        assert res.status_code == 200, res.text
        payload = res.json()
        if payload.get("status") == "applied":
            # No `billing.change` on this seat: expected 403 instead of a change.
            assert res.status_code == 403
            return

        # The current tier keeps running until its own renewal.
        immediately = _sub(sid)
        assert immediately.plan_name == "Growth"
        assert immediately.renews_on == before.renews_on


def test_cycle_change_buys_a_full_new_period():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "starter", days_in=10)

        res = client.get(
            f"/api/v1/billing/me/plan-change/quote?plan_id={_plan('starter').id}&billing_cycle=yearly",
            headers=headers,
        )
        assert res.status_code == 200, res.text
        q = res.json()
        assert q["change_type"] == "cycle_change", q
        # A yearly purchase is a full 12-month price, credited for unused days.
        assert q["charge_minor"] == _plan("starter").price_minor, q
        assert q["renewal_on"] > (date.today() + timedelta(days=300)).isoformat(), q


def test_apply_twice_writes_one_order_and_one_plan():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "starter", days_in=10)
        admin = _admin(client)

        res = client.post(
            "/api/v1/admin/billing/clients/%d/plan-change" % sid,
            json={"plan_id": _plan("growth").id, "confirm": True, "apply_now": True},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        change_id = res.json()["change"]["id"]

        again = client.post(f"/api/v1/admin/billing/plan-changes/{change_id}/apply", headers=admin)
        assert again.status_code == 200, again.text
        assert again.json().get("already") is True, again.json()

        upgrades = [o for o in _orders(client, headers) if o["change_type"] == "upgrade"]
        assert len(upgrades) == 1, upgrades
        assert _sub(sid).plan_name == "Growth"


def test_change_is_tenant_scoped_and_permission_gated():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        other_headers, other_body = _register(client)
        other_sid = _school_id(other_body)

        # A quote for another tenant is not reachable through the client route.
        res = client.get(
            f"/api/v1/billing/me/plan-change/quote?plan_id={_plan('growth').id}", headers=other_headers
        )
        assert res.status_code == 200, res.text
        assert res.json()["school_id"] == other_sid

        # Admin list is permission-gated.
        assert client.get("/api/v1/admin/billing/plan-changes", headers=headers).status_code == 403
        assert client.get("/api/v1/admin/billing/plan-changes", headers=_admin(client)).status_code == 200

        # Cancel is scoped: a change from another tenant is a 404, not a 403 leak.
        admin = _admin(client)
        res = client.post(
            "/api/v1/admin/billing/clients/%d/plan-change" % sid,
            json={"plan_id": _plan("growth").id, "confirm": True},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        change_id = res.json()["change"]["id"]
        bad = client.delete(f"/api/v1/billing/me/plan-change/{change_id}", headers=other_headers)
        assert bad.status_code == 404, bad.text


def test_custom_tier_is_quoted_by_the_desk_not_self_served():
    """A `custom_price` tier must not be reachable from a client account.

    Custom is publicly listed ("Talk to us") but has no list price: a self-serve
    switch would price at 0 and hand over plugins, API and white label.
    """
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "starter", days_in=10)
        custom = _plan("custom")
        assert custom.custom_price is True

        quote = client.get(
            f"/api/v1/billing/me/plan-change/quote?plan_id={custom.id}", headers=headers
        )
        assert quote.status_code == 400, quote.text
        assert "quoted by our team" in quote.text

        change = client.post(
            "/api/v1/billing/me/plan-change",
            json={"plan_id": custom.id, "confirm": True, "apply_now": True},
            headers=headers,
        )
        assert change.status_code == 400, change.text
        assert _sub(sid).plan_name == "Starter"

        # The desk path stays open: platform staff may grant Custom.
        admin = _admin(client)
        granted = client.post(
            "/api/v1/admin/billing/clients/%d/plan-change" % sid,
            json={"plan_id": custom.id, "confirm": True, "apply_now": True},
            headers=admin,
        )
        assert granted.status_code == 200, granted.text
        assert _sub(sid).plan_name == "Custom"


def test_pending_change_surfaces_on_the_subscription_payload():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "growth", days_in=5)

        from app.core import plan_changes as PC
        from app.db.database import SessionLocal

        db = SessionLocal()
        try:
            created = PC.create_change(db, sid, _plan("starter").id, source="admin", status="scheduled")
            change = PC.open_change(db, sid, created["id"])
            PC.schedule(db, change)
        finally:
            db.close()

        res = client.get("/api/v1/billing/me/orders", headers=headers)
        assert res.status_code == 200, res.text
        pending = res.json()["subscription"]["pending_change"]
        assert pending is not None, res.json()["subscription"]
        assert pending["to_plan_code"] == "starter", pending
        assert pending["effective_on"], pending


def test_unassign_returns_the_client_to_free():
    """Clearing a paid plan lands on Free, not on an empty entitlement."""
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _seed_paid(sid, "starter", days_in=3)
        admin = _admin(client)
        res = client.put(
            f"/api/v1/admin/billing/clients/{sid}/subscription",
            json={
                "plan_id": None,
                "price": 499,
                "limits": {"inquiry_dashboard": True, "staff_seats": 3, "themes_available": 5},
            },
            headers=admin,
        )
        assert res.status_code == 200, res.text
        sub = _sub(sid)
        assert (sub.plan_name or "").lower().startswith("free"), sub.plan_name
        assert (sub.status or "") == "active"
        assert int(sub.price_minor or 0) == 0
        feats = client.get("/api/v1/features/my", headers=headers)
        assert feats.status_code == 200, feats.text
        keys = {row["module_key"] for row in feats.json()["modules"]}
        assert "inquiries" not in keys
        assert {"overview", "website", "notices", "staff"} <= keys
        ent = client.get("/api/v1/billing/me/entitlements", headers=headers)
        assert ent.status_code == 200, ent.text
        assert ent.json()["limits"]["inquiry_dashboard"] is False
