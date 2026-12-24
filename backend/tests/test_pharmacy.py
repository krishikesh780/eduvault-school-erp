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

import uuid  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

PRODUCT_NAME = f"Paracetamol 650 {uuid.uuid4().hex[:6]}"

from app.api.v1.features import seed_feature_modules  # noqa: E402
from app.core.auth import get_current_actor, get_school_actor  # noqa: E402
from app.db.auth_seed import PERMISSION_CATALOG  # noqa: E402
from app.db.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.models import Base, BillingPlan, ClientSubscription, School, SchoolFeature, SchoolWebsite  # noqa: E402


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
        for key in ("inventory", "purchases", "sales", "catalog", "compliance"):
            row = (
                db.query(SchoolFeature)
                .filter(SchoolFeature.school_id == school.id, SchoolFeature.module_key == key)
                .first()
            )
            if row:
                row.is_enabled = True
            else:
                db.add(SchoolFeature(school_id=school.id, module_key=key, is_enabled=True))
        # Category modules are sold by the plan. A planless tenant now sits on
        # the Free floor, so this fixture uses Growth, which keeps the pharmacy set.
        growth = db.query(BillingPlan).filter(BillingPlan.code == "growth").first()
        if growth is not None:
            sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school.id).first()
            if sub is None:
                sub = ClientSubscription(school_id=school.id)
                db.add(sub)
            sub.plan_id = growth.id
            sub.plan_name = growth.name
            sub.status = "active"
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


def test_compliance_publish_and_public_page(client):
    # Unpublished → public page 404.
    assert client.get("/api/v1/public/pharmacy/pytest-pharmacy/compliance").status_code == 404

    saved = client.put(
        "/api/v1/pharmacy/compliance",
        json={
            "dl_number": "DL/UP/20B/9999",
            "dl_form": "20",
            "dl_holder_name": "Pytest Pharmacy",
            "pharmacist_name": "Dr. Test",
            "pharmacist_reg_no": "UP-PH-12345",
            "premises_line1": "1 Test Street",
            "premises_city": "Lucknow",
            "premises_state": "Uttar Pradesh",
            "premises_pin": "226001",
            "is_hospital_pharmacy": True,
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["draft"]["dl_number"] == "DL/UP/20B/9999"

    published = client.post("/api/v1/pharmacy/compliance/publish")
    assert published.status_code == 200, published.text
    assert published.json()["is_published"] is True

    public = client.get("/api/v1/public/pharmacy/pytest-pharmacy/compliance")
    assert public.status_code == 200, public.text
    payload = public.json()
    assert payload["compliance"]["dl_number"] == "DL/UP/20B/9999"
    assert payload["is_hospital_pharmacy"] is True
    # Hospital pharmacy forces PTR/PTC/MRP on every stock row.
    assert payload["row_count"] >= 1
    row = payload["rows"][0]
    assert "purchase_rate" in row and "mrp" in row and "sale_rate" in row

    qr = client.get("/api/v1/pharmacy/compliance/qr.png?size=256")
    assert qr.status_code == 200 and qr.content[:8] == b"\x89PNG\r\n\x1a\n"

    assert client.post("/api/v1/pharmacy/compliance/unpublish").status_code == 200
    assert client.get("/api/v1/public/pharmacy/pytest-pharmacy/compliance").status_code == 404


def test_marg_csv_auto_import(client):
    csv_bytes = (
        "Item Name,Company,Batch,Expiry,Qty,PTR,MRP,GST\r\n"
        "Rabeprazole 20,Sun Pharma,RB7,09/2028,30,45.10,62.00,12\r\n"
        "Montelukast 10,Cipla,MK2,11/2027,25,80.00,112.00,12\r\n"
    ).encode("utf-8")
    res = client.post(
        "/api/v1/pharmacy/imports/marg",
        files={"file": ("marg-stock.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200, res.text
    assert res.json()["rows_saved"] == 2

    products = client.get("/api/v1/pharmacy/products?q=Rabeprazole").json()["items"]
    assert products, "Marg product should exist"
    batches = client.get(f"/api/v1/pharmacy/products/{products[0]['id']}/batches").json()["batches"]
    assert any(b["batch_no"] == "RB7" and b["stock"] == 30 for b in batches)


def test_pdf_auto_import_bill(client):
    fitz = pytest.importorskip("fitz")
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((40, 60), "Auto Supplier  Bill No: AUTO-1", fontsize=10)
    page.insert_text((40, 90), "Azithromycin 500   AZ7   10/2028   20   90.00   118.00", fontsize=10)
    buf = io.BytesIO()
    doc.save(buf)
    doc.close()

    res = client.post(
        "/api/v1/pharmacy/imports",
        files={"file": ("bill.pdf", buf.getvalue(), "application/pdf")},
        data={"auto": "true"},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data.get("auto") is True
    assert data["purchase"]["item_count"] >= 1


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
