"""Plugin manifests — the technical contract of every client module.

A "plugin" here is one `FeatureModule` key. The registry row already says what
the sidebar shows; the manifest adds what the *platform* needs in order to
prove a plugin works before a client ever sees it:

    tables       DB tables the plugin owns (must exist → migration ran)
    permissions  permission codes it enforces (must be in the global catalog)
    api_prefixes API paths it mounts (must be present on the running app)
    page         tenant UI route the Super Admin opens to test it
    probe        optional deep check (dependency / data sanity)

Category membership is NOT duplicated here: `WebsiteCategory.config_json`
(`module_keys` / `modules`) stays the single source of truth, so adding a
vertical module is still one catalog edit, never a code branch.

Adding a future plugin = add its manifest entry + tables + permission codes +
router + page. The Plugins console then tests and assigns it with no new UI.
"""

from __future__ import annotations

from typing import Any, Callable, Dict, List, Optional

# module_key -> contract
PLUGIN_MANIFESTS: Dict[str, Dict[str, Any]] = {
    "overview": {
        "title": "Overview",
        "summary": "KPI dashboard for the signed-in business.",
        "tables": [],
        "permissions": [],
        "api_prefixes": ["/api/v1/dashboard"],
        "page": "/dashboard",
    },
    "admissions": {
        "title": "Admissions Pipeline",
        "summary": "Enquiry → application → 1-click enrolment, with walk-in capture.",
        "tables": ["admission_applications"],
        "permissions": ["admissions.read", "admissions.write", "admissions.enroll"],
        "api_prefixes": ["/api/v1/admissions"],
        "page": "/admissions",
        # The console renders this form generically and posts it with a scoped
        # sandbox token, so the real tenant endpoint stays the only write path.
        "form": {
            "create": "/admissions",
            "list": "/admissions",
            "items_key": "items",
            "title": "Admission application",
            "submit_label": "Save application",
            "columns": [
                {"key": "application_no", "label": "Application"},
                {"key": "student_name", "label": "Student"},
                {"key": "applying_class", "label": "Class"},
                {"key": "parent_name", "label": "Parent"},
                {"key": "phone", "label": "Phone"},
                {"key": "status", "label": "Status"},
            ],
            "fields": [
                {"name": "student_name", "label": "Student name", "type": "text", "required": True, "placeholder": "Aarav Sharma"},
                {"name": "dob", "label": "Date of birth", "type": "date"},
                {"name": "gender", "label": "Gender", "type": "select", "options": ["Male", "Female", "Other"], "default": "Male"},
                {"name": "applying_class", "label": "Applying for class", "type": "text", "required": True, "placeholder": "Class V"},
                {"name": "academic_session", "label": "Academic session", "type": "text", "default": "2026–27"},
                {"name": "parent_name", "label": "Parent / guardian name", "type": "text", "required": True},
                {"name": "phone", "label": "Phone", "type": "tel", "required": True, "placeholder": "9876543210"},
                {"name": "email", "label": "Email", "type": "email"},
                {"name": "address", "label": "Address", "type": "textarea", "rows": 2},
                {"name": "previous_school", "label": "Previous school", "type": "text"},
                {
                    "name": "source",
                    "label": "Source",
                    "type": "select",
                    "options": ["walk_in", "school_website", "phone", "referral"],
                    "default": "walk_in",
                },
                {"name": "notes", "label": "Notes", "type": "textarea", "rows": 2},
            ],
        },
    },
    "students": {
        "title": "Directory & Records",
        "summary": "Searchable student/customer directory with CSV export.",
        "tables": ["students"],
        "permissions": ["students.read", "students.write", "students.export"],
        "api_prefixes": ["/api/v1/students"],
        "page": "/students",
    },
    "attendance": {
        "title": "Attendance Register",
        "summary": "Daily class-wise marking with bulk save and summaries.",
        "tables": ["attendance_records"],
        "permissions": ["attendance.read", "attendance.write"],
        "api_prefixes": ["/api/v1/attendance"],
        "page": "/attendance",
    },
    "fees": {
        "title": "Fee / Invoice Register",
        "summary": "Ledger, receipts and collection with per-item fee heads.",
        "tables": ["fee_payments", "fee_configurations"],
        "permissions": ["fees.read", "fees.write", "fees.collect"],
        "api_prefixes": ["/api/v1/fees"],
        "page": "/fees",
    },
    "automation": {
        "title": "Payment Reminder Automation",
        "summary": "Scheduled email/WhatsApp reminders for outstanding balances.",
        "tables": ["fee_reminder_settings", "fee_reminder_logs"],
        "permissions": ["fees.write"],
        "api_prefixes": ["/api/v1/automation"],
        "page": "/automation",
    },
    "website": {
        "title": "My Website",
        "summary": "Public site, themes, media uploads and hosting.",
        "tables": ["school_websites", "website_themes"],
        "permissions": ["website.read", "website.manage"],
        "api_prefixes": ["/api/v1/website", "/api/v1/public/school", "/api/v1/media"],
        "page": "/website-setup",
    },
    "notices": {
        "title": "Announcement / Update",
        "summary": "Publish announcements and updates to the public site.",
        "tables": ["school_notices"],
        "permissions": ["notices.read", "notices.write"],
        "api_prefixes": ["/api/v1/notices"],
        "page": "/notices",
    },
    "inquiries": {
        "title": "Lead / Enquiry",
        "summary": "Contact, consultation and admission forms with inbox, reply and convert.",
        "tables": ["website_inquiries"],
        "permissions": ["inquiries.read", "inquiries.write"],
        "api_prefixes": ["/api/v1/website/inquiries", "/api/v1/website/admin"],
        "page": "/inquiries",
    },
    "staff": {
        "title": "Staff & Roles",
        "summary": "Invite staff, assign roles and permission codes for this tenant.",
        "tables": ["school_staff_members"],
        "permissions": ["staff.read", "staff.write"],
        "api_prefixes": ["/api/v1/staff", "/api/v1/school/roles"],
        "page": "/staff",
    },
    # ── Pharmacy vertical ──────────────────────────────────────────────────
    "inventory": {
        "title": "Stock & Batches",
        "summary": "Medicine master with batch-wise stock, expiry and low-stock alerts.",
        "tables": ["pharmacy_products", "pharmacy_batches", "pharmacy_sync_settings", "pharmacy_sync_keys"],
        "permissions": ["inventory.read", "inventory.write"],
        "api_prefixes": [
            "/api/v1/pharmacy/products",
            "/api/v1/pharmacy/batches",
            "/api/v1/pharmacy/stats",
            "/api/v1/pharmacy/sync",
        ],
        "page": "/pharmacy/inventory",
        "probe": "pharmacy_stock",
        "form": {
            "create": "/pharmacy/products",
            "list": "/pharmacy/products",
            "items_key": "items",
            "title": "Medicine / product",
            "submit_label": "Save product",
            "columns": [
                {"key": "name", "label": "Product"},
                {"key": "brand", "label": "Brand"},
                {"key": "category", "label": "Category"},
                {"key": "pack_size", "label": "Pack"},
                {"key": "mrp", "label": "MRP"},
                {"key": "stock", "label": "Stock"},
            ],
            "fields": [
                {"name": "name", "label": "Product name", "type": "text", "required": True, "placeholder": "Paracetamol 650"},
                {"name": "brand", "label": "Brand / manufacturer", "type": "text", "placeholder": "Cipla"},
                {
                    "name": "category",
                    "label": "Category",
                    "type": "select",
                    "options": ["Tablet", "Capsule", "Syrup", "Injection", "Ointment", "Drops", "Other"],
                    "default": "Tablet",
                },
                {"name": "pack_size", "label": "Pack size", "type": "text", "placeholder": "10 tablets"},
                {"name": "hsn", "label": "HSN code", "type": "text"},
                {"name": "gst_rate", "label": "GST %", "type": "number", "min": 0, "max": 28, "default": 12},
                {"name": "mrp", "label": "MRP (₹)", "type": "number", "min": 0, "step": "0.01"},
                {"name": "barcode", "label": "Barcode", "type": "text"},
            ],
        },
    },
    "purchases": {
        "title": "Purchase Bills & PDF Import",
        "summary": "Supplier bills, PDF extraction with mandatory review, batch upsert.",
        "tables": ["pharmacy_purchases", "pharmacy_purchase_items", "pharmacy_import_jobs"],
        "permissions": ["purchases.read", "purchases.write"],
        "api_prefixes": ["/api/v1/pharmacy/purchases", "/api/v1/pharmacy/imports"],
        "page": "/pharmacy/purchases",
        "probe": "pharmacy_pdf",
    },
    "sales": {
        "title": "Sales Bills",
        "summary": "Counter billing that draws stock from the chosen batch.",
        "tables": ["pharmacy_sales", "pharmacy_sale_items"],
        "permissions": ["sales.read", "sales.write"],
        "api_prefixes": ["/api/v1/pharmacy/sales"],
        "page": "/pharmacy/sales",
    },
    "catalog": {
        "title": "Public Price List & QR",
        "summary": "Draft → publish snapshot, per-field visibility and a scannable QR list.",
        "tables": ["pharmacy_catalog_settings", "pharmacy_catalog_publications"],
        "permissions": ["catalog.read", "catalog.publish"],
        "api_prefixes": ["/api/v1/pharmacy/catalog", "/api/v1/public/pharmacy"],
        "page": "/pharmacy/catalog",
        "probe": "pharmacy_qr",
    },
    "compliance": {
        "title": "UP FSDA Compliance & Licences",
        "summary": "Drug licence, registered pharmacist, premises, weekly stock and hospital PTR/PTC disclosures.",
        "tables": ["pharmacy_compliance_profiles"],
        "permissions": ["compliance.read", "compliance.write"],
        "api_prefixes": ["/api/v1/pharmacy/compliance", "/api/v1/public/pharmacy"],
        "page": "/pharmacy/compliance",
    },
}

