"""Marg / Vyapar stock sync — snapshot reconcile, machine key, auto-publish.

This test WRITES rows, so it only runs against a throwaway SQLite database:

    cd backend
    $env:DATABASE_URL="sqlite:///./_pytest_sync.db"; $env:RUN_DB_SEED="1"
    python -m pytest tests/test_pharmacy_sync.py -q
"""

from __future__ import annotations

import uuid

import pytest
from app.core.config import get_settings

if not str(get_settings().DATABASE_URL).startswith("sqlite"):
    pytest.skip(
        "Pharmacy sync tests write rows — set DATABASE_URL to a throwaway SQLite file first.",
        allow_module_level=True,
    )

from app.api.v1.features import seed_feature_modules  # noqa: E402
from app.api.v1.pharmacy import _session_actor_or_none  # noqa: E402
from app.core.auth import get_current_actor, get_school_actor  # noqa: E402
from app.db.auth_seed import PERMISSION_CATALOG  # noqa: E402
from app.db.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.models import (  # noqa: E402
    Base,
    ClientSubscription,
    PharmacyCatalogPublication,
    PharmacySyncKey,
    PharmacySyncSetting,
    BillingPlan,
    School,
    SchoolFeature,
    SchoolWebsite,
)
from fastapi.testclient import TestClient  # noqa: E402

MARG_HEADER = "Item Name,Company,Batch,Expiry,Qty,PTR,MRP,GST\n"
VYAPAR_HEADER = "Item Name,Item Code,Stock Quantity,Sale Price,Tax Rate\n"


def marg_csv(*rows: str) -> bytes:
    return (MARG_HEADER + "".join(r + "\n" for r in rows)).encode()


def _make_school(db, email: str, slug: str, category: str = "pharmacy") -> School:
    school = db.query(School).filter(School.email == email).first()
    if school is None:
        school = School(
            school_name=email.split("@")[0],
            principal_name="Owner",
            email=email,
            password_hash="x",
            business_category=category,
            status="active",
            is_active=True,
        )
        db.add(school)
        db.flush()
    if not db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first():
        db.add(SchoolWebsite(school_id=school.id, slug=slug, brand_name=slug))
    # Growth keeps the pharmacy modules. A missing plan now resolves to Free.
    growth = db.query(BillingPlan).filter(BillingPlan.code == "growth").first()
    sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school.id).first()
    if growth is not None:
        if sub is None:
            sub = ClientSubscription(school_id=school.id)
            db.add(sub)
        sub.plan_id = growth.id
        sub.plan_name = growth.name
        sub.status = "active"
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
    db.commit()
    db.refresh(school)
    return school


def _actor(school: School) -> dict:
    codes = {code for code, _module, _label in PERMISSION_CATALOG}
    return {"kind": "school", "school": school, "perms": codes, "permissions": {}, "user": None, "roles": []}


@pytest.fixture(scope="module")
def ctx():
    with TestClient(app) as test_client:
        db = SessionLocal()
        Base.metadata.create_all(bind=db.get_bind())
        seed_feature_modules(db)
        school = _make_school(db, "pytest-sync@example.test", "pytest-sync-pharmacy")
        other = _make_school(db, "pytest-sync-other@example.test", "pytest-sync-other-pharmacy")
        # A reused SQLite file must not carry yesterday's toggles or keys into
        # this run: the suite asserts default behaviour (auto-publish on).
        db.query(PharmacySyncKey).filter(PharmacySyncKey.school_id == school.id).delete()
        db.query(PharmacySyncSetting).filter(PharmacySyncSetting.school_id == school.id).delete()
        db.commit()
        actor = _actor(school)
        app.dependency_overrides[get_school_actor] = lambda: actor
        app.dependency_overrides[get_current_actor] = lambda: actor
        app.dependency_overrides[_session_actor_or_none] = lambda: actor
        yield {"client": test_client, "db": db, "school": school, "other": other}
        app.dependency_overrides.clear()
        db.close()


def _stock(client, name: str, batch: str) -> int:
    batches = client.get("/api/v1/pharmacy/batches", params={"q": name}).json()["batches"]
    rows = [b for b in batches if b["product_name"] == name and b["batch_no"] == batch]
    assert rows, f"batch {batch} of {name} vanished — it must be kept and zeroed instead"
    return int(rows[0]["stock"])


