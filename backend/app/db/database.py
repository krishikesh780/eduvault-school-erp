from __future__ import annotations

import json
import logging
import os
import secrets
from datetime import date, datetime, timezone

from app.core.config import get_settings
from app.models.auth_models import (  # noqa: F401  (registers auth/RBAC tables on Base)
    AuditLog,
    AuthUser,
    Permission,
    RefreshSession,
    Role,
    RolePermission,
    UserRole,
)
from app.models.models import (
    AdmissionApplication,
    AttendanceRecord,
    Base,
    FeePayment,
    School,
    SchoolNotice,
    SchoolWebsite,
    Student,
)
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import sessionmaker

cfg = get_settings()
IS_SQLITE = cfg.DATABASE_URL.startswith("sqlite")
if IS_SQLITE:
    engine_kwargs = {"connect_args": {"check_same_thread": False}}
else:
    # Supabase/Postgres: sslmode URL me hota hai, pool small rakhein (pooler limits)
    engine_kwargs = {
        "pool_pre_ping": True,
        # Supabase session pooler caps this project at 15 clients total, so a
        # single app instance must stay well below that (5 + pooler headroom).
        "pool_size": 2,
        "max_overflow": 3,
        "pool_timeout": 15,
        "pool_recycle": 300,
        "pool_use_lifo": True,
    }
