from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "EduVault AI — School ERP & Website SaaS"
    ENVIRONMENT: str = "development"  # set ENVIRONMENT=production in Cloud Run
    DATABASE_URL: str = "sqlite:///./school_erp.db"
    SECRET_KEY: str = ""
    PUBLIC_APP_URL: str = "http://localhost:5176"
    # ── Client hosting (wildcard subdomains) ──
    SAAS_ROOT_DOMAIN: str = "selectionaim.com"
    SAAS_PUBLIC_SCHEME: str = "https"
    GCS_BUCKET: str = ""
    # CDN/edge base for public media, e.g. https://cdn.example.com (no trailing slash).
    GCS_PUBLIC_BASE: str = ""

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASS: str = ""
    SMTP_FROM: str = ""

    # ── Auth: Firebase Identity Platform (identity) + local RBAC (authorization) ──
    AUTH_MODE: str = "dual"  # legacy | dual | firebase
    FIREBASE_PROJECT_ID: str = "eduvault-school-erp"
    FIREBASE_API_KEY: str = ""
    FIREBASE_CREDENTIALS: str = ""
    ACCESS_TOKEN_TTL: int = 900  # 15 min
    REFRESH_TOKEN_TTL: int = 60 * 60 * 24 * 30  # 30 days
    LOGIN_RATE_LIMIT_PER_MIN: int = 5

    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parents[2] / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.ENVIRONMENT.lower() == "production" and len(settings.SECRET_KEY) < 32:
        raise RuntimeError(
            "SECRET_KEY is not configured. Set a random value of at least 32 characters "
            "(Secret Manager) before starting in production."
        )
    return settings


def uploads_root() -> Path:
    root = Path(__file__).resolve().parents[2] / "uploads"
    root.mkdir(parents=True, exist_ok=True)
    return root
