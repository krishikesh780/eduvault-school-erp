"""Create one real, published pharmacy tenant for end-to-end FSDA testing.

Jagdamba Medical Store (जगदंबा मेडिकल स्टोर), CHC Hospital Road, Partawal Bazar,
District Maharajganj, Uttar Pradesh - 273301.

Everything goes through the production helpers (`build_website_for_school`,
`apply_plan_entitlements`, the catalog/compliance builders) so the seeded store
is byte-identical to a store configured by hand from the dashboard. Licence and
pharmacist values are clearly marked DEMO placeholders; store-specific details
must be replaced from Compliance & Licences before the poster is printed for a
real counter.

Idempotent: a second run reports zero changes.

Usage (from backend/):
    python scripts/seed_pharmacy_demo.py
"""
from __future__ import annotations

import json
import os
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.v1.features import seed_feature_modules  # noqa: E402
from app.api.v1.pharmacy import (  # noqa: E402
    _build_catalog_rows,
    _catalog_settings,
    _compliance_draft,
    _compliance_profile,
)
from app.api.v1.website import build_website_for_school  # noqa: E402
from app.core.audit import write_audit  # noqa: E402
from app.core.auth import hash_password  # noqa: E402
from app.core.plans import apply_plan_entitlements  # noqa: E402
from app.db.auth_seed import seed_rbac  # noqa: E402
from app.db.database import SessionLocal, init_db  # noqa: E402
from app.models.models import (  # noqa: E402
    BillingPlan,
    ClientSubscription,
    PharmacyBatch,
    PharmacyCatalogPublication,
    PharmacyProduct,
    School,
    SchoolWebsite,
)

EMAIL = "jagdamba@eduvault.in"
PASSWORD = (os.environ.get("SEED_PHARMACY_PASSWORD") or "").strip()
SLUG = "jagdamba-medical-store"
PHONE = "+91 85744 11585"
ADDRESS = "CHC Hospital Road, Partawal Bazar, District Maharajganj, Uttar Pradesh - 273301"
HOURS = "Monday - Sunday . 8:00 AM - 10:00 PM"