STAGES = ("draft", "testing", "live")
_STAGE_SEVERITY = {"draft": 0, "testing": 1, "live": 2}

# Sandbox tenants created by the Plugins console are real School rows (so the
# product can be exercised end-to-end) but must never count as clients.
SANDBOX_EMAIL_PREFIX = "sandbox."


def is_sandbox_school(school: Any) -> bool:
    return str(getattr(school, "email", "") or "").lower().startswith(SANDBOX_EMAIL_PREFIX)


def manifest_for(module_key: str) -> Optional[Dict[str, Any]]:
    return PLUGIN_MANIFESTS.get(module_key)


def default_stage(is_core: bool) -> str:
    """Shipped core modules are live; vertical plugins start in testing."""
    return "live" if is_core else "testing"


def stage_of(module_key: str, is_core: bool, config: Dict[str, Any]) -> str:
    stage = str((config or {}).get("plugin_stage") or "").strip().lower()
    return stage if stage in STAGES else default_stage(is_core)


def stage_rank(stage: str) -> int:
    return _STAGE_SEVERITY.get((stage or "").lower(), 0)


def plugin_tables(module_key: str) -> List[str]:
    return list((manifest_for(module_key) or {}).get("tables") or [])


def plugin_permissions(module_key: str) -> List[str]:
    return list((manifest_for(module_key) or {}).get("permissions") or [])


