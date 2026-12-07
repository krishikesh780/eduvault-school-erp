"""Platform secret management — envelope-encrypted, rotatable, zero-code.

Why this exists
---------------
Signing keys and provider credentials must never be written into source code and
a non-technical operator must be able to rotate them from the dashboard.

Design (industry-standard envelope encryption)
----------------------------------------------
* **DEK** (data encryption key) = a random 256-bit signing secret, stored in the
  database *only* as a Fernet ciphertext (`platform_signing_keys.secret_enc`).
* **KEK** (key encryption key / master key) lives *outside* the database:
  1. `MASTER_KEY` env var (recommended: Secret Manager / Cloud Run secret), else
  2. `backend/.secrets/master.key` (auto-created, 0600, host-local).
  A database dump alone therefore cannot forge tokens.
* **Rotation with a grace window**: the newest `active` key signs; older keys sit
  in `grace` and still *verify* existing sessions until `retire_at`, so rotating
  never logs everybody out. `retire` kills them immediately.

Resolution order for signing: DB active key → `.env` SECRET_KEY (legacy import).
Everything that can verify a token is tried, so old tokens keep working.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.core.config import get_settings

log = logging.getLogger("eduvault.secrets")

BACKEND_ROOT = Path(__file__).resolve().parents[2]
SECRETS_DIR = BACKEND_ROOT / ".secrets"
KEK_FILE = SECRETS_DIR / "master.key"
ENV_FILE = BACKEND_ROOT / ".env"

DEV_FALLBACK = "eduvault-dev-signing-key-change-me"

# In-process cache: token verification happens on every request, so the keyring
# is read from the database at most once per TTL instead of once per request.
_CACHE: Dict[str, object] = {"until": 0.0, "secrets": None}
CACHE_TTL_SECONDS = 30

# `ensure_bootstrap` runs a CREATE TABLE IF NOT EXISTS round-trip; on a remote
# database that is seconds per call, so it happens once per process instead.
_TABLE_ENSURED = False


# ── Small helpers ───────────────────────────────────────────────────────────
def _fernet(key_material: bytes):
    from cryptography.fernet import Fernet

    digest = hashlib.sha256(key_material).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _kek_candidates():
    """Every KEK that may have encrypted a stored secret, preferred first.

    KEK rotation is supported the same way as key rotation: new writes use the
    preferred KEK, reads try all of them, so switching `MASTER_KEY` on can never
    orphan keys that were already saved.
    """
    from cryptography.fernet import Fernet

    materials = []
    env_key = (getattr(get_settings(), "MASTER_KEY", "") or "").strip()
    if env_key:
        materials.append(env_key.encode("utf-8"))
    legacy = (getattr(get_settings(), "SECRET_KEY", "") or "").strip()
    if len(legacy) >= 32:
        materials.append(f"eduvault-kek::{legacy}".encode("utf-8"))
    try:
        if KEK_FILE.exists():
            raw = KEK_FILE.read_text(encoding="utf-8").strip()
            if raw:
                materials.append(raw.encode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not read master key file: %s", exc)
    if not materials:
        materials.append(_create_local_master_key())
    seen, out = set(), []
    for material in materials:
        digest = hashlib.sha256(material).digest()
        if digest in seen:
            continue
        seen.add(digest)
        out.append(Fernet(base64.urlsafe_b64encode(digest)))
    return out


def _create_local_master_key() -> bytes:
    key = secrets.token_urlsafe(48)
    try:
        SECRETS_DIR.mkdir(parents=True, exist_ok=True)
        KEK_FILE.write_text(key, encoding="utf-8")
        try:
            os.chmod(KEK_FILE, 0o600)
        except Exception:  # noqa: BLE001  (Windows)
            pass
        log.info("Created new master key at %s — back this file up.", KEK_FILE)
    except Exception as exc:  # noqa: BLE001
        log.error("Could not persist master key (%s); using in-memory key.", exc)
    return key.encode("utf-8")


def master_key_source() -> str:
    if (getattr(get_settings(), "MASTER_KEY", "") or "").strip():
        return "env"
    if len((getattr(get_settings(), "SECRET_KEY", "") or "").strip()) >= 32:
        return "secret_key"
    if KEK_FILE.exists():
        return "file"
    return "none"


def encrypt_secret(plaintext: str) -> str:
    return _kek_candidates()[0].encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt_secret(ciphertext: str) -> str:
    last_error = None
    for fernet in _kek_candidates():
        try:
            return fernet.decrypt(ciphertext.encode("ascii")).decode("utf-8")
        except Exception as exc:  # noqa: BLE001
            last_error = exc
    raise ValueError(f"No master key could open this secret ({last_error})")


def fingerprint(secret: str) -> str:
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()[:16]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def invalidate_cache() -> None:
    _CACHE["until"] = 0.0
    _CACHE["secrets"] = None


def _session():
    from app.db.database import SessionLocal

    return SessionLocal()


# ── Keyring ─────────────────────────────────────────────────────────────────
def _purpose(purpose: str) -> str:
    return (purpose or "token_signing").strip().lower() or "token_signing"


def _live_keys(db, purpose: str):
    from app.models.models import PlatformSigningKey

    return (
        db.query(PlatformSigningKey)
        .filter(PlatformSigningKey.purpose == purpose, PlatformSigningKey.status != "retired")
        .order_by(PlatformSigningKey.created_at.desc(), PlatformSigningKey.id.desc())
        .all()
    )


def _create_key(db, purpose: str, created_by: str = "", note: str = "", advertised: Optional[str] = None):
    from app.models.models import PlatformSigningKey

    raw = advertised or secrets.token_urlsafe(48)
    row = PlatformSigningKey(
        key_id=secrets.token_hex(6),
        purpose=purpose,
        secret_enc=encrypt_secret(raw),
        fingerprint=fingerprint(raw),
        status="active",
        note=note[:240],
        created_by=(created_by or "")[:160],
        created_at=_now(),
        activated_at=_now(),
        retire_at=None,
    )
    db.add(row)
    db.flush()
    return row, raw


def ensure_bootstrap(db=None, purpose: str = "token_signing") -> None:
    """Guarantee at least one strong, database-backed signing key exists.

    Runs on every boot. If the operator has a legacy `.env` SECRET_KEY, it is
    imported once so existing sessions keep working; otherwise a new 384-bit key
    is generated automatically — the operator never touches code or `.env`.

    The DDL check below is a round-trip to a remote database, so it runs at most
    once per process: the admin Security panel calls this on every request.
    """
    global _TABLE_ENSURED
    own_session = db is None
    if own_session:
        db = _session()
    try:
        purpose = _purpose(purpose)
        if not _TABLE_ENSURED:
            try:
                from app.models.models import PlatformSigningKey

                PlatformSigningKey.__table__.create(bind=db.get_bind(), checkfirst=True)
            except Exception as exc:  # noqa: BLE001
                log.warning("Could not ensure platform_signing_keys: %s", exc)
            _TABLE_ENSURED = True
        if _live_keys(db, purpose):
            return
        legacy = (getattr(get_settings(), "SECRET_KEY", "") or "").strip()
        adopted = legacy if len(legacy) >= 32 else None
        row, _ = _create_key(
            db,
            purpose,
            created_by="system",
            note="Imported from .env SECRET_KEY" if adopted else "Auto-generated on first boot",
            advertised=adopted,
        )
        db.commit()
        invalidate_cache()
        log.info("Signing key %s created for %s (source=%s).", row.key_id, purpose, "env" if adopted else "generated")
    except Exception as exc:  # noqa: BLE001
        log.warning("Key bootstrap skipped: %s", exc)
        try:
            db.rollback()
        except Exception:  # noqa: BLE001
            pass
    finally:
        if own_session:
            db.close()


def rotate_key(db, purpose: str = "token_signing", created_by: str = "", note: str = "", grace_hours: Optional[int] = None):
    """Create a new active key; demote the current one to a verifying grace key."""
    purpose = _purpose(purpose)
    hours = (
        int(grace_hours)
        if grace_hours is not None
        else int(getattr(get_settings(), "KEY_ROTATION_GRACE_HOURS", 24) or 24)
    )
    hours = max(0, min(hours, 24 * 7))
    now = _now()
    for row in _live_keys(db, purpose):
        row.status = "grace"
        row.retire_at = now + timedelta(hours=hours)
    new_row, _ = _create_key(db, purpose, created_by=created_by, note=note or "Scheduled rotation")
    db.commit()
    invalidate_cache()
    return new_row


def retire_key(db, key_id: str, purpose: str = "token_signing") -> bool:
    from app.models.models import PlatformSigningKey

    row = (
        db.query(PlatformSigningKey)
        .filter(PlatformSigningKey.key_id == key_id, PlatformSigningKey.purpose == _purpose(purpose))
        .first()
    )
    if not row:
        return False
    row.status = "retired"
    row.retired_at = _now()
    row.retire_at = _now()
    db.commit()
    invalidate_cache()
    return True


def _expire_grace_keys(db, purpose: str) -> None:
    """Auto-retire grace keys whose window has closed (cheap, idempotent)."""
    now = _now()
    changed = False
    for row in _live_keys(db, purpose):
        if row.status == "grace" and row.retire_at and _aware(row.retire_at) <= now:
            row.status = "retired"
            row.retired_at = now
            changed = True
    if changed:
        db.commit()
        invalidate_cache()


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _load_secrets(purpose: str) -> List[str]:
    """All secrets that may verify a token, newest first."""
    cached = _CACHE.get("secrets")
    if cached is not None and float(_CACHE.get("until") or 0) > time.time():
        return list(cached)  # type: ignore[arg-type]
    found: List[str] = []
    db = None
    try:
        db = _session()
        _expire_grace_keys(db, purpose)
        for row in _live_keys(db, purpose):
            try:
                found.append(decrypt_secret(row.secret_enc))
            except Exception as exc:  # noqa: BLE001
                log.warning("Signing key %s could not be decrypted: %s", row.key_id, exc)
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not load signing keyring: %s", exc)
    finally:
        if db is not None:
            try:
                db.close()
            except Exception:  # noqa: BLE001
                pass
    legacy = (getattr(get_settings(), "SECRET_KEY", "") or "").strip()
    if legacy and legacy not in found:
        found.append(legacy)
    if not found:
        found.append(DEV_FALLBACK)
    _CACHE["secrets"] = list(found)
    _CACHE["until"] = time.time() + CACHE_TTL_SECONDS
    return found


def active_secret(purpose: str = "token_signing") -> str:
    return _load_secrets(_purpose(purpose))[0]


def verification_secrets(purpose: str = "token_signing") -> List[str]:
    return _load_secrets(_purpose(purpose))


def keyring_overview(db, purpose: str = "token_signing") -> List[dict]:
    purpose = _purpose(purpose)
    _expire_grace_keys(db, purpose)
    rows = _live_keys(db, purpose)
    from app.models.models import PlatformSigningKey

    retired = (
        db.query(PlatformSigningKey)
        .filter(PlatformSigningKey.purpose == purpose, PlatformSigningKey.status == "retired")
        .order_by(PlatformSigningKey.retired_at.desc())
        .limit(5)
        .all()
    )
    out = []
    for row in list(rows) + list(retired):
        out.append(
            {
                "key_id": row.key_id,
                "fingerprint": row.fingerprint,
                "status": row.status,
                "note": row.note or "",
                "created_by": row.created_by or "",
                "created_at": _iso(row.created_at),
                "retire_at": _iso(row.retire_at),
                "retired_at": _iso(row.retired_at),
                "age_days": _age_days(row.created_at),
            }
        )
    return out


def _iso(dt: Optional[datetime]) -> str:
    d = _aware(dt)
    return d.isoformat() if d else ""


def _age_days(dt: Optional[datetime]) -> int:
    d = _aware(dt)
    if not d:
        return 0
    return max(0, int((_now() - d).total_seconds() // 86400))


# ── Platform settings (non-secret state that must survive deploys) ──────────
def get_setting(db, key: str, default=None):
    from app.models.models import PlatformSetting

    row = db.query(PlatformSetting).filter(PlatformSetting.key == key).first()
    if not row or not row.value_json:
        return default
    try:
        return json.loads(row.value_json)
    except Exception:  # noqa: BLE001
        return default


def set_setting(db, key: str, value, updated_by: str = "") -> None:
    from app.models.models import PlatformSetting

    row = db.query(PlatformSetting).filter(PlatformSetting.key == key).first()
    payload = json.dumps(value, ensure_ascii=False)
    if row:
        row.value_json = payload
        row.updated_by = (updated_by or "")[:160]
    else:
        db.add(PlatformSetting(key=key, value_json=payload, updated_by=(updated_by or "")[:160]))
    db.commit()


# ── .env helpers (used by the guided database-credential rotation) ──────────
def read_env_file() -> Dict[str, str]:
    data: Dict[str, str] = {}
    if not ENV_FILE.exists():
        return data
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        name, value = stripped.split("=", 1)
        data[name.strip()] = value.strip()
    return data


def write_env_value(name: str, value: str) -> Path:
    """Set one key in backend/.env, keeping every other line untouched.

    Returns the backup path so the operator (or support) can roll back.
    """
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = ENV_FILE.with_name(f".env.bak-{stamp}")
    lines: List[str] = []
    if ENV_FILE.exists():
        lines = ENV_FILE.read_text(encoding="utf-8").splitlines()
        backup.write_text("\n".join(lines) + "\n", encoding="utf-8")
        try:
            os.chmod(backup, 0o600)
        except Exception:  # noqa: BLE001
            pass
    replaced = False
    for idx, line in enumerate(lines):
        if line.strip().startswith(f"{name}="):
            lines[idx] = f"{name}={value}"
            replaced = True
            break
    if not replaced:
        lines.append(f"{name}={value}")
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    try:
        os.chmod(ENV_FILE, 0o600)
    except Exception:  # noqa: BLE001
        pass
    return backup


# ── Credential health helpers ───────────────────────────────────────────────
def mask_connection_url(url: str) -> str:
    """`postgresql://user:dbpass@host:5432/db` → password replaced with ••••."""
    try:
        scheme, rest = url.split("://", 1)
    except ValueError:
        return "••••"
    if "@" not in rest:
        return f"{scheme}://{rest}"
    userinfo, hostinfo = rest.rsplit("@", 1)
    user = userinfo.split(":", 1)[0]
    return f"{scheme}://{user}:••••@{hostinfo}"


def password_from_url(url: str) -> str:
    try:
        rest = url.split("://", 1)[1]
        userinfo = rest.rsplit("@", 1)[0]
        return userinfo.split(":", 1)[1] if ":" in userinfo else ""
    except Exception:  # noqa: BLE001
        return ""


_WEAK_FRAGMENTS = (
    "password",
    "passw0rd",
    "123456",
    "qwerty",
    "admin",
    "eduvault",
    "postgres",
    "changeme",
    "letmein",
    "demo",
)


def password_strength(value: str) -> Tuple[int, str]:
    """0-100 score plus a plain-English label (no jargon for the operator)."""
    if not value:
        return 0, "Missing"
    score = 0
    length = len(value)
    score += min(50, length * 4)
    classes = sum(
        1
        for check in (
            any(c.islower() for c in value),
            any(c.isupper() for c in value),
            any(c.isdigit() for c in value),
            any(not c.isalnum() for c in value),
        )
        if check
    )
    score += classes * 10
    if any(frag in value.lower() for frag in _WEAK_FRAGMENTS):
        score = min(score, 25)
    score = max(0, min(100, score))
    label = "Strong" if score >= 80 else "Good" if score >= 60 else "Weak" if score >= 35 else "Very weak"
    return score, label