engine = create_engine(cfg.DATABASE_URL, future=True, **engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DEFAULT_PROGRAMS = [
    {
        "title": "Pre-Primary & Foundational Wing (Nursery – KG)",
        "description": "Activity-based Montessori learning, phonics, storytelling, safe play arenas, and dedicated early-childhood educators.",
    },
    {
        "title": "Primary School (Classes I – V)",
        "description": "Strong foundations in English, Mathematics, EVS, Robotics basics, visual arts, and joyful project-based assessments.",
    },
    {
        "title": "Middle School (Classes VI – VIII)",
        "description": "Experiential STEM labs, coding & AI literacy, Olympiad preparation, public speaking, and inter-school sports coaching.",
    },
    {
        "title": "Senior Secondary (Classes IX – XII)",
        "description": "CBSE Science (PCM/PCB), Commerce & Humanities streams with JEE/NEET/CUET mentorship and 100% board exam track record.",
    },
    {
        "title": "Smart Classrooms & STEM Labs",
        "description": "Interactive digital panels, Physics/Chemistry/Biology labs, Robotics & AI lab, and a 20,000+ volume digital library.",
    },
    {
        "title": "Sports, Music & Holistic Campus",
        "description": "Cricket ground, basketball court, yoga, indoor athletics, classical music, debate club, and GPS-tracked AC bus transport.",
    },
]

DEFAULT_GALLERY = [
    {
        "student_name": "Ananya Verma",
        "class_or_batch": "Class XII Science · Batch 2025–26",
        "achievement": "98.8% Board Topper · Merit Scholar",
        "category": "Board Topper",
        "quote": "Every teacher here believed in my potential. Weekly doubt-clearing sessions and smart Physics labs helped me score 100 in Mathematics and Physics.",
        "photo_url": "",
    },
    {
        "student_name": "Aarav Sharma",
        "class_or_batch": "Class X · National Science Olympiad",
        "achievement": "Gold Medalist · National STEM & Robotics Finalist",
        "category": "STEM & Olympiad",
        "quote": "Building our solar-powered rover inside the school Robotics & AI Lab was the highlight of my school life. Learning here feels exciting every single day.",
        "photo_url": "",
    },
    {
        "student_name": "Diya Kapoor",
        "class_or_batch": "Class IX · State Athletics Championship",
        "achievement": "State Gold Medal · 400m & Basketball Captain",
        "category": "Sports Champion",
        "quote": "Our school balances academics and sports brilliantly. Morning athletics coaching gave me discipline, fitness, and the confidence to represent my state.",
        "photo_url": "",
    },
    {
        "student_name": "Rohan Malhotra",
        "class_or_batch": "Alumni Batch 2024 · IIT Delhi",
        "achievement": "Selected in IIT Delhi (Computer Science)",
        "category": "Alumni Star",
        "quote": "My strong foundation in coding, problem solving, and stage confidence started right in this campus. Forever grateful to our Principal and faculty mentors.",
        "photo_url": "",
    },
    {
        "student_name": "Meera Nair",
        "class_or_batch": "Class XI Humanities · Inter-School Debate",
        "achievement": "Best Speaker · National Youth Parliament Winner",
        "category": "Cultural & Arts",
        "quote": "From MUN conferences to classical music recitals, the campus encourages every student to discover their voice beyond textbooks.",
        "photo_url": "",
    },
    {
        "student_name": "Mrs. Sunita & Vikas Gupta",
        "class_or_batch": "Parents of Reyansh (Class V)",
        "achievement": "Proud Parent Testimonial · 5-Star Campus Experience",
        "category": "Parent Review",
        "quote": "Safe GPS buses, caring teachers, transparent communication, and joyful learning — choosing this school was the best decision for our child's future.",
        "photo_url": "",
    },
]


def _seed_password(env_name: str, dev_default: str) -> str:
    """Env-configured seed password; production never falls back to a literal."""
    value = (os.getenv(env_name) or "").strip()
    if value:
        return value
    if str(os.getenv("ENVIRONMENT", "development")).lower() == "production":
        return secrets.token_urlsafe(24)
    return dev_default


def _seed_erp_extras(db, hash_password):
    # Ensure 3rd demo school exists (Greenwood International Academy - IB/Cambridge)
    school_c = db.query(School).filter(School.email == "greenwood@eduvault.in").first()
    if not school_c:
        school_c = School(
            school_name="Greenwood International Academy",
            principal_name="Dr. Kavita Deshmukh",
            email="greenwood@eduvault.in",
            password_hash=hash_password(_seed_password("SEED_DEMO_PASSWORD", "demo123")),
            phone="9845007788",
            city="Bengaluru",
            board="IB / Cambridge",
            affiliation_no="KA-IB-4092",
            school_code="BLR-704",
            role="school",
            is_demo=True,
        )
        db.add(school_c)
        db.flush()

        db.add_all([
            Student(
                school_id=school_c.id,
                admission_no="GIA-2026-001",
                student_name="Arjun Reddy",
                class_name="Class IX",
                section="A",
                roll_no="03",
                gender="Male",
                dob="2012-03-19",
                parent_name="Srinivas Reddy",
                phone="9845112201",
                email="srinivas@parentmail.in",
                address="Whitefield, Bengaluru",
                fee_status="paid",
                attendance_pct=96,
            ),
            Student(
                school_id=school_c.id,
                admission_no="GIA-2026-002",
                student_name="Meera Krishnan",
                class_name="Class VI",
                section="B",
                roll_no="08",
                gender="Female",
                dob="2015-08-04",
                parent_name="Raghav Krishnan",
                phone="9845112202",
                email="raghav@parentmail.in",
                address="Indiranagar, Bengaluru",
                fee_status="partial",
                attendance_pct=93,
            ),
            Student(
                school_id=school_c.id,
                admission_no="GIA-2026-003",
                student_name="Zoya Merchant",
                class_name="Class XI (Science)",
                section="A",
                roll_no="01",
                gender="Female",
                dob="2010-10-12",
                parent_name="Farhan Merchant",
                phone="9845112203",
                email="farhan@parentmail.in",
                address="Koramangala, Bengaluru",
                fee_status="pending",
                attendance_pct=95,
            ),
        ])
        db.add(
            AdmissionApplication(
                school_id=school_c.id,
                application_no="ADM-2026-3001",
                student_name="Devansh Rao",
                dob="2017-01-20",
                gender="Male",
                applying_class="Class IV",
                academic_session="2026–27",
                parent_name="Prakash Rao",
                phone="9845990011",
                email="prakash.rao@gmail.com",
                address="HSR Layout, Bengaluru",
                previous_school="National Public School",
                source="school_website",
                status="new",
                notes="Interested in IB Primary Years Programme campus tour.",
            )
        )
        db.add(
            SchoolNotice(
                school_id=school_c.id,
                title="IB Diploma Orientation & Campus Open House — Next Saturday",
                category="Admission",
                body="Meet faculty leads, inspect Robotics & Design labs, and explore scholarship options.",
                is_public=True,
            )
        )
        db.flush()

    # Seed today's attendance records for students who don't have one yet
    today_str = date.today().isoformat()
    all_students = db.query(Student).all()
    existing_att = {
        r.student_id
        for r in db.query(AttendanceRecord).filter(AttendanceRecord.date == today_str).all()
    }
    for idx, st in enumerate(all_students):
        if st.id not in existing_att:
            status = "present"
            if idx % 7 == 4:
                status = "late"
            elif idx % 9 == 6:
                status = "absent"
            db.add(
                AttendanceRecord(
                    school_id=st.school_id,
                    student_id=st.id,
                    date=today_str,
                    status=status,
                    remark="Bus delay" if status == "late" else ("Medical leave" if status == "absent" else ""),
                )
            )

    # Seed Term 1 tuition fee ledger for students without fee rows
    existing_fees = {f.student_id for f in db.query(FeePayment).all()}
    for idx, st in enumerate(all_students):
        if st.id not in existing_fees:
            due = 24000 if ("XI" in st.class_name or "XII" in st.class_name) else 18500
            if st.fee_status == "paid":
                paid = due
                receipt = f"RCP-2026-{1001 + st.id}"
                mode = "UPI" if idx % 2 == 0 else "Bank Transfer"
                paid_at = datetime.now(timezone.utc)
            elif st.fee_status == "partial":
                paid = due // 2
                receipt = f"RCP-2026-{1001 + st.id}"
                mode = "UPI"
                paid_at = datetime.now(timezone.utc)
            else:
                paid = 0
                receipt = ""
                mode = ""
                paid_at = None
            db.add(
                FeePayment(
                    school_id=st.school_id,
                    student_id=st.id,
                    term_name="Term 1 Tuition & Lab Fee (2026–27)",
                    amount_due=due,
                    amount_paid=paid,
                    status=st.fee_status or "pending",
                    receipt_no=receipt,
                    payment_mode=mode,
                    due_date="2026-04-30",
                    paid_at=paid_at,
                )
            )
    db.commit()


logger = logging.getLogger("eduvault.db")


def _mark_demo_schools() -> None:
    """Flag the shipped demo tenants so the permanent-delete guard finds them.

    Runs on every boot (SQLite and Postgres): an existing database predates the
    `is_demo` column, and the column's default alone would leave the demo logins
    deletable. Idempotent — the UPDATE matches nothing once flagged.
    """
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "UPDATE schools SET is_demo = TRUE WHERE email IN "
                "('dpia@eduvault.in', 'xaviers@eduvault.in', 'greenwood@eduvault.in')"
            )
    except Exception as exc:  # noqa: BLE001 - never block boot on a cosmetic flag
        logger.warning("Could not mark demo schools: %s", exc)


