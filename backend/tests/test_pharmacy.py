"""Pharmacy vertical: stock, bills, PDF import, publish/QR and tenant guards.

This test WRITES rows, so it only runs against a throwaway SQLite database:

    cd backend
    $env:DATABASE_URL="sqlite:///./_pytest_pharmacy.db"; $env:RUN_DB_SEED="1"
    python -m pytest tests/test_pharmacy.py -q
"""

from __future__ import annotations

import io

import pytest

from app.core.config import get_settings

if not str(get_settings().DATABASE_URL).startswith("sqlite"):
    pytest.skip(
        "Pharmacy tests write rows — set DATABASE_URL to a throwaway SQLite file first.",
        allow_module_level=True,
    )

from fastapi.testclient import TestClient  # noqa: E402
import uuid  # noqa: E402

PRODUCT_NAME = f"Paracetamol 650 {uuid.uuid4().hex[:6]}"

from app.api.v1.features import seed_feature_modules  # noqa: E402
from app.core.auth import get_current_actor, get_school_actor  # noqa: E402
from app.db.auth_seed import PERMISSION_CATALOG  # noqa: E402
from app.db.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.models import Base, School, SchoolFeature, SchoolWebsite  # noqa: E402


@pytest.fixture(scope="module")
def client():
    # Enter the app first so startup backfills only pre-existing tenants; the
    # fixture school is created afterwards and therefore has no plan constraint.
    with TestClient(app) as test_client:
        db = SessionLocal()
        Base.metadata.create_all(bind=db.get_bind())
        seed_feature_modules(db)
        school = db.query(School).filter(School.email == "pytest-pharmacy@example.test").first()
        if school is None:
            school = School(
                school_name="Pytest Pharmacy",
                principal_name="Owner",
                email="pytest-pharmacy@example.test",
                password_hash="x",
                business_category="pharmacy",
                status="active",
                is_active=True,
            )
            db.add(school)
            db.flush()
        if not db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first():
            db.add(SchoolWebsite(school_id=school.id, slug="pytest-pharmacy", brand_name="Pytest Pharmacy"))
        for key in ("inventory", "purchases", "sales", "catalog"):
            row = (
                db.query(SchoolFeature)
                .filter(SchoolFeature.school_id == school.id, SchoolFeature.module_key == key)
                .first()
            )
            if row:
                row.is_enabled = True
            else:
                db.add(SchoolFeature(school_id=school.id, module_key=key, is_enabled=True))
        db.commit()
        db.refresh(school)
        codes = {code for code, _module, _label in PERMISSION_CATALOG}
        actor = {"kind": "school", "school": school, "perms": codes, "permissions": {}, "user": None, "roles": []}
        app.dependency_overrides[get_school_actor] = lambda: actor
        app.dependency_overrides[get_current_actor] = lambda: actor
        yield test_client
        app.dependency_overrides.clear()
        db.close()


def test_stock_purchase_sale_and_public_catalog(client):
    product = client.post(
        "/api/v1/pharmacy/products",
        json={"name": PRODUCT_NAME, "brand": "Cipla", "mrp": 32.5, "gst_rate": 12},
    ).json()["product"]
    pid = product["id"]

    batch = client.post(
        f"/api/v1/pharmacy/products/{pid}/batches",
        json={"batch_no": "B1", "expiry": "2027-08", "qty": 100, "purchase_rate": 21.4, "mrp": 32.5},
    )
    assert batch.status_code == 200

    purchase = client.post(
        "/api/v1/pharmacy/purchases",
        json={
            "bill_no": "SUP-1",
            "supplier_name": "MedDist",
            "items": [{"product_id": pid, "name": PRODUCT_NAME, "batch_no": "B2", "expiry": "2028-01", "qty": 50, "purchase_rate": 20, "mrp": 32.5}],
        },
    )
    assert purchase.status_code == 200, purchase.text

    batches = client.get("/api/v1/pharmacy/batches").json()["batches"]
    target = next(b for b in batches if b["batch_no"] == "B1")
    sale = client.post("/api/v1/pharmacy/sales", json={"items": [{"batch_id": target["id"], "qty": 3}]})
    assert sale.status_code == 200, sale.text
    assert sale.json()["sale"]["total"] > 0

    after = client.get(f"/api/v1/pharmacy/products/{pid}/batches").json()["batches"]
    b1 = next(b for b in after if b["batch_no"] == "B1")
    assert b1["stock"] == 97

    # Draft is private; the public page only exists after publish.
    assert client.get("/api/v1/public/pharmacy/pytest-pharmacy/catalog").status_code == 404
    published = client.post("/api/v1/pharmacy/catalog/publish")
    assert published.status_code == 200, published.text
    public = client.get("/api/v1/public/pharmacy/pytest-pharmacy/catalog")
    assert public.status_code == 200
    payload = public.json()
    assert payload["row_count"] >= 1
    # Purchase rate stays hidden unless the store opts in.
    assert "purchase_rate" not in payload["rows"][0]

    qr = client.get("/api/v1/pharmacy/catalog/qr.png?size=256")
    assert qr.status_code == 200 and qr.content[:8] == b"\x89PNG\r\n\x1a\n"

    assert client.post("/api/v1/pharmacy/catalog/unpublish").status_code == 200
    assert client.get("/api/v1/public/pharmacy/pytest-pharmacy/catalog").status_code == 404


def test_pdf_import_extracts_rows(client):
    fitz = pytest.importorskip("fitz")
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((40, 60), "MedDist GST Invoice  Bill No: SUP-9", fontsize=10)
    y = 90
    for name, batch, exp, qty, rate, mrp in [
        ("Amoxicillin 500", "AX9", "12/2027", 40, 55.5, 78.0),
        ("Cetirizine 10", "CZ3", "05/2028", 100, 12.0, 18.5),
    ]:
        page.insert_text((40, y), f"{name}   {batch}   {exp}   {qty}   {rate}   {mrp}", fontsize=10)
        y += 18
    buf = io.BytesIO()
    doc.save(buf)
    doc.close()

    res = client.post(
        "/api/v1/pharmacy/imports",
        files={"file": ("bill.pdf", buf.getvalue(), "application/pdf")},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert len(data["rows"]) >= 2
    assert data["job"]["status"] == "parsed"

    committed = client.post(f"/api/v1/pharmacy/imports/{data['job']['id']}/commit", json={})
    assert committed.status_code == 200, committed.text
    assert committed.json()["purchase"]["item_count"] >= 2


def test_sale_cannot_exceed_stock(client):
    products = client.get("/api/v1/pharmacy/products?q=Cetirizine").json()["items"]
    assert products, "imported product should exist"
    batches = client.get(f"/api/v1/pharmacy/products/{products[0]['id']}/batches").json()["batches"]
    batch = next(b for b in batches if b["stock"] > 0)
    res = client.post(
        "/api/v1/pharmacy/sales",
        json={"items": [{"batch_id": batch["id"], "qty": batch["stock"] + 5}]},
    )
    assert res.status_code == 400
    assert "left" in res.text.lower()
