"""Paid plan expiry → grace → automatic downgrade to the Free tier.

The lifecycle the Billing desk promised clients, tested end to end: a lapsed
renewal keeps full access for the grace window (`past_due`), then the account
moves to Free on its own with the website/data intact, one `expiry` order, and
no duplicate on a second sweep.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from datetime import date, timedelta
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_expiry.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-expiry-secret-key-0000000000000000000")
os.environ.setdefault("PLAN_GRACE_DAYS", "7")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def _register(client) -> tuple[dict, dict]:
    email = f"expiry-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Expiry Test {uuid.uuid4().hex[:6]}",
            "principal_name": "Expiry Tester",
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


def _admin(client) -> dict:
    res = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _school_id(body: dict) -> int:
    school = body.get("school") or {}
    return int(school.get("id") or body.get("school_id"))


def _plan_id(code: str) -> int:
    from app.db.database import SessionLocal
    from app.models.models import BillingPlan

    db = SessionLocal()
    try:
        row = db.query(BillingPlan).filter(BillingPlan.code == code).first()
        assert row is not None, f"plan {code} missing from seed"
        return int(row.id)
    finally:
        db.close()


def _set_dates(school_id: int, *, renews_on: str = "", trial_ends_on: str = "", status: str = "active") -> None:
    """Move the subscription's clock, exactly what a month of real time does."""
    from app.db.database import SessionLocal
    from app.models.models import ClientSubscription

    db = SessionLocal()
    try:
        sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school_id).first()
        assert sub is not None
        sub.renews_on = renews_on
        sub.trial_ends_on = trial_ends_on
        sub.status = status
        db.commit()
    finally:
        db.close()


def _give_paid_plan(client, headers: dict, school_id: int, plan_code: str = "starter", days_ahead: int = 30) -> None:
    renews = (date.today() + timedelta(days=days_ahead)).isoformat()
    res = client.put(
        f"/api/v1/admin/billing/clients/{school_id}/subscription",
        json={
            "plan_id": _plan_id(plan_code),
            "status": "active",
            "started_on": date.today().isoformat(),
            "renews_on": renews,
            "auto_renew": True,
        },
        headers=_admin(client),
    )
    assert res.status_code == 200, res.text


def _sweep(client) -> dict:
    res = client.post("/api/v1/admin/billing/expire-sweep", headers=_admin(client))
    assert res.status_code == 200, res.text
    return res.json()


def _orders(client, headers: dict) -> dict:
    res = client.get("/api/v1/billing/me/orders", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_grace_window_keeps_full_access():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _give_paid_plan(client, headers, sid)

        _set_dates(sid, renews_on=(date.today() - timedelta(days=3)).isoformat())
        data = _orders(client, headers)
        sub = data["subscription"]
        assert sub["expiry_state"] == "grace", sub
        assert sub["status"] == "past_due", sub
        # The plan and its limits are untouched mid-grace.
        assert sub["plan_code"] == "starter", sub
        assert sub["grace_ends_on"] == (date.today() - timedelta(days=3) + timedelta(days=7)).isoformat()
        assert not [o for o in data["orders"] if o["source"] == "expiry"]


def test_past_grace_downgrades_to_free_once():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _give_paid_plan(client, headers, sid)
        before = _orders(client, headers)["orders"]

        _set_dates(sid, renews_on=(date.today() - timedelta(days=10)).isoformat())
        result = _sweep(client)
        assert result.get("error") is None, result
        assert result["downgraded"] >= 1, result

        data = _orders(client, headers)
        sub = data["subscription"]
        assert sub["plan_code"] == "free", sub
        assert sub["price_minor"] == 0, sub
        assert sub["status"] == "active", sub
        assert sub["renews_on"] == "", sub
        assert sub["expiry_state"] == "free", sub

        expiry_orders = [o for o in data["orders"] if o["source"] == "expiry"]
        assert len(expiry_orders) == 1, data["orders"]
        assert expiry_orders[0]["plan_code"] == "free"

        # A second pass must not append another order or change anything.
        _sweep(client)
        again = _orders(client, headers)
        assert len([o for o in again["orders"] if o["source"] == "expiry"]) == 1
        assert len(again["orders"]) == len(before) + 1
        assert again["subscription"]["plan_code"] == "free"


def test_free_tenant_is_never_expired():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _set_dates(sid, renews_on=(date.today() - timedelta(days=90)).isoformat())
        data = _orders(client, headers)
        assert data["subscription"]["plan_code"] == "free"
        assert data["subscription"]["expiry_state"] == "free"
        assert not [o for o in data["orders"] if o["source"] == "expiry"]


def test_cancelled_tenant_is_left_alone():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _give_paid_plan(client, headers, sid)
        _set_dates(sid, renews_on=(date.today() - timedelta(days=30)).isoformat(), status="cancelled")

        result = _sweep(client)
        assert result.get("error") is None, result

        from app.db.database import SessionLocal
        from app.models.models import ClientSubscription

        db = SessionLocal()
        try:
            sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == sid).first()
            assert sub.plan_id is not None
            assert (sub.status or "").lower() == "cancelled"
        finally:
            db.close()


def test_lapsed_trial_follows_the_same_path():
    with TestClient(app) as client:
        headers, body = _register(client)
        sid = _school_id(body)
        _give_paid_plan(client, headers, sid)
        _set_dates(
            sid,
            renews_on="",
            trial_ends_on=(date.today() - timedelta(days=9)).isoformat(),
            status="trial",
        )

        data = _orders(client, headers)
        assert data["subscription"]["plan_code"] == "free", data["subscription"]
        assert data["subscription"]["expiry_state"] == "free"