def _ensure_enquiry_mail_columns() -> None:
    """Add sender/CC columns on enquiry_mail_logs when the table already exists.

    `create(checkfirst=True)` does not alter an existing Postgres table, so the
    live inbox would otherwise miss `from_email` / `cc_email`.
    """
    try:
        with engine.begin() as conn:
            tables = set(inspect(conn).get_table_names())
            if "enquiry_mail_logs" not in tables:
                return
            cols = {c["name"] for c in inspect(conn).get_columns("enquiry_mail_logs")}
            if "from_email" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE enquiry_mail_logs ADD COLUMN from_email VARCHAR(160) DEFAULT ''"
                )
            if "cc_email" not in cols:
                conn.exec_driver_sql(
                    "ALTER TABLE enquiry_mail_logs ADD COLUMN cc_email VARCHAR(160) DEFAULT ''"
                )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure enquiry_mail_logs sender columns: %s", exc)


def _ensure_column(table: str, column: str, ddl: str) -> None:
    """Additive, dialect-safe column add — local SQLite only.

    Production schema is owned exclusively by Alembic. Running this on
    PostgreSQL is what created `website_themes.theme_no` before revision 0024
    did, so the migration crashed with `DuplicateColumn` and the deploy failed.
    """
    if not IS_SQLITE:
        return
    try:
        with engine.begin() as conn:
            cols = {c["name"] for c in inspect(conn).get_columns(table)}
            if column not in cols:
                conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure %s.%s: %s", table, column, exc)


def _create_table(model) -> None:
    """Create one table if missing — local SQLite only (Alembic owns Postgres)."""
    if not IS_SQLITE:
        return
    model.__table__.create(bind=engine, checkfirst=True)


def _sqlite_ai_builder_columns() -> None:
    """Dev-only additive migration for new AI builder columns.

    Production schema is owned by Alembic; this keeps local SQLite databases
    (created before the columns existed) working without a manual upgrade.
    """
    if not IS_SQLITE:
        return
    wanted = {
        "rewrites_used": "INTEGER DEFAULT 0",
        "rewrite_date": "VARCHAR(10) DEFAULT ''",
        "completeness": "INTEGER DEFAULT 0",
        "language": "VARCHAR(20) DEFAULT 'English'",
        "tone": "VARCHAR(20) DEFAULT 'warm'",
        "unlock_requested_at": "VARCHAR",
        "unlock_request_note": "TEXT DEFAULT ''",
    }
    with engine.begin() as conn:
        existing = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(ai_website_builds)")}
        for column, ddl in wanted.items():
            if column not in existing:
                conn.exec_driver_sql(f"ALTER TABLE ai_website_builds ADD COLUMN {column} {ddl}")

    if "school_websites" in _sqlite_tables():
        with engine.begin() as conn:
            existing = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(school_websites)")}
            if "photos_json" not in existing:
                conn.exec_driver_sql("ALTER TABLE school_websites ADD COLUMN photos_json TEXT DEFAULT '[]'")
            if "theme_controls_json" not in existing:
                conn.exec_driver_sql("ALTER TABLE school_websites ADD COLUMN theme_controls_json TEXT DEFAULT '{}'")
            if "domain_mapping_status" not in existing:
                conn.exec_driver_sql(
                    "ALTER TABLE school_websites ADD COLUMN domain_mapping_status VARCHAR(24) DEFAULT 'none'"
                )
            if "domain_mapping_json" not in existing:
                conn.exec_driver_sql(
                    "ALTER TABLE school_websites ADD COLUMN domain_mapping_json TEXT DEFAULT '{}'"
                )

    # Per-module settings (AI quota lock/limit, lock-after-publish, enabled themes).
    _ensure_column("feature_modules", "config_json", "TEXT DEFAULT '{}'")


