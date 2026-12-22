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
    "not_included": ["No online enquiry form", "No custom domain", "No team accounts"],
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
        "1 AI writing quota / month (all pages)",
        "1 team seat",
        "Website & theme editor",
        "Advanced site editor",
    ]
    # The seed's own lines, in the seed's own order: what the admin typed is what
    # the card prints ("No team accounts" keeps its place, unmatched or not).
    assert body["excluded_lines"] == [
        "Online enquiry form",
        "Custom domain",
        "Team accounts",
    ]


def test_authored_exclusions_are_verbatim_and_in_order(client):
    """Unrecognised wording survives; the card never invents a crossed-out line."""
    admin = _admin(client)
    draft = {
        **FREE_DRAFT,
        "name": f"Copy {uuid.uuid4().hex[:4]}",
        "not_included": [
            "No priority support",
            "No custom domain",
            "No bulk SMS credits",
        ],
    }
    res = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["excluded_lines"] == [
        "Priority support",
        "Custom domain",
        "Bulk SMS credits",
    ]
    # Nothing was added from the derived list behind the admin's back.
    assert "Online enquiry form" not in body["excluded_lines"]
    assert "Enquiry email alerts" not in body["excluded_lines"]


def test_crossed_out_line_is_deduped_and_never_also_ticked(client):
    admin = _admin(client)
    draft = {
        **FREE_DRAFT,
        "name": f"Dedupe {uuid.uuid4().hex[:4]}",
        "not_included": ["No custom domain", "no Custom Domain", "No theme editor"],
    }
    res = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["excluded_lines"] == ["Custom domain"]
    # The theme editor is switched on for this plan, so that line is reported
    # instead of printed.
    assert any(row["line"] == "No theme editor" for row in body["dropped_lines"])


def test_crossed_out_line_already_ticked_is_reported_not_printed(client):
    admin = _admin(client)
    draft = {
        **FREE_DRAFT,
        "name": f"Ticked {uuid.uuid4().hex[:4]}",
        "not_included": ["No advanced site editor"],
    }
    res = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["excluded_lines"] == []
    assert body["dropped_lines"] == [
        {"line": "No advanced site editor", "reason": "It is already ticked on the card."}
    ]


def test_empty_exclusions_still_derive_from_the_limits(client):
    """Parent / Custom tiers keep a useful crossed-out list with no typing."""
    admin = _admin(client)
    draft = {
        **FREE_DRAFT,
        "name": f"Derived {uuid.uuid4().hex[:4]}",
        "not_included": [],
    }
    res = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["excluded_lines"][:3] == [
        "Custom domain",
        "Online enquiry form",
        "Enquiry email alerts",
    ]


def test_too_many_exclusions_warn_instead_of_truncating_silently(client):
    from app.core import plans as P

    admin = _admin(client)
    lines = [f"No extra benefit {i}" for i in range(P.PLAN_CARD_MAX_LINES + 2)]
    draft = {**FREE_DRAFT, "name": f"Long {uuid.uuid4().hex[:4]}", "not_included": lines}
    res = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body["excluded_lines"]) == P.PLAN_CARD_MAX_LINES
    assert any("crossed-out lines fit" in note for note in body["warnings"])


def test_withheld_bullet_explains_which_entitlement_is_missing(client):
    admin = _admin(client)
    draft = {
        **FREE_DRAFT,
        "name": f"Withheld {uuid.uuid4().hex[:4]}",
        "features": ["Custom domain included", "White label branding"],
    }
    res = client.post("/api/v1/admin/billing/plans/preview", json=draft, headers=admin)
    assert res.status_code == 200, res.text
    body = res.json()
    assert [row["line"] for row in body["dropped_lines"]] == [
        "Custom domain included",
        "White label branding",
    ]
    assert body["dropped_lines"][0]["reason"] == "Needs the \u201cCustom domain\u201d entitlement"
    assert "White label" in body["dropped_lines"][1]["reason"]
    assert "Custom domain included" not in body["included_lines"]


def test_custom_tier_card_sells_the_platform_edition(client):
    """Custom is the public top tier: unlimited labels, nothing crossed out."""
    from app.core import plans as P

    custom = next(p for p in P.DEFAULT_PLANS if p["code"] == "custom")
    card = P.plan_card(custom["limits"], custom["features"], custom["not_included"])
    assert card["excluded"] == []
    joined = " ".join(card["included"])
    assert "Unlimited team seats" in joined
    assert "Unlimited custom domains" in joined
    assert not card["dropped"], card["dropped"]
    assert not card["warnings"], card["warnings"]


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
