"""Super Admin Plugins console: registry, self-test, sandbox and assignment.

Writes rows, so it needs a throwaway SQLite database:

    cd backend
    $env:DATABASE_URL="sqlite:///./_pytest_plugins.db"; $env:RUN_DB_SEED="1"
    python -m pytest tests/test_plugins.py -q
"""

from __future__ import annotations

import pytest
from app.core.config import get_settings

if not str(get_settings().DATABASE_URL).startswith("sqlite"):
    pytest.skip(
        "Plugin tests write rows — set DATABASE_URL to a throwaway SQLite file first.",
        allow_module_level=True,
    )

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture(scope="module")
def session():
    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={"email": "admin@eduvault.in", "password": "admin123"},
        )
        assert login.status_code == 200, login.text
        yield client, {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_registry_is_category_scoped(session):
    client, auth = session
    res = client.get("/api/v1/plugins/admin/registry", headers=auth)
    assert res.status_code == 200, res.text
    body = res.json()
    assert "pharmacy" in {c["key"] for c in body["categories"]}
    inventory = next(i for i in body["items"] if i["module_key"] == "inventory")
    assert "pharmacy" in {c["key"] for c in inventory["categories"]}

    filtered = client.get("/api/v1/plugins/admin/registry?category=pharmacy", headers=auth).json()
    assert filtered["items"] and all(
        "pharmacy" in {c["key"] for c in i["categories"]} for i in filtered["items"]
    )
    pharmacy_keys = {i["module_key"] for i in filtered["items"]}
    assert {"overview", "website", "notices", "inquiries", "staff", "inventory"} <= pharmacy_keys
    assert "attendance" not in pharmacy_keys

    tax = client.get("/api/v1/plugins/admin/registry?category=tax", headers=auth).json()
    tax_keys = {i["module_key"] for i in tax["items"]}
    assert tax_keys == {"overview", "website", "notices", "inquiries", "staff"}

    marketing = client.get("/api/v1/plugins/admin/registry?category=digital_marketing", headers=auth).json()
    assert {i["module_key"] for i in marketing["items"]} == {
        "overview", "website", "notices", "inquiries", "staff",
    }


def test_self_test_persists_and_passes(session):
    client, auth = session
    res = client.post("/api/v1/plugins/admin/registry/inventory/test", headers=auth)
    assert res.status_code == 200, res.text
    result = res.json()["result"]
    assert result["status"] == "ready", result
    assert result["passed"] == result["total"] >= 4

    detail = client.get("/api/v1/plugins/admin/registry/inventory", headers=auth).json()
    assert detail["plugin"]["last_test"]["total"] == result["total"]
    assert detail["plugin"]["manifest"]["tables"]


def test_stage_and_sandbox_then_assign(session):
    client, auth = session
    stage = client.put(
        "/api/v1/plugins/admin/registry/inventory/stage",
        headers=auth,
        json={"stage": "live"},
    )
    assert stage.status_code == 200 and stage.json()["stage"] == "live"

    sandbox = client.post("/api/v1/plugins/admin/registry/inventory/sandbox", headers=auth)
    assert sandbox.status_code == 200, sandbox.text
    creds = sandbox.json()["sandbox"]
    assert creds["email"].startswith("sandbox.pharmacy@")

    login = client.post(
        "/api/v1/auth/login",
        json={"email": creds["email"], "password": creds["password"]},
    )
    assert login.status_code == 200, login.text
    tenant = {"Authorization": f"Bearer {login.json()['access_token']}"}
    features = client.get("/api/v1/features/my", headers=tenant).json()["modules"]
    assert {"inventory", "purchases", "sales", "catalog"} <= {m["module_key"] for m in features}

    detail = client.get("/api/v1/plugins/admin/registry/inventory", headers=auth).json()
    target = next(c for c in detail["clients"] if not c["enabled"])
    assign = client.post(
        "/api/v1/plugins/admin/registry/inventory/assign",
        headers=auth,
        json={"school_ids": [target["id"]], "enabled": True, "acknowledge_untested": True},
    )
    assert assign.status_code == 200, assign.text
    assert assign.json()["assigned"] == 1


def test_unknown_plugin_is_404(session):
    client, auth = session
    res = client.get("/api/v1/plugins/admin/registry/does-not-exist", headers=auth)
    assert res.status_code == 404


def test_preview_token_writes_only_into_the_sandbox(session):
    client, auth = session
    detail = client.get("/api/v1/plugins/admin/registry/inventory", headers=auth).json()
    assert detail["plugin"]["has_form"] is True
    assert detail["plugin"]["form"]["create"] == "/pharmacy/products"

    tok = client.post("/api/v1/plugins/admin/registry/inventory/sandbox/token", headers=auth)
    assert tok.status_code == 200, tok.text
    preview = tok.json()
    assert preview["access_token"]
    assert preview["email"].startswith("sandbox.")
    sandbox_headers = {"Authorization": f"Bearer {preview['access_token']}"}

    product = client.post(
        "/api/v1/pharmacy/products",
        headers=sandbox_headers,
        json={"name": "QA Paracetamol 500", "brand": "QA Labs", "category": "Tablet", "mrp": 42.5},
    )
    assert product.status_code == 200, product.text
    listed = client.get("/api/v1/pharmacy/products", headers=sandbox_headers).json()
    names = {i["name"] for i in listed["items"]}
    assert "QA Paracetamol 500" in names

    # The same product must not exist for any real client.
    admins = client.post(
        "/api/v1/auth/login",
        json={"email": "dpia@eduvault.in", "password": "demo123"},
    )
    if admins.status_code == 200:
        real_headers = {"Authorization": f"Bearer {admins.json()['access_token']}"}
        real_products = client.get("/api/v1/pharmacy/products", headers=real_headers)
        if real_products.status_code == 200:
            assert "QA Paracetamol 500" not in {i["name"] for i in real_products.json()["items"]}


def test_preview_token_refuses_non_sandbox_tenant(session):
    client, _auth = session
    from app.api.v1.auth import issue_sandbox_token
    from app.db.database import SessionLocal
    from app.models.models import School
    from fastapi import HTTPException

    db = SessionLocal()
    try:
        school = db.query(School).filter(School.email == "dpia@eduvault.in").first()
        if school is None:
            pytest.skip("Demo tenant not seeded in this database.")
        with pytest.raises(HTTPException) as exc:
            issue_sandbox_token(db, school)
        assert exc.value.status_code == 403
    finally:
        db.close()


def test_admission_form_saves_into_sandbox(session):
    client, auth = session
    detail = client.get("/api/v1/plugins/admin/registry/admissions", headers=auth).json()
    assert detail["plugin"]["has_form"] is True
    assert detail["plugin"]["form"]["create"] == "/admissions"

    tok = client.post("/api/v1/plugins/admin/registry/admissions/sandbox/token", headers=auth)
    assert tok.status_code == 200, tok.text
    sandbox_headers = {"Authorization": f"Bearer {tok.json()['access_token']}"}

    created = client.post(
        "/api/v1/admissions",
        headers=sandbox_headers,
        json={
            "student_name": "QA Test Applicant",
            "applying_class": "Class V",
            "parent_name": "QA Parent",
            "phone": "9000000001",
        },
    )
    assert created.status_code in (200, 201), created.text
    listed = client.get("/api/v1/admissions", headers=sandbox_headers).json()
    assert "QA Test Applicant" in {i["student_name"] for i in listed["items"]}


def test_preview_token_returns_a_real_tenant_route(session):
    client, auth = session
    tok = client.post("/api/v1/plugins/admin/registry/admissions/sandbox/token", headers=auth)
    assert tok.status_code == 200, tok.text
    body = tok.json()
    # The console navigates straight to this path in a new tab, so it must be
    # the real client route and the sandbox must be identifiable in the banner.
    assert body["tenant_path"] == "/admissions"
    assert body["school_name"]
    assert body["category_label"]


def test_sandbox_reset_clears_only_that_vertical(session):
    client, auth = session

    # Seed one row in each sandbox.
    adm = client.post("/api/v1/plugins/admin/registry/admissions/sandbox/token", headers=auth).json()
    adm_headers = {"Authorization": f"Bearer {adm['access_token']}"}
    client.post(
        "/api/v1/admissions",
        headers=adm_headers,
        json={"student_name": "QA Reset Me", "applying_class": "Class I", "parent_name": "P", "phone": "9000000002"},
    )
    inv = client.post("/api/v1/plugins/admin/registry/inventory/sandbox/token", headers=auth).json()
    inv_headers = {"Authorization": f"Bearer {inv['access_token']}"}
    client.post(
        "/api/v1/pharmacy/products",
        headers=inv_headers,
        json={"name": "QA Keep Me", "brand": "QA Labs", "mrp": 10},
    )

    reset = client.post("/api/v1/plugins/admin/registry/admissions/sandbox/reset", headers=auth)
    assert reset.status_code == 200, reset.text
    assert reset.json()["deleted"] >= 1

    after = client.get("/api/v1/admissions?page_size=50", headers=adm_headers).json()
    assert "QA Reset Me" not in {i["student_name"] for i in after["items"]}
    # The other vertical's QA data is untouched.
    products = client.get("/api/v1/pharmacy/products", headers=inv_headers).json()
    assert "QA Keep Me" in {i["name"] for i in products["items"]}

    # Resetting again is an idempotent no-op, not an error.
    again = client.post("/api/v1/plugins/admin/registry/admissions/sandbox/reset", headers=auth)
    assert again.status_code == 200


def test_sandbox_reset_never_touches_a_real_client(session):
    client, auth = session
    from app.db.database import SessionLocal
    from app.models.models import AdmissionApplication, School

    login = client.post("/api/v1/auth/login", json={"email": "dpia@eduvault.in", "password": "demo123"})
    if login.status_code != 200:
        pytest.skip("Demo tenant not seeded in this database.")
    real_id = None
    db = SessionLocal()
    try:
        real = db.query(School).filter(School.email == "dpia@eduvault.in").first()
        real_id = real.id if real else None
        before = (
            db.query(AdmissionApplication)
            .filter(AdmissionApplication.school_id == real_id)
            .count()
            if real_id
            else 0
        )
    finally:
        db.close()

    client.post("/api/v1/plugins/admin/registry/admissions/sandbox/reset", headers=auth)

    db = SessionLocal()
    try:
        after = (
            db.query(AdmissionApplication)
            .filter(AdmissionApplication.school_id == real_id)
            .count()
            if real_id
            else 0
        )
    finally:
        db.close()
    assert after == before


def test_heal_restores_collapsed_school_plan_modules(session):
    from app.core.billing import CATEGORY_PLAN_HEAL_KEY, heal_category_plan_modules
    from app.core import plans as P
    from app.db.database import SessionLocal
    from app.models.models import BillingPlan, PlatformSetting

    db = SessionLocal()
    try:
        db.query(PlatformSetting).filter(PlatformSetting.key == CATEGORY_PLAN_HEAL_KEY).delete()
        growth = db.query(BillingPlan).filter(BillingPlan.code == "growth").first()
        assert growth is not None
        growth.modules_json = P.dump_modules(
            {
                "all": [],
                "by_category": {
                    "school": ["overview", "website", "notices", "inquiries", "automation", "staff"],
                },
            }
        )
        db.commit()
        heal_category_plan_modules(db)
        db.refresh(growth)
        school = P.plan_modules_for_category(growth, "school", db)
        tax = P.plan_modules_for_category(growth, "tax", db)
        assert "admissions" in school
        assert "fees" in school
        assert "inventory" not in tax
        assert "fees" not in tax
    finally:
        db.close()


def test_preview_token_honours_requested_category(session):
    client, auth = session
    tax = client.post(
        "/api/v1/plugins/admin/registry/staff/sandbox/token?category=tax",
        headers=auth,
    )
    assert tax.status_code == 200, tax.text
    body = tax.json()
    assert body["category"] == "tax"
    assert body["email"].startswith("sandbox.tax@")
    assert body["website_slug"]
    assert body["public_path"].startswith("/school/")

    school = client.post(
        "/api/v1/plugins/admin/registry/staff/sandbox/token?category=school",
        headers=auth,
    )
    assert school.status_code == 200, school.text
    assert school.json()["email"].startswith("sandbox.school@")

    rejected = client.post(
        "/api/v1/plugins/admin/registry/inventory/sandbox/token?category=school",
        headers=auth,
    )
    assert rejected.status_code == 400


def test_vertical_sandbox_token_opens_that_category(session):
    client, auth = session
    tok = client.post("/api/v1/plugins/admin/sandbox/tax/token", headers=auth)
    assert tok.status_code == 200, tok.text
    body = tok.json()
    assert body["category"] == "tax"
    assert body["tenant_path"] == "/dashboard"
    assert body["email"].startswith("sandbox.tax@")
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200, me.text
    enabled = set(me.json().get("features") or me.json().get("modules") or [])
    # /auth/me may nest modules; fall back to the features endpoint if needed.
    if not enabled:
        feats = client.get("/api/v1/features/me", headers=headers)
        if feats.status_code == 200:
            payload = feats.json()
            enabled = {
                (row.get("module_key") if isinstance(row, dict) else row)
                for row in (payload.get("items") or payload.get("modules") or payload or [])
            }
    unknown = client.post("/api/v1/plugins/admin/sandbox/not-a-vertical/token", headers=auth)
    assert unknown.status_code == 400


def test_sandbox_site_is_private_and_opens_only_with_admin_preview(session):
    client, auth = session
    tok = client.post("/api/v1/plugins/admin/sandbox/gym/token", headers=auth)
    assert tok.status_code == 200, tok.text
    slug = tok.json()["website_slug"]

    # Never published: anyone on the public domain gets a 404.
    assert client.get(f"/api/v1/public/school/{slug}").status_code == 404

    preview = client.get("/api/v1/plugins/admin/sandbox/gym/site-preview", headers=auth)
    assert preview.status_code == 200, preview.text
    url = preview.json()["preview_url"]
    assert url.startswith("/gym/")
    token = url.split("preview_token=", 1)[1]
    opened = client.get(f"/api/v1/public/school/{slug}", params={"preview_token": token})
    assert opened.status_code == 200, opened.text
    site = opened.json().get("website") or opened.json()
    # A borrowed school theme must not rewrite the tenant's industry.
    assert site.get("category") == "gym"
    assert "Class XII" not in str(site.get("classes_offered") or "")
    assert not any(
        "Class XII" in str(card.get("class_or_batch") or "")
        for card in (site.get("gallery") or [])
        if isinstance(card, dict)
    )
    assert "Every child who walks through our gate" not in str(site.get("principal_message") or "")
    assert "Every child who walks through our gate" not in str(site.get("leader_quote") or "")

    # The link is a platform permission, not a public endpoint.
    assert client.get("/api/v1/plugins/admin/sandbox/gym/site-preview").status_code in (401, 403)


def test_each_category_sandbox_sidebar_matches_its_catalog(session):
    client, auth = session
    catalog = client.get("/api/v1/public/catalog").json()["items"]
    for row in catalog:
        key = row["key"]
        expected = set(row.get("modules") or [])
        tok = client.post(f"/api/v1/plugins/admin/sandbox/{key}/token", headers=auth)
        assert tok.status_code == 200, tok.text
        feats = client.get(
            "/api/v1/features/my",
            headers={"Authorization": f"Bearer {tok.json()['access_token']}"},
        )
        assert feats.status_code == 200, feats.text
        got = {m["module_key"] for m in feats.json()["modules"]}
        assert got == expected, f"{key} sidebar {sorted(got)} != {sorted(expected)}"
        labels = row.get("module_labels") or {}
        by_key = {m["module_key"]: m.get("label") for m in feats.json()["modules"]}
        for module_key, label in labels.items():
            if module_key in by_key:
                assert by_key[module_key] == label, f"{key} {module_key} label {by_key[module_key]!r}"


def test_sandbox_token_cannot_call_another_category_module(session):
    client, auth = session
    tok = client.post("/api/v1/plugins/admin/sandbox/tax/token", headers=auth)
    assert tok.status_code == 200, tok.text
    headers = {"Authorization": f"Bearer {tok.json()['access_token']}"}
    for path in ("/api/v1/students", "/api/v1/fees", "/api/v1/admissions", "/api/v1/pharmacy/products"):
        res = client.get(path, headers=headers)
        assert res.status_code == 403, f"{path} -> {res.status_code} {res.text}"