def _sqlite_tables() -> set:
    with engine.begin() as conn:
        rows = conn.exec_driver_sql("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {r[0] for r in rows}


def init_db():
    """Boot-time DB initialisation.

    Schema is owned by Alembic (`alembic upgrade head`, executed as a Cloud Run
    job before traffic shifts). The previous inline `ALTER TABLE` block is gone:
    it raced across instances and once took production down. Data seeding is
    opt-in via RUN_DB_SEED.
    """
    from app.core.auth import hash_password

    seed_enabled = os.getenv("RUN_DB_SEED", "1" if IS_SQLITE else "0") == "1"
    if IS_SQLITE:
        Base.metadata.create_all(bind=engine)
    _sqlite_ai_builder_columns()
    # Tenant approval workflow: schools self-register as `pending` and stay
    # locked out of every module until a platform admin approves them.
    _ensure_column("schools", "status", "VARCHAR(20) DEFAULT 'active'")
    _ensure_column("schools", "review_note", "TEXT DEFAULT ''")
    _ensure_column("schools", "approved_at", "TIMESTAMP WITH TIME ZONE")
    # Demo tenants ship with the product; the permanent-delete guard reads this.
    _ensure_column("schools", "is_demo", "BOOLEAN DEFAULT FALSE")
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql("UPDATE schools SET status = 'active' WHERE status IS NULL")
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not backfill schools.status: %s", exc)
    # Additive columns (all dialects) for social profiles & video gallery.
    _ensure_column("school_websites", "social_json", "TEXT DEFAULT '{}'")
    _ensure_column("school_websites", "videos_json", "TEXT DEFAULT '[]'")
    _ensure_column("school_websites", "dns_token", "VARCHAR(64) DEFAULT ''")
    # Demo leads are captured nation-wise: store the business category + country.
    _ensure_column("saas_demo_enquiries", "category", "VARCHAR(40) DEFAULT ''")
    _ensure_column("saas_demo_enquiries", "country", "VARCHAR(60) DEFAULT ''")
    # Which plan the visitor asked about (Free excluded — that one self-activates).
    _ensure_column("saas_demo_enquiries", "plan_code", "VARCHAR(40) DEFAULT ''")
    _ensure_column("saas_demo_enquiries", "source", "VARCHAR(40) DEFAULT ''")
    # New tables added after the initial schema (website enquiry inbox).
    try:
        from app.models.models import WebsiteInquiry

        _create_table(WebsiteInquiry)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure website_inquiries table: %s", exc)
    _ensure_column("school_websites", "theme_controls_json", "TEXT DEFAULT '{}'")
    _ensure_column("school_websites", "portfolio_visible", "BOOLEAN DEFAULT FALSE")
    _ensure_column("school_websites", "portfolio_theme", "VARCHAR(80) DEFAULT ''")
    # Home trust strip: 0 = not featured, 1..N = hand-picked order.
    _ensure_column("school_websites", "featured_rank", "INTEGER DEFAULT 0")
    # About → leader / leadership message + team, and review section terminology.
    _ensure_column("school_websites", "leader_name", "VARCHAR(120) DEFAULT ''")
    _ensure_column("school_websites", "leader_designation", "VARCHAR(120) DEFAULT ''")
    _ensure_column("school_websites", "leader_photo_url", "VARCHAR(400) DEFAULT ''")
    _ensure_column("school_websites", "leader_experience", "VARCHAR(160) DEFAULT ''")
    _ensure_column("school_websites", "leader_quote", "VARCHAR(300) DEFAULT ''")
    _ensure_column("school_websites", "team_json", "TEXT DEFAULT '[]'")
    _ensure_column("school_websites", "review_label", "VARCHAR(60) DEFAULT ''")
    # Customer reviews submitted from the public website / added by the client.
    try:
        from app.models.models import WebsiteReview

        _create_table(WebsiteReview)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure website_reviews table: %s", exc)
    _ensure_column("schools", "business_category", "VARCHAR(40) DEFAULT 'school'")
    # Theme visual-schema checker: 100% editable coverage before a theme can go Live.
    _ensure_column("website_themes", "schema_score", "INTEGER DEFAULT 0")
    _ensure_column("website_themes", "schema_status", "VARCHAR(20) DEFAULT 'draft'")
    _ensure_column("website_themes", "schema_checked_at", "TIMESTAMP")
    # Client design requests: ranked 1..3 choices + fulfilment state.
    try:
        from app.models.models import WebsiteDesignRequest

        _create_table(WebsiteDesignRequest)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure website_design_requests table: %s", exc)
    # Plan entitlements: quotas/features per plan + per-client overrides + usage.
    _ensure_column("billing_plans", "limits_json", "TEXT DEFAULT '{}'")
    # Pricing-card copy: what the tier excludes (Free's two omissions).
    _ensure_column("billing_plans", "not_included_json", "TEXT DEFAULT '[]'")
    # Plan → module entitlement per business category.
    _ensure_column("billing_plans", "modules_json", "TEXT DEFAULT '{}'")
    _ensure_column("billing_plans", "custom_price", "BOOLEAN DEFAULT FALSE")
    _ensure_column("billing_plans", "is_featured", "BOOLEAN DEFAULT FALSE")
    _ensure_column("billing_plans", "proration_policy", "VARCHAR(20) DEFAULT ''")
    _ensure_column("client_subscriptions", "limits_json", "TEXT DEFAULT '{}'")
    # Prorated plan-change intents (quote -> apply) and the credit/charge columns
    # the order ledger needs to explain an upgrade without re-deriving it.
    try:
        from app.models.models import ClientPlanChange

        _create_table(ClientPlanChange)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure client_plan_changes table: %s", exc)
    _ensure_column("client_orders", "change_type", "VARCHAR(20) DEFAULT ''")
    _ensure_column("client_orders", "from_plan_code", "VARCHAR(40) DEFAULT ''")
    _ensure_column("client_orders", "credit_minor", "INTEGER DEFAULT 0")
    _ensure_column("client_orders", "amount_due_minor", "INTEGER DEFAULT 0")
    _ensure_column("client_orders", "plan_change_id", "INTEGER")
    try:
        from app.models.models import PlanUsage

        _create_table(PlanUsage)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure plan_usage table: %s", exc)
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql(
                "UPDATE website_themes SET schema_status = 'draft' WHERE schema_status IS NULL"
            )
            # Shipped system (school) themes ship 100%-editable and pre-verified;
            # every other theme starts as Draft and must pass the checker to go Live.
            conn.exec_driver_sql(
                "UPDATE website_themes SET schema_score = 100, schema_status = 'verified' "
                "WHERE is_system IS TRUE AND COALESCE(schema_score, 0) = 0"
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not normalize website_themes.schema_status: %s", exc)
    # Platform secret management: rotatable signing keys + durable platform state.
    try:
        from app.models.models import PlatformSetting, PlatformSigningKey

        _create_table(PlatformSigningKey)
        _create_table(PlatformSetting)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure platform security tables: %s", exc)

    # Session hygiene: expired refresh sessions can never be used again.
    try:
        from datetime import datetime, timezone

        with engine.begin() as conn:
            conn.exec_driver_sql(
                "DELETE FROM refresh_sessions WHERE expires_at < :now",
                {"now": datetime.now(timezone.utc)},
            )
    except Exception as exc:  # noqa: BLE001
        logger.info("Refresh-session cleanup skipped: %s", exc)
    # Lead automation (email-first lead engine) tables.
    try:
        from app.models.models import (
            AutomationProviderConfig,
            BillingDocument,
            BillingPayment,
            BillingPlan,
            ClientService,
            ClientSubscription,
            LeadAutomationSetting,
            LeadContact,
            LeadEmailLog,
            LeadEnrollment,
            LeadSequence,
            LeadSequenceStep,
            LeadSuppression,
        )

        for _model in (
            LeadContact,
            LeadSequence,
            LeadSequenceStep,
            LeadEnrollment,
            LeadEmailLog,
            LeadSuppression,
            LeadAutomationSetting,
            BillingPlan,
            ClientSubscription,
            ClientService,
            BillingDocument,
            BillingPayment,
            AutomationProviderConfig,
        ):
            _create_table(_model)
        from app.models.models import EnquiryMailLog, TenantSmtpConfig

        for _model in (TenantSmtpConfig, EnquiryMailLog):
            _model.__table__.create(bind=engine, checkfirst=True)
        _ensure_enquiry_mail_columns()
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure lead automation tables: %s", exc)
    # Pharmacy vertical tables (stock, bills, imports, published catalog).
    try:
        from app.models.models import (
            PharmacyBatch,
            PharmacyCatalogPublication,
            PharmacyCatalogSetting,
            PharmacyComplianceProfile,
            PharmacyImportJob,
            PharmacyProduct,
            PharmacyPurchase,
            PharmacyPurchaseItem,
            PharmacySale,
            PharmacySaleItem,
        )

        for _model in (
            PharmacyProduct,
            PharmacyPurchase,
            PharmacyBatch,
            PharmacyPurchaseItem,
            PharmacySale,
            PharmacySaleItem,
            PharmacyImportJob,
            PharmacyCatalogSetting,
            PharmacyCatalogPublication,
            PharmacyComplianceProfile,
        ):
            _create_table(_model)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not ensure pharmacy tables: %s", exc)
    # UP FSDA: generic/salt name on existing products (dev-only additive column).
    _ensure_column("pharmacy_products", "generic_name", "VARCHAR(200) DEFAULT ''")
    # Register/paper stock import mode (dev-only additive column).
    _ensure_column("pharmacy_import_jobs", "kind", "VARCHAR(20) DEFAULT 'bill'")
    # Public notice board: exam/result/activity details with image + file attachment.
    _ensure_column("school_notices", "event_date", "VARCHAR(20) DEFAULT ''")
    _ensure_column("school_notices", "image_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column("school_notices", "attachment_url", "VARCHAR(500) DEFAULT ''")
    _ensure_column("school_notices", "attachment_name", "VARCHAR(200) DEFAULT ''")
    _ensure_column("school_notices", "is_pinned", "BOOLEAN DEFAULT FALSE")
    _ensure_column("school_notices", "updated_at", "TIMESTAMP")
    _ensure_column("school_notices", "is_default", "BOOLEAN DEFAULT FALSE")
    # Staff & Roles: bind staff to a real Role row + store canonical permission codes.
    _ensure_column("school_staff_members", "role_id", "INTEGER")
    _ensure_column("school_staff_members", "permission_codes_json", "TEXT DEFAULT '[]'")

    db = SessionLocal()
    try:
        try:
            from app.db.auth_seed import ensure_permission_catalog

            ensure_permission_catalog(db)
        except Exception:
            pass
        # System lead sequences are product templates, not demo data: keep them
        # present even when RUN_DB_SEED=0 (production), one cheap count guard.
        try:
            from app.core.lead_templates import seed_lead_sequences
            from app.models.models import LeadSequence

            if db.query(LeadSequence).count() == 0:
                seed_lead_sequences(db)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not seed lead sequences: %s", exc)
            db.rollback()
        # Default plan catalogue — fills an empty table, then adds any tier whose
        # code is missing (the free plan) without touching priced rows.
        try:
            from app.core.billing import (
                backfill_plan_flags,
                ensure_seed_plan_codes,
                heal_category_plan_modules,
                heal_parent_plan_modules,
                seed_billing_plans,
            )

            seed_billing_plans(db)
            ensure_seed_plan_codes(db)
            backfill_plan_flags(db)
            heal_parent_plan_modules(db)
            heal_category_plan_modules(db)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not seed billing plans: %s", exc)
            db.rollback()
        # "My Orders" history: tenants that subscribed before the ledger existed
        # get one backfilled row, so no client is shown an empty purchase list.
        try:
            from app.core.orders import backfill_client_orders

            backfill_client_orders(db)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not backfill client orders: %s", exc)
            db.rollback()
        # Permanent-delete guard: the shipped demo logins are never deletable.
        _mark_demo_schools()
        # Business-vertical catalog is product config, not demo data: a new
        # industry must exist in production even with RUN_DB_SEED=0.
        try:
            from app.core.catalog import seed_categories

            seed_categories(db)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not seed website categories: %s", exc)
            db.rollback()
        # Super Admin sidebar registry (one row = one panel).
        try:
            from app.api.v1.panels import seed_admin_panels

            seed_admin_panels(db)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not seed admin panels: %s", exc)
            db.rollback()
        # Shipped client modules and website themes are product config, not demo
        # rows: both seeders are additive, so they must also run in production
        # (RUN_DB_SEED=0) or a release that ships a new module/theme never shows
        # up there. They never overwrite Super Admin edits.
        try:
            from app.api.v1.features import seed_feature_modules

            seed_feature_modules(db)
        except Exception:
            pass

        try:
            from app.api.v1.website import seed_website_themes

            seed_website_themes(db)
        except Exception:
            pass

        if not seed_enabled:
            logger.info("DB seeding disabled (RUN_DB_SEED != 1); schema is managed by Alembic.")
            return

        # School demo achiever cards belong on education sites only.
        edu = {"school", "coaching", "university"}
        categories = {row.id: (row.business_category or "school") for row in db.query(School).all()}
        for site in db.query(SchoolWebsite).all():
            if (categories.get(site.school_id) or "school") not in edu:
                continue
            if not site.gallery_json or site.gallery_json.strip() in ("", "[]"):
                site.gallery_json = json.dumps(DEFAULT_GALLERY, ensure_ascii=False)
        db.commit()

        if db.query(School).count() > 0:
            _seed_erp_extras(db, hash_password)
            from app.db.auth_seed import seed_rbac

            seed_rbac(db)
            return

        school_a = School(
            school_name="Delhi Public International Academy",
            principal_name="Dr. Meenakshi Verma",
            email="dpia@eduvault.in",
            password_hash=hash_password(_seed_password("SEED_DEMO_PASSWORD", "demo123")),
            phone="9811004401",
            city="New Delhi",
            board="CBSE",
            affiliation_no="2730842",
            school_code="25419",
            role="school",
            is_demo=True,
        )
        school_b = School(
            school_name="St. Xavier's Global School",
            principal_name="Fr. Robert D'Souza",
            email="xaviers@eduvault.in",
            password_hash=hash_password(_seed_password("SEED_DEMO_PASSWORD", "demo123")),
            phone="9820005502",
            city="Lucknow",
            board="ICSE",
            affiliation_no="UP-14209",
            school_code="88214",
            role="school",
            is_demo=True,
        )
        super_admin = School(
            school_name="EduVault Central Super Admin",
            principal_name="Platform Super Admin",
            email="admin@eduvault.in",
            password_hash=hash_password(_seed_password("SEED_ADMIN_PASSWORD", "admin123")),
            phone="9999000100",
            city="Gurugram",
            board="HQ",
            affiliation_no="EDUVAULT-HQ",
            school_code="ADMIN-01",
            role="super_admin",
        )
        db.add_all([school_a, school_b, super_admin])
        db.flush()

        # Published flagship website for School A (also powers live sample demos)
        site_a = SchoolWebsite(
            school_id=school_a.id,
            slug="delhi-public-international-academy",
            is_published=True,
            theme_color="royal",
            brand_name=school_a.school_name,
            tagline="Nurturing Curious Minds & Future Leaders Since 2008",
            hero_title="Empowering Every Child with World-Class CBSE Education",
            hero_subtitle="Admissions Open for Academic Session 2026–27 (Nursery to Class XII). Smart classrooms, STEM & Robotics labs, and 100% CBSE board excellence.",
            board="CBSE Affiliated · Nursery to XII",
            admissions_open=True,
            admission_session="2026–27",
            admission_notice="Online Registration Open for Session 2026–27. Merit scholarships available for Classes IX & XI.",
            classes_offered="Nursery to Class XII (Science, Commerce & Humanities)",
            admission_fee_note="Zero-hassle online inquiry · Instant campus visit scheduling",
            programs_json=json.dumps(DEFAULT_PROGRAMS, ensure_ascii=False),
            about_title="About Delhi Public International Academy",
            about_description=(
                "Established in 2008 in New Delhi, Delhi Public International Academy blends rigorous CBSE academics with modern STEM labs, "
                "sports excellence, and value-based mentorship for over 2,400 students across 5 acres of lush green campus."
            ),
            principal_message=(
                "Every child carries unique potential. Our mission is to cultivate curiosity, character, and confidence in a safe, joyful learning environment."
            ),
            years_excellence="18+ Years of Academic Excellence",
            affiliation_no="2730842",
            school_code="25419",
            phone="9811004401",
            whatsapp="9811004401",
            email="admissions@dpia-delhi.edu.in",
            address="Sector 14, Dwarka Knowledge Park, New Delhi - 110078",
            city="New Delhi",
            school_hours="Mon – Sat · 7:45 AM – 2:15 PM",
            transport_available=True,
            transport_note="GPS-enabled AC buses across Dwarka, Janakpuri, Rohini & Gurugram",
            request_status="published",
            requested_theme="royal",
            custom_domain="www.dpia-delhi.edu.in",
            domain_status="verified_ssl",
        )
        db.add(site_a)

        # Sample students for School A
        sample_students_a = [
            ("DPIA-2026-001", "Aarav Sharma", "Class X", "A", "01", "Male", "2011-04-12", "Rajesh Sharma", "9811223301", "paid", 97),
            ("DPIA-2026-002", "Ananya Verma", "Class XII", "A", "04", "Female", "2009-08-22", "Suresh Verma", "9811223302", "paid", 95),
            ("DPIA-2026-003", "Vivaan Malhotra", "Class VIII", "B", "11", "Male", "2013-01-19", "Deepak Malhotra", "9811223303", "pending", 89),
            ("DPIA-2026-004", "Diya Kapoor", "Class V", "A", "07", "Female", "2016-11-05", "Neha Kapoor", "9811223304", "paid", 96),
            ("DPIA-2026-005", "Kabir Singh", "Class IX", "C", "15", "Male", "2012-06-30", "Harpreet Singh", "9811223305", "partial", 91),
            ("DPIA-2026-006", "Myra Jain", "Class III", "A", "03", "Female", "2018-03-14", "Amit Jain", "9811223306", "paid", 98),
        ]
        for adm, name, cls, sec, roll, gen, dob, parent, ph, fee, att in sample_students_a:
            db.add(Student(
                school_id=school_a.id,
                admission_no=adm,
                student_name=name,
                class_name=cls,
                section=sec,
                roll_no=roll,
                gender=gen,
                dob=dob,
                parent_name=parent,
                phone=ph,
                email=f"{name.split()[0].lower()}@parentmail.in",
                address="Dwarka, New Delhi",
                fee_status=fee,
                attendance_pct=att,
            ))

        # Sample students for School B (multi-tenant isolation demo)
        db.add_all([
            Student(
                school_id=school_b.id,
                admission_no="XAV-2026-001",
                student_name="Rohan Srivastava",
                class_name="Class VII",
                section="A",
                roll_no="02",
                gender="Male",
                dob="2014-05-11",
                parent_name="Alok Srivastava",
                phone="9839001122",
                email="alok@parentmail.in",
                address="Gomti Nagar, Lucknow",
                fee_status="paid",
                attendance_pct=94,
            ),
            Student(
                school_id=school_b.id,
                admission_no="XAV-2026-002",
                student_name="Ishita Mishra",
                class_name="Class IV",
                section="B",
                roll_no="09",
                gender="Female",
                dob="2017-09-18",
                parent_name="Prashant Mishra",
                phone="9839001123",
                email="prashant@parentmail.in",
                address="Aliganj, Lucknow",
                fee_status="pending",
                attendance_pct=92,
            ),
        ])

        # Sample Admission Applications for School A
        db.add_all([
            AdmissionApplication(
                school_id=school_a.id,
                application_no="ADM-2026-1001",
                student_name="Reyansh Gupta",
                dob="2019-07-14",
                gender="Male",
                applying_class="Class I",
                academic_session="2026–27",
                parent_name="Vikas Gupta",
                phone="9811445566",
                email="vikas.gupta@gmail.com",
                address="Sector 12, Dwarka, New Delhi",
                previous_school="Little Millennium Preschool",
                source="school_website",
                status="new",
                notes="Interested in morning bus route from Sector 12.",
            ),
            AdmissionApplication(
                school_id=school_a.id,
                application_no="ADM-2026-1002",
                student_name="Saanvi Nair",
                dob="2010-12-03",
                gender="Female",
                applying_class="Class XI (Science)",
                academic_session="2026–27",
                parent_name="Manoj Nair",
                phone="9811445577",
                email="manoj.nair@gmail.com",
                address="Janakpuri, New Delhi",
                previous_school="Mount Carmel School",
                source="school_website",
                status="test_scheduled",
                notes="Scored 96% in Class X pre-boards; applied for merit scholarship.",
            ),
            AdmissionApplication(
                school_id=school_a.id,
                application_no="ADM-2026-1003",
                student_name="Advait Joshi",
                dob="2015-02-25",
                gender="Male",
                applying_class="Class VI",
                academic_session="2026–27",
                parent_name="Ritu Joshi",
                phone="9811445588",
                email="ritu.joshi@gmail.com",
                address="Palam Vihar, Gurugram",
                previous_school="Ryan International",
                source="walk_in",
                status="approved",
                notes="Documents verified, ready for enrollment.",
            ),
        ])

        # Sample Live Notices for School A
        db.add_all([
            SchoolNotice(
                school_id=school_a.id,
                title="Admissions Open for Academic Session 2026–27 (Nursery to Class XII)",
                category="Admission",
                body="Online admission forms are now open. Campus visits & parent interactions run Monday to Saturday between 9:00 AM and 1:30 PM.",
                is_public=True,
            ),
            SchoolNotice(
                school_id=school_a.id,
                title="Annual Science & Robotics Exhibition — Saturday 10:00 AM",
                category="Event",
                body="Parents and prospective families are invited to explore 60+ student AI, Robotics, and Green Energy working prototypes.",
                is_public=True,
            ),
            SchoolNotice(
                school_id=school_a.id,
                title="Merit Scholarship Entrance Test for Class IX & XI",
                category="Exam",
                body="Up to 50% tuition waiver for top performers in Mathematics, Science, and Aptitude test.",
                is_public=True,
            ),
        ])

        db.commit()
        _seed_erp_extras(db, hash_password)
        from app.db.auth_seed import seed_rbac

        seed_rbac(db)
        from app.api.v1.website import seed_website_themes

        seed_website_themes(db)
    finally:
        db.close()