# (name, generic, brand, category, pack, gst, mrp, ptr, qty, expiry, batch)
STOCK = [
    ("Dolo 650 Tablet", "Paracetamol 650 mg", "Micro Labs", "Tablet", "15 tab", 12, 34.50, 27.00, 240, "2027-08", "DLB2708A"),
    ("Azithral 500 Tablet", "Azithromycin 500 mg", "Alembic", "Tablet", "5 tab", 12, 132.00, 104.00, 90, "2027-11", "AZB2711C"),
    ("Pan 40 Tablet", "Pantoprazole 40 mg", "Alkem", "Tablet", "15 tab", 12, 168.00, 132.00, 120, "2028-02", "PNB2802D"),
    ("Glycomet GP 1 Tablet", "Metformin 500 mg + Glimepiride 1 mg", "USV", "Tablet", "15 tab", 12, 152.00, 121.00, 80, "2027-12", "GGB2712E"),
    ("Amlokind 5 Tablet", "Amlodipine 5 mg", "Mankind", "Tablet", "30 tab", 12, 42.00, 33.00, 150, "2028-04", "AMB2804F"),
    ("Telma 40 Tablet", "Telmisartan 40 mg", "Glenmark", "Tablet", "15 tab", 12, 128.00, 102.00, 110, "2028-01", "TLB2801G"),
    ("Atorva 10 Tablet", "Atorvastatin 10 mg", "Zydus", "Tablet", "15 tab", 12, 96.00, 76.00, 100, "2028-03", "ATB2803H"),
    ("Cetrizine 10 Tablet", "Cetirizine 10 mg", "Cipla", "Tablet", "10 tab", 12, 24.00, 18.00, 200, "2028-06", "CTB2806I"),
    ("Montair-LC Tablet", "Montelukast 10 mg + Levocetirizine 5 mg", "Cipla", "Tablet", "15 tab", 12, 218.00, 174.00, 70, "2028-05", "MLB2805J"),
    ("Crocin Advance Tablet", "Paracetamol 500 mg", "GSK", "Tablet", "20 tab", 12, 30.00, 24.00, 180, "2028-07", "CRB2807K"),
    ("Augmentin 625 Duo Tablet", "Amoxycillin 500 mg + Clavulanic acid 125 mg", "GSK", "Tablet", "10 tab", 12, 224.00, 179.00, 60, "2027-10", "AGB2710L"),
    ("Omez 20 Capsule", "Omeprazole 20 mg", "Dr Reddy's", "Capsule", "15 cap", 12, 88.00, 70.00, 95, "2028-02", "OMB2802M"),
    ("Moxikind-CV 625 Tablet", "Amoxycillin 500 mg + Clavulanic acid 125 mg", "Mankind", "Tablet", "10 tab", 12, 198.00, 158.00, 75, "2027-09", "MXB2709N"),
    ("Combiflam Tablet", "Ibuprofen 400 mg + Paracetamol 325 mg", "Sanofi", "Tablet", "20 tab", 12, 46.00, 37.00, 160, "2028-08", "CFB2808O"),
    ("Meftal Spas Tablet", "Mefenamic acid 250 mg + Dicyclomine 10 mg", "Blue Cross", "Tablet", "10 tab", 12, 56.00, 45.00, 88, "2028-04", "MFB2804P"),
    ("Shelcal 500 Tablet", "Calcium carbonate 500 mg + Vitamin D3", "Torrent", "Tablet", "15 tab", 12, 138.00, 110.00, 90, "2028-09", "SHB2809Q"),
    ("Vitamin D3 60K Capsule", "Cholecalciferol 60000 IU", "Cadila", "Capsule", "4 cap", 12, 92.00, 74.00, 85, "2028-06", "VDB2806R"),
    ("Ascoril LS Syrup", "Ambroxol + Levosalbutamol + Guaifenesin", "Glenmark", "Syrup", "100 ml", 12, 138.00, 111.00, 55, "2027-09", "ASB2709S"),
    ("Zincovit Syrup", "Multivitamin + Zinc", "Apex Labs", "Syrup", "200 ml", 12, 118.00, 94.00, 45, "2027-11", "ZCB2711T"),
    ("ORS Powder Orange", "Oral Rehydration Salts", "FDC", "Powder", "21.8 g sachet", 5, 22.00, 17.00, 200, "2028-10", "ORB2810U"),
    ("Betadine Ointment", "Povidone Iodine 5%", "Win-Medicare", "Ointment", "20 g", 12, 78.00, 62.00, 65, "2028-03", "BTB2803V"),
    ("Soframycin Skin Cream", "Framycetin sulphate 1%", "Sanofi", "Cream", "30 g", 12, 68.00, 54.00, 50, "2028-05", "SFB2805W"),
    ("Human Mixtard 30/70 Injection", "Insulin Human 100 IU/ml", "Novo Nordisk", "Injection", "10 ml vial", 5, 178.00, 148.00, 24, "2027-12", "MIB2712X"),
    ("Refresh Tears Eye Drops", "Carboxymethylcellulose 0.5%", "Allergan", "Drops", "10 ml", 12, 142.00, 114.00, 40, "2028-01", "RTB2801Y"),
    ("Volini Gel", "Diclofenac + Linseed oil + Menthol", "Sun Pharma", "Gel", "30 g", 12, 132.00, 106.00, 55, "2028-07", "VLB2807Z"),
    ("Digene Gel Mint", "Antacid suspension", "Abbott", "Gel", "200 ml", 12, 128.00, 102.00, 48, "2027-10", "DGB2710A"),
]

def _paise(rupees: float) -> int:
    return int(round(float(rupees) * 100))


def _ensure_school(db) -> tuple[School, bool]:
    school = db.query(School).filter(School.email == EMAIL).first()
    if school is not None:
        return school, False
    school = School(
        school_name="Jagdamba Medical Store",
        principal_name="Demo Proprietor",
        email=EMAIL,
        password_hash=hash_password(PASSWORD),
        phone=PHONE,
        city="Maharajganj",
        board="",
        affiliation_no="UP-MDG-20B-DEMO-273301",
        school_code="JM-273301",
        role="school",
        business_category="pharmacy",
        is_demo=True,
        is_active=True,
        status="active",
        approved_at=datetime.now(timezone.utc),
    )
    db.add(school)
    db.commit()
    db.refresh(school)
    return school, True


