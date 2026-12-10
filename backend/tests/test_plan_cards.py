"""Plan card parity: the editor preview, the console card and the public pricing
page must all draw the same lines, in the same order, from one server function.

`P.plan_card` is the only place that decides the checklist; `plan_out` (saved
rows, `/public/plans`, `/admin/billing/plans`) and `POST /admin/billing/plans/preview`
(unsaved editor draft) both fold it in. If those two ever diverge the admin
configures one card and publishes another, which is the bug these tests pin.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

import pytest

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_plan_cards.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-plan-cards-secret-key-0000000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

FREE_DRAFT = {
    "code": "free",
    "name": "Free Trial",
    "description": "A working website, free forever.",
    "price": 0,
    "billing_cycle": "monthly",
    "features": [],
    "not_included": [],
    "limits": {
        "themes_available": 1,
        "theme_edits_per_month": 0,
        "ai_generations_per_month": 1,
        "staff_seats": 1,
        "theme_editor": True,
        "site_editor": True,
        "custom_domains": 0,
        "inquiry_dashboard": False,
        "email_send": False,
        "email_automation": False,
    },
}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c

def _admin(client: TestClient) -> dict:
    res = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _register(client: TestClient) -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Card School {uuid.uuid4().hex[:6]}",
            "principal_name": "Card Tester",
            "email": f"cards-{uuid.uuid4().hex[:10]}@example.com",
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_preview_matches_saved_plan_and_public_card(client):
    admin = _admin(client)

    draft = {
        **FREE_DRAFT,
        "code": f"card-{uuid.uuid4().hex[:8]}",
        "name": f"Free Trial {uuid.uuid4().hex[:4]}",
    }
    preview = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert preview.status_code == 200, preview.text
    preview_body = preview.json()

    created = client.post("/api/v1/admin/billing/plans", json=draft, headers=admin)
    assert created.status_code == 200, created.text
    saved = created.json()
    try:
        assert saved["included_lines"] == preview_body["included_lines"]
        assert saved["excluded_lines"] == preview_body["excluded_lines"]
        assert saved["warnings"] == preview_body["warnings"]

        public = client.get("/api/v1/public/plans")
        assert public.status_code == 200, public.text
        row = next(p for p in public.json()["plans"] if p["id"] == saved["id"])
        assert row["included_lines"] == preview_body["included_lines"]
        assert row["excluded_lines"] == preview_body["excluded_lines"]
    finally:
        client.delete(f"/api/v1/admin/billing/plans/{saved['id']}", headers=admin)


def test_free_card_order_is_server_order(client):
    admin = _admin(client)
    res = client.post("/api/v1/admin/billing/plans/preview", json=FREE_DRAFT, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["included_lines"] == [
        "1 theme unlocked",
        "Unlimited theme edits / month",
        "1 AI page build / month",
        "1 team seat",
        "Website & theme editor",
        "Advanced site editor",
    ]
    assert body["excluded_lines"] == [
        "Custom domain",
        "Online enquiry form",
        "Enquiry email alerts",
        "Email marketing & automation",
    ]


def test_preview_is_read_only_and_permission_gated(client):
    admin = _admin(client)

    from app.db.database import SessionLocal
    from app.models.models import BillingPlan

    db = SessionLocal()
    try:
        before = db.query(BillingPlan).count()
    finally:
        db.close()

    ok = client.post("/api/v1/admin/billing/plans/preview", json=FREE_DRAFT, headers=admin)
    assert ok.status_code == 200, ok.text

    db = SessionLocal()
    try:
        assert db.query(BillingPlan).count() == before
    finally:
        db.close()

    tenant = _register(client)
    denied = client.post("/api/v1/admin/billing/plans/preview", json=FREE_DRAFT, headers=tenant)
    assert denied.status_code in (401, 403), denied.text
