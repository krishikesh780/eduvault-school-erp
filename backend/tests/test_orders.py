"""My Orders: the plan-purchase ledger clients see at `/my-orders`.

Covers the three activation paths (free signup, verified payment, admin
assignment), the tenant scoping of the client endpoint, and the admin list.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_orders.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-orders-secret-key-000000000000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def _register(client) -> tuple[dict, dict]:
    """A fresh free tenant, so each test owns its own order history."""
    email = f"orders-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Orders Test {uuid.uuid4().hex[:6]}",
            "principal_name": "Orders Tester",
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


def test_free_signup_records_the_first_order():
    with TestClient(app) as client:
        headers, body = _register(client)
        res = client.get("/api/v1/billing/me/orders", headers=headers)
        assert res.status_code == 200, res.text
        data = res.json()
        orders = data["orders"]
        assert len(orders) == 1, orders
        order = orders[0]
        assert order["plan_code"] == "free"
        assert order["source"] == "signup"
        assert order["is_free"] is True
        assert order["order_no"].startswith("ORD-")
        assert order["school_id"] == _school_id(body)
        assert data["summary"]["count"] == 1


def test_orders_are_tenant_scoped():
    with TestClient(app) as client:
        from app.core.orders import record_plan_order
        from app.db.database import SessionLocal
        from app.models.models import BillingPlan

        headers_a, body_a = _register(client)
        headers_b, _body_b = _register(client)

        with SessionLocal() as db:
            plan = db.query(BillingPlan).filter(BillingPlan.code == "starter").first()
            assert plan is not None, "starter plan missing from the catalogue"
            record_plan_order(db, _school_id(body_a), plan=plan, source="admin", price_minor=0)

        mine = client.get("/api/v1/billing/me/orders", headers=headers_a).json()["orders"]
        theirs = client.get("/api/v1/billing/me/orders", headers=headers_b).json()["orders"]
        assert {row["school_id"] for row in mine} == {_school_id(body_a)}
        assert len(mine) == 2
        assert len(theirs) == 1
        assert theirs[0]["plan_code"] == "free"


def test_paid_activation_is_idempotent_and_price_is_kept():
    with TestClient(app) as client:
        from app.core.orders import record_plan_order
        from app.core.payments import activate_paid_plan
        from app.db.database import SessionLocal
        from app.models.models import ClientOrder

        headers, body = _register(client)
        school_id = _school_id(body)

        with SessionLocal() as db:
            first = activate_paid_plan(db, school_id, "growth", provider_ref="pay_test_0001")
            assert first.get("ok"), first
            again = activate_paid_plan(db, school_id, "growth", provider_ref="pay_test_0001")
            assert again.get("ok"), again
            paid = (
                db.query(ClientOrder)
                .filter(ClientOrder.school_id == school_id, ClientOrder.source == "payment")
                .all()
            )
            assert len(paid) == 1, "a retried webhook must not duplicate the sale"
            assert paid[0].price_minor > 0

            # A second, genuinely new payment does append a new order.
            record_plan_order(db, school_id, plan=None, source="payment", reference="pay_test_0002")
            assert db.query(ClientOrder).filter(ClientOrder.school_id == school_id).count() == 3

        res = client.get("/api/v1/billing/me/orders", headers=headers)
        assert res.status_code == 200, res.text
        # Two payment rows, but the retried reference still produced only one.
        assert res.json()["summary"]["paid_count"] == 2


def test_admin_orders_endpoint_requires_billing_permission():
    with TestClient(app) as client:
        headers, _body = _register(client)
        assert client.get("/api/v1/admin/billing/orders", headers=headers).status_code == 403

        admin = _admin(client)
        ok = client.get("/api/v1/admin/billing/orders?limit=5", headers=admin)
        assert ok.status_code == 200, ok.text
        payload = ok.json()
        assert payload["total"] >= 1
        assert all("client_name" in item for item in payload["items"])


def test_backfill_never_touches_a_tenant_with_orders():
    with TestClient(app) as client:
        from app.core.orders import backfill_client_orders
        from app.db.database import SessionLocal
        from app.models.models import ClientOrder

        headers, body = _register(client)
        school_id = _school_id(body)
        assert client.get("/api/v1/billing/me/orders", headers=headers).status_code == 200

        with SessionLocal() as db:
            before = db.query(ClientOrder).filter(ClientOrder.school_id == school_id).count()
            assert before == 1
            backfill_client_orders(db)
            after = db.query(ClientOrder).filter(ClientOrder.school_id == school_id).count()
            assert after == before