def _ensure_growth_plan(db, school: School) -> bool:
    """Pin the store on Growth so every pharmacy module is entitled.

    Free only grants overview/website/notices, which would 403 inventory,
    purchases, sales, catalog and compliance.
    """
    plan = db.query(BillingPlan).filter(BillingPlan.code == "growth").first()
    if plan is None:
        return False
    sub = db.query(ClientSubscription).filter(ClientSubscription.school_id == school.id).first()
    if sub is not None and sub.plan_id == plan.id:
        return False
    if sub is None:
        sub = ClientSubscription(school_id=school.id)
        db.add(sub)
    sub.plan_id = plan.id
    sub.plan_name = plan.name
    sub.price_minor = plan.price_minor or 0
    sub.billing_cycle = plan.billing_cycle or "monthly"
    sub.status = "active"
    sub.seats = 2
    db.commit()
    apply_plan_entitlements(db, school.id)
    return True


def _ensure_site(db, school: School) -> tuple[SchoolWebsite, bool]:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    changed = False
    if site is None:
        site = build_website_for_school(
            db,
            school,
            brand_name="Jagdamba Medical Store",
            slug=SLUG,
            theme_key="pharmacy-care",
            tagline="जगदंबा मेडिकल स्टोर . Genuine medicines, every day",
            hero_title="Your trusted medical store in Partawal Bazar",
            hero_subtitle=(
                "Licensed drug store on CHC Hospital Road. Weekly updated medicine stock with printed MRP, "
                "PTR where applicable, and a registered pharmacist on the counter from 8:00 AM to 10:00 PM, "
                "all seven days."
            ),
            address=ADDRESS,
            school_hours=HOURS,
            whatsapp=PHONE,
            publish=True,
            only_empty=True,
        )
        site.email = "jagdamba.medicalstore@gmail.com"
        db.commit()
        db.refresh(site)
        return site, True
    if not site.is_published:
        site.is_published = True
        site.request_status = "published"
        changed = True
    if site.brand_name != "Jagdamba Medical Store":
        site.brand_name = "Jagdamba Medical Store"
        changed = True
    if changed:
        db.commit()
        db.refresh(site)
    return site, changed


def _ensure_stock(db, school: School) -> int:
    changed = 0
    for name, generic, brand, category, pack, gst, mrp, ptr, qty, expiry, batch_no in STOCK:
        product = (
            db.query(PharmacyProduct)
            .filter(
                PharmacyProduct.school_id == school.id,
                PharmacyProduct.name == name,
                PharmacyProduct.brand == brand,
                PharmacyProduct.pack_size == pack,
            )
            .first()
        )
        if product is None:
            product = PharmacyProduct(
                school_id=school.id,
                name=name,
                generic_name=generic,
                brand=brand,
                category=category,
                pack_size=pack,
                gst_rate=gst,
                mrp_minor=_paise(mrp),
            )
            db.add(product)
            db.flush()
            changed += 1
        lot = (
            db.query(PharmacyBatch)
            .filter(
                PharmacyBatch.school_id == school.id,
                PharmacyBatch.product_id == product.id,
                PharmacyBatch.batch_no == batch_no,
                PharmacyBatch.expiry == expiry,
            )
            .first()
        )
        if lot is None:
            db.add(
                PharmacyBatch(
                    school_id=school.id,
                    product_id=product.id,
                    batch_no=batch_no,
                    expiry=expiry,
                    purchase_rate_minor=_paise(ptr),
                    mrp_minor=_paise(mrp),
                    qty_in=qty,
                    qty_out=0,
                    source="manual",
                )
            )
            changed += 1
    if changed:
        db.commit()
    return changed