_FORM_KEYS = ("create", "list", "items_key", "title", "submit_label", "columns", "fields")


def plugin_form(module_key: str) -> Optional[Dict[str, Any]]:
    """Whitelisted test-form spec for a plugin, or None when it has no form.

    The console only ever sees these keys, so a manifest can never leak server
    details (models, probes, table names) into the browser bundle.
    """
    form = (manifest_for(module_key) or {}).get("form")
    if not isinstance(form, dict) or not form.get("create") or not form.get("fields"):
        return None
    out = {k: form[k] for k in _FORM_KEYS if k in form}
    out.setdefault("items_key", "items")
    out.setdefault("columns", [])
    out.setdefault("title", "Record")
    out.setdefault("submit_label", "Save record")
    return out


# ── Optional deep probes: return (ok, detail) ──────────────────────────────

def _probe_pharmacy_stock(db: Any) -> tuple:
    from app.models.models import PharmacyBatch, PharmacyProduct
    from sqlalchemy import func

    stocked = (
        db.query(func.count(PharmacyBatch.id)).filter(PharmacyBatch.qty_in > 0).scalar() or 0
    )
    products = db.query(func.count(PharmacyProduct.id)).scalar() or 0
    return True, f"{products} product(s), {stocked} batch(es) with stock in this database."


def _probe_pharmacy_pdf(db: Any) -> tuple:
    missing = []
    for name in ("fitz", "pdfplumber", "pypdf"):
        try:
            __import__(name)
        except Exception:  # noqa: BLE001
            missing.append(name)
    if missing:
        return False, "Missing PDF dependency: " + ", ".join(missing)
    return True, "PDF text/table extraction libraries are importable."


def _probe_pharmacy_qr(db: Any) -> tuple:
    try:
        __import__("qrcode")
        __import__("PIL")
    except Exception:  # noqa: BLE001
        return False, "qrcode / Pillow is not installed — QR generation will fail."
    from app.models.models import PharmacyCatalogPublication

    published = db.query(PharmacyCatalogPublication).filter(
        PharmacyCatalogPublication.is_current.is_(True)
    ).count()
    return True, f"QR stack ready; {published} live publication(s) across all stores."


PROBES: Dict[str, Callable[[Any], tuple]] = {
    "pharmacy_stock": _probe_pharmacy_stock,
    "pharmacy_pdf": _probe_pharmacy_pdf,
    "pharmacy_qr": _probe_pharmacy_qr,
}


__all__ = [
    "PLUGIN_MANIFESTS",
    "PROBES",
    "SANDBOX_EMAIL_PREFIX",
    "STAGES",
    "default_stage",
    "is_sandbox_school",
    "manifest_for",
    "plugin_form",
    "plugin_permissions",
    "plugin_tables",
    "stage_of",
    "stage_rank",
]