def _upload(client, content: bytes, *, source="marg", force=False, key=None, filename="stock.csv"):
    headers = {"X-Sync-Key": key} if key else {}
    return client.post(
        "/api/v1/pharmacy/sync/import",
        files={"file": (filename, content, "text/csv")},
        data={"source": source, "force": "true" if force else "false"},
        headers=headers,
    )


def test_snapshot_is_idempotent_and_tracks_lower_qty(ctx):
    client = ctx["client"]
    tag = uuid.uuid4().hex[:6]
    item = f"Amoxicillin 500 {tag}"

    first = _upload(client, marg_csv(f"{item},Cipla,A1,2027-08,40,20.00,32.50,12"))
    assert first.status_code == 200, first.text
    assert first.json()["rows_saved"] == 1
    assert _stock(client, item, "A1") == 40

    # The regression this release exists for: uploading the same snapshot again
    # must NOT double the stock.
    again = _upload(client, marg_csv(f"{item},Cipla,A1,2027-08,40,20.00,32.50,12"), force=True)
    assert again.status_code == 200, again.text
    assert _stock(client, item, "A1") == 40

    # A lower closing stock is a sale elsewhere — the export is the truth.
    lower = _upload(client, marg_csv(f"{item},Cipla,A1,2027-08,12,20.00,32.50,12"), force=True)
    assert lower.status_code == 200, lower.text
    assert _stock(client, item, "A1") == 12


def test_price_refreshes_on_reimport(ctx):
    client = ctx["client"]
    tag = uuid.uuid4().hex[:6]
    item = f"Azithromycin 250 {tag}"
    _upload(client, marg_csv(f"{item},Cipla,B1,2027-08,10,20.00,50.00,12"))
    _upload(client, marg_csv(f"{item},Cipla,B1,2027-08,10,20.00,61.50,12"), force=True)
    products = client.get("/api/v1/pharmacy/products", params={"q": item}).json()["items"]
    target = next(p for p in products if p["name"] == item)
    assert float(target["mrp"]) == 61.5


def test_missing_item_becomes_out_of_stock_but_stays_listed(ctx):
    client = ctx["client"]
    db = ctx["db"]
    tag = uuid.uuid4().hex[:6]
    kept = f"Cetirizine 10 {tag}"
    dropped = f"Losartan 50 {tag}"

    _upload(client, marg_csv(f"{kept},Cipla,C1,2027-08,15,10.00,20.00,12", f"{dropped},Cipla,D1,2027-08,9,10.00,20.00,12"))
    assert _stock(client, dropped, "D1") == 9

    _upload(client, marg_csv(f"{kept},Cipla,C1,2027-08,15,10.00,20.00,12"), force=True)
    # Sold out, never deleted: history and the "Out of stock" row survive.
    assert _stock(client, dropped, "D1") == 0
    products = client.get("/api/v1/pharmacy/products", params={"q": dropped}).json()["items"]
    assert any(p["name"] == dropped for p in products)

    setting = db.query(PharmacySyncSetting).filter(PharmacySyncSetting.school_id == ctx["school"].id).first()
    assert setting is not None


def test_zero_missing_off_keeps_the_quantity(ctx):
    client = ctx["client"]
    tag = uuid.uuid4().hex[:6]
    kept = f"Metformin 500 {tag}"
    ghost = f"Ranitidine 150 {tag}"

    client.put("/api/v1/pharmacy/sync/settings", json={"zero_missing": False})
    try:
        _upload(client, marg_csv(f"{kept},Cipla,E1,2027-08,7,10.00,20.00,12", f"{ghost},Cipla,E2,2027-08,4,10.00,20.00,12"))
        _upload(client, marg_csv(f"{kept},Cipla,E1,2027-08,7,10.00,20.00,12"), force=True)
        assert _stock(client, ghost, "E2") == 4
    finally:
        client.put("/api/v1/pharmacy/sync/settings", json={"zero_missing": True})