def _ensure_compliance(db, school: School, site: SchoolWebsite) -> bool:
    profile = _compliance_profile(db, school.id)
    if profile.is_published:
        return False
    profile.dl_number = "UP-MDG-20B-DEMO-273301"
    profile.dl_form = "20/21"
    profile.dl_holder_name = "Demo Proprietor, Jagdamba Medical Store"
    profile.dl_issuing_authority = "Chief Medical Officer, Maharajganj (UP FSDA)"
    profile.dl_valid_from = "2024-01"
    profile.dl_valid_to = "2029-12"
    profile.pharmacist_name = "Demo Pharmacist (replace with your registered pharmacist)"
    profile.pharmacist_reg_no = "UP-PH-DEMO-0001"
    profile.pharmacist_council = "Uttar Pradesh Pharmacy Council, Lucknow"
    profile.pharmacist_valid_from = "2024-01"
    profile.pharmacist_valid_to = "2029-12"
    profile.premises_line1 = "CHC Hospital Road, Partawal Bazar"
    profile.premises_line2 = "District Maharajganj"
    profile.premises_city = "Maharajganj"
    profile.premises_state = "Uttar Pradesh"
    profile.premises_pin = "273301"
    profile.premises_phone = PHONE
    profile.is_hospital_pharmacy = False
    profile.is_published = True
    profile.published_json = json.dumps(_compliance_draft(profile), ensure_ascii=False)
    profile.published_at = datetime.now(timezone.utc)
    profile.published_by = "seed script"
    db.commit()
    write_audit(
        db,
        "pharmacy.compliance.published",
        school_id=school.id,
        target=site.slug,
        meta={"source": "seed_pharmacy_demo"},
    )
    db.commit()
    return True


def _ensure_catalog(db, school: School, site: SchoolWebsite) -> bool:
    current = (
        db.query(PharmacyCatalogPublication)
        .filter(
            PharmacyCatalogPublication.school_id == school.id,
            PharmacyCatalogPublication.is_current.is_(True),
        )
        .first()
    )
    if current is not None:
        return False
    settings = _catalog_settings(db, school.id)
    rows = _build_catalog_rows(db, school, settings)
    if not rows:
        raise SystemExit("No stock rows to publish — add batches before publishing the price list.")
    previous = (
        db.query(PharmacyCatalogPublication)
        .filter(PharmacyCatalogPublication.school_id == school.id)
        .order_by(PharmacyCatalogPublication.version.desc())
        .first()
    )
    version = int(previous.version or 0) + 1 if previous else 1
    db.add(
        PharmacyCatalogPublication(
            school_id=school.id,
            token=secrets.token_urlsafe(16),
            version=version,
            is_current=True,
            published_by="seed script",
            published_json=json.dumps(
                {
                    "settings": settings,
                    "rows": rows,
                    "published_at": datetime.now(timezone.utc).isoformat(),
                    "slug": site.slug,
                },
                ensure_ascii=False,
            ),
        )
    )
    db.commit()
    write_audit(
        db,
        "pharmacy.catalog.published",
        school_id=school.id,
        target=site.slug,
        meta={"source": "seed_pharmacy_demo", "version": version, "rows": len(rows)},
    )
    db.commit()
    return True


def main() -> None:
    if not PASSWORD:
        raise SystemExit("SEED_PHARMACY_PASSWORD must be set in the environment.")
    init_db()
    db = SessionLocal()
    try:
        seed_feature_modules(db)
        seed_rbac(db)
        db.commit()

        school, created = _ensure_school(db)
        plan_changed = _ensure_growth_plan(db, school)
        site, site_changed = _ensure_site(db, school)
        stock_changed = _ensure_stock(db, school)
        compliance_changed = _ensure_compliance(db, school, site)
        catalog_changed = _ensure_catalog(db, school, site)

        changes = sum(
            bool(flag)
            for flag in (created, plan_changed, site_changed, stock_changed, compliance_changed, catalog_changed)
        )
        rows = _build_catalog_rows(db, school, _catalog_settings(db, school.id))
        base = "http://localhost:5176"
        print("\nJagdamba Medical Store — pharmacy tenant seed")
        print(f"  changes           : {changes} ({'created' if created else 'already existed'})")
        print(f"  tenant id         : {school.id}")
        print(f"  login             : {EMAIL} (password from SEED_PHARMACY_PASSWORD)")
        print(f"  public site       : {base}/pharmacy/{site.slug}")
        print(f"  compliance page   : {base}/pharmacy/{site.slug}/compliance")
        print(f"  price list        : {base}/pharmacy/{site.slug}/catalog")
        print(f"  compliance QR     : /api/v1/public/pharmacy/{site.slug}/compliance/qr.png")
        print(f"  catalog QR        : /api/v1/public/pharmacy/{site.slug}/catalog/qr.png")
        print(f"  stock rows        : {len(rows)} published in the price list")
        if changes == 0:
            print("  result            : nothing to do (idempotent)")
    finally:
        db.close()


if __name__ == "__main__":
    main()
