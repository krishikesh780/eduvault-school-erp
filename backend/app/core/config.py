from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "EduVault AI — School ERP & Website SaaS"
    ENVIRONMENT: str = "development"  # set ENVIRONMENT=production in Cloud Run
    DATABASE_URL: str = "sqlite:///./school_erp.db"
    SECRET_KEY: str = ""
    # ── Secret management (envelope encryption) ──
    # KEK that encrypts every platform signing key / credential at rest. Prefer a
    # Secret Manager value; when unset the app creates backend/.secrets/master.key
    # (0600). Rotatable keys then live encrypted in the database.
    MASTER_KEY: str = ""
    # How long a rotated-out signing key still verifies existing sessions.
    KEY_ROTATION_GRACE_HOURS: int = 24
    # Advisory age after which the dashboard asks the operator to rotate.
    KEY_MAX_AGE_DAYS: int = 90
    # Advisory age for the database password (Supabase rotate reminder).
    DB_PASSWORD_MAX_AGE_DAYS: int = 90
    # Set to 1 only if you want a hard boot failure when .env SECRET_KEY is weak.
    REQUIRE_ENV_SECRET_KEY: bool = False
    PUBLIC_APP_URL: str = "http://localhost:5176"
    # ── Client hosting (wildcard subdomains) ──
    SAAS_ROOT_DOMAIN: str = "selectionaim.com"
    SAAS_PUBLIC_SCHEME: str = "https"
    # CNAME target every client points `www` at (Vercel's cname.vercel-dns.com).
    # Defaults to cname.<SAAS_ROOT_DOMAIN>.
    SAAS_PLATFORM_CNAME: str = ""
    # Comma-separated IPv4s for the apex `A` record. When empty we resolve the
    # platform CNAME live (fine on Cloud Run, which has no static IPs).
    SAAS_PLATFORM_IPS: str = ""

    # ── Automatic custom-domain hosting ──
    # Which provider owns client custom domains:
    #   firebase  -> Firebase Hosting custom domains (default; *.web.app target)
    #   cloudrun  -> Cloud Run domain mappings (ghs.googlehosted.com)
    HOSTING_PROVIDER: str = "firebase"
    # Firebase Hosting site that serves client websites (same project by default).
    FIREBASE_HOSTING_SITE: str = ""
    # Apex A records Google publishes for Firebase Hosting, used before a domain
    # is registered (after registration the live `requiredDnsUpdates` win).
    FIREBASE_HOSTING_A_RECORDS: str = "199.36.158.100"
    # Optional: one-click DNS writes at the registrar (Hostinger DNS API).
    HOSTINGER_API_TOKEN: str = ""
    # ── Optional: nameserver delegation (works at ANY registrar) ──
    # The client changes only their NS pair once; the platform then owns the
    # zone, so every custom domain needs zero record copy-paste after that.
    CLOUDFLARE_API_TOKEN: str = ""
    CLOUDFLARE_ACCOUNT_ID: str = ""
    SAAS_DELEGATION_NAMESERVERS: str = ""
    # ── Cloud Run domain mappings (fallback provider) ──
    # Saving a client domain registers it with Google, which issues the managed
    # SSL cert on its own — no `gcloud` step per client. Project/service default
    # to the runtime's own values (GOOGLE_CLOUD_PROJECT / K_SERVICE).
    GCP_PROJECT_ID: str = ""
    GCP_RUN_SERVICE: str = ""
    GCP_RUN_REGION: str = "asia-south1"
    DOMAIN_MAPPING_ENABLED: bool = True
    # Records Google hands out for domain mappings; used when a domain has no
    # live mapping yet (so instructions are correct before the first create).
    DOMAIN_MAPPING_CNAME: str = "ghs.googlehosted.com"
    DOMAIN_MAPPING_A_RECORDS: str = "216.239.32.21,216.239.36.21,216.239.38.21"
    GCS_BUCKET: str = ""
    # CDN/edge base for public media, e.g. https://cdn.example.com (no trailing slash).
    GCS_PUBLIC_BASE: str = ""

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASS: str = ""
    SMTP_FROM: str = ""

    # ── Lead automation (email-first; WhatsApp & SMS are coming soon) ──
    # Hard kill switch: 0 stops every drip send without a redeploy.
    LEAD_AUTOMATION_ENABLED: bool = True
    # Shared secret for the scheduler -> /lead-automation/tick endpoint.
    LEAD_AUTOMATION_SECRET: str = ""
    # Brevo free tier allows 300 messages/day for the whole account, so the
    # platform-wide cap sits below it and per-tenant caps divide the rest.
    LEAD_GLOBAL_DAILY_CAP: int = 250
    LEAD_TENANT_DAILY_CAP: int = 100
    LEAD_TICK_BATCH: int = 50

    # ── Auth: Firebase Identity Platform (identity) + local RBAC (authorization) ──
    AUTH_MODE: str = "dual"  # legacy | dual | firebase
    FIREBASE_PROJECT_ID: str = "eduvault-school-erp"
    FIREBASE_API_KEY: str = ""
    FIREBASE_CREDENTIALS: str = ""
    ACCESS_TOKEN_TTL: int = 900  # 15 min
    REFRESH_TOKEN_TTL: int = 60 * 60 * 24 * 30  # 30 days
    LOGIN_RATE_LIMIT_PER_MIN: int = 5

    # ── Payments (scaffold): off until a provider is configured ──
    # "none" keeps every checkout call disabled and the pricing CTA falls back to
    # the sales enquiry form. Set to "razorpay" once the keys below exist.
    PAYMENT_PROVIDER: str = "none"
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""

    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parents[2] / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.ENVIRONMENT.lower() == "production":
        _dev_secret = "eduvault-dev-secret-change-in-prod"
        if settings.SECRET_KEY.strip() == _dev_secret:
            # The public placeholder from `.env.example` must never sign real
            # tokens. The keyring can mint its own key, so this only needs to
            # stop the well-known value from being used.
            import logging

            logging.getLogger("eduvault.config").error(
                "SECRET_KEY is the .env.example placeholder; ignoring it. The platform "
                "keyring will generate a strong key automatically."
            )
            settings.SECRET_KEY = ""
        if len(settings.SECRET_KEY) < 32:
            # Signing keys are database-backed and auto-generated (see
            # app/core/secrets_store.py), so a missing .env SECRET_KEY is no
            # longer fatal — it is reported on the Super Admin Security page.
            import logging

            logging.getLogger("eduvault.config").warning(
                "SECRET_KEY is missing or shorter than 32 characters. The platform "
                "keyring will generate and store a strong key automatically; rotate "
                "it from Super Admin → Security."
            )
        if settings.REQUIRE_ENV_SECRET_KEY and len(settings.SECRET_KEY) < 32:
            raise RuntimeError(
                "SECRET_KEY is not configured. Set a random value of at least 32 characters "
                "(Secret Manager) before starting in production."
            )
    return settings


def uploads_root() -> Path:
    root = Path(__file__).resolve().parents[2] / "uploads"
    root.mkdir(parents=True, exist_ok=True)
    return root