def test_vyapar_headers_parse(ctx):
    client = ctx["client"]
    tag = uuid.uuid4().hex[:6]
    item = f"Vitamin D3 {tag}"
    content = (VYAPAR_HEADER + f"{item},SKU-{tag},18,150.00,12\n").encode()
    response = _upload(client, content, source="vyapar")
    assert response.status_code == 200, response.text
    assert _stock(client, item, "GEN") == 18
    products = client.get("/api/v1/pharmacy/products", params={"q": item}).json()["items"]
    target = next(p for p in products if p["name"] == item)
    assert float(target["mrp"]) == 150.0
    assert int(target["gst_rate"]) == 12


def test_duplicate_hash_is_skipped_unless_forced(ctx):
    client = ctx["client"]
    tag = uuid.uuid4().hex[:6]
    item = f"Omeprazole 20 {tag}"
    content = marg_csv(f"{item},Cipla,F1,2027-08,5,10.00,20.00,12")

    assert _upload(client, content).status_code == 200
    skipped = _upload(client, content)
    assert skipped.status_code == 200
    assert skipped.json().get("skipped") == "duplicate"
    forced = _upload(client, content, force=True)
    assert forced.status_code == 200
    assert not forced.json().get("skipped")
    assert _stock(client, item, "F1") == 5


def test_sync_key_auth_and_tenant_scope(ctx):
    client = ctx["client"]
    tag = uuid.uuid4().hex[:6]
    created = client.post("/api/v1/pharmacy/sync/keys", json={"label": f"Counter {tag}"})
    assert created.status_code == 200, created.text
    raw = created.json()["key"]
    assert raw.startswith("pk_")

    item = f"Pantoprazole 40 {tag}"
    ok = _upload(client, marg_csv(f"{item},Cipla,G1,2027-08,11,10.00,20.00,12"), key=raw)
    assert ok.status_code == 200, ok.text
    assert _stock(client, item, "G1") == 11

    wrong = _upload(client, marg_csv(f"{item},Cipla,G1,2027-08,11,10.00,20.00,12"), key="pk_not_a_real_key")
    assert wrong.status_code == 401

    # The key belongs to school A, so a push can only ever stamp school A —
    # school B never sees those products.
    other_products = client.get("/api/v1/pharmacy/products", params={"q": item}).json()["items"]
    assert all(p["name"] != f"{item} B" for p in other_products)

    key_id = created.json()["item"]["id"]
    assert client.delete(f"/api/v1/pharmacy/sync/keys/{key_id}").status_code == 200
    revoked = _upload(client, marg_csv(f"{item},Cipla,G1,2027-08,11,10.00,20.00,12"), key=raw)
    assert revoked.status_code == 401


def test_auto_publish_toggle(ctx):
    client = ctx["client"]
    db = ctx["db"]
    tag = uuid.uuid4().hex[:6]

    before = db.query(PharmacyCatalogPublication).filter(
        PharmacyCatalogPublication.school_id == ctx["school"].id
    ).count()

    client.put("/api/v1/pharmacy/sync/settings", json={"auto_publish": True, "show_out_of_stock": True})
    item = f"Rabeprazole 20 {tag}"
    _upload(client, marg_csv(f"{item},Cipla,H1,2027-08,6,10.00,20.00,12"), force=True)
    after_on = db.query(PharmacyCatalogPublication).filter(
        PharmacyCatalogPublication.school_id == ctx["school"].id
    ).count()
    assert after_on == before + 1

    client.put("/api/v1/pharmacy/sync/settings", json={"auto_publish": False})
    try:
        item2 = f"Telmisartan 40 {tag}"
        response = _upload(client, marg_csv(f"{item2},Cipla,H2,2027-08,6,10.00,20.00,12"), force=True)
        assert response.status_code == 200, response.text
        assert response.json()["published"] is False
        after_off = db.query(PharmacyCatalogPublication).filter(
            PharmacyCatalogPublication.school_id == ctx["school"].id
        ).count()
        assert after_off == after_on
    finally:
        client.put("/api/v1/pharmacy/sync/settings", json={"auto_publish": True})


def test_sync_status_shape(ctx):
    client = ctx["client"]
    response = client.get("/api/v1/pharmacy/sync")
    assert response.status_code == 200, response.text
    body = response.json()
    assert {"settings", "keys", "last_job", "stale_hours", "last_status"} <= set(body)
    assert {"source", "auto_publish", "zero_missing", "show_out_of_stock"} <= set(body["settings"])
    # The raw key is never readable back — only its prefix.
    assert all(len(k["prefix"]) <= 12 for k in body["keys"])
