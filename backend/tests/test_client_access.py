"""Client Control plan assignment must land on the same access as Billing."""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_client_access.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-client-access-secret-key-000000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def _register(client):
    email = f"access-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Access {uuid.uuid4().hex[:6]}",
            "principal_name": "Access Tester",
            "email": email,
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    school = body.get("school") or {}
    return {"Authorization": f"Bearer {body['access_token']}"}, int(school.get("id") or body.get("school_id"))


def _admin(client):
    res = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _plan_id(client, code):
    res = client.get("/api/v1/admin/billing/plans", headers=_admin(client))
    assert res.status_code == 200, res.text
    for plan in res.json()["plans"]:
        if plan["code"] == code:
            return plan["id"]
    raise AssertionError(code)


def _sidebar(client, headers):
    res = client.get("/api/v1/features/my", headers=headers)
    assert res.status_code == 200, res.text
    return {row["module_key"] for row in res.json()["modules"]}


def test_client_control_downgrade_revokes_paid_modules():
    with TestClient(app) as client:
        headers, sid = _register(client)
        admin = _admin(client)
        growth = _plan_id(client, "growth")
        up = client.put(f"/api/v1/admin/clients/{sid}/access", json={"plan_id": growth}, headers=admin)
        assert up.status_code == 200, up.text
        assert "inquiries" in _sidebar(client, headers)

        down = client.put(f"/api/v1/admin/clients/{sid}/access", json={"plan_id": 0}, headers=admin)
        assert down.status_code == 200, down.text
        keys = _sidebar(client, headers)
        assert "inquiries" not in keys
        assert {"overview", "website", "notices", "staff"} <= keys
        assert client.get("/api/v1/website/inquiries", headers=headers).status_code == 403

        matrix = client.get(f"/api/v1/admin/clients/{sid}/access", headers=admin)
        assert matrix.status_code == 200, matrix.text
        effective = {row["module_key"] for row in matrix.json()["matrix"]["modules"] if row["effective"]}
        assert effective == keys
        billing = client.get(f"/api/v1/admin/billing/clients/{sid}", headers=admin)
        assert billing.json()["subscription"]["plan_name"].lower().startswith("free")

        orders = client.get("/api/v1/billing/me/orders", headers=headers)
        assert orders.status_code == 200, orders.text
        assert len(orders.json()["orders"]) >= 2


def test_system_role_stays_read_only():
    with TestClient(app) as client:
        headers, sid = _register(client)
        admin = _admin(client)
        growth = _plan_id(client, "growth")
        assigned = client.put(
            f"/api/v1/admin/billing/clients/{sid}/subscription",
            json={"plan_id": growth, "status": "active"},
            headers=admin,
        )
        assert assigned.status_code == 200, assigned.text
        roles = client.get("/api/v1/school/roles", headers=headers)
        assert roles.status_code == 200, roles.text
        system = next(row for row in roles.json()["items"] if row["is_system"])
        blocked = client.put(
            f"/api/v1/school/roles/{system['id']}",
            json={"name": "Hacked", "slug": system["slug"], "permissions": []},
            headers=headers,
        )
        assert blocked.status_code == 403, blocked.text
        gone = client.delete(f"/api/v1/school/roles/{system['id']}", headers=headers)
        assert gone.status_code == 403, gone.text
