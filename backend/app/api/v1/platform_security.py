"""Super Admin → Security & Keys.

Everything a non-technical operator needs to keep the platform safe after launch,
without editing code or `.env` by hand:

* a plain-English health report (what is wrong, why it matters, how to fix it),
* one-click signing-key rotation with a grace window (no mass logout),
* guided database-password rotation (test → apply → restart reminder),
* a security activity log.

All routes are platform-only (`manage_schools`), and every mutating action is
written to `audit_logs`.
"""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core import secrets_store as secrets
from app.core.auth import require_admin_perm, verify_password
from app.core.config import get_settings
from app.db.database import get_db
from app.models.auth_models import AuditLog, RefreshSession
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

log = logging.getLogger("eduvault.security")

router = APIRouter()

DEMO_PASSWORDS = ("demo123", "admin123", "password", "123456", "eduvault")


def _is_weak(password_hash: str) -> bool:
    if not password_hash:
        return True
    return any(verify_password(p, password_hash) for p in DEMO_PASSWORDS)


# ── Helpers ─────────────────────────────────────────────────────────────────
def _actor_identity(actor: dict) -> tuple:
    """(label, user_id) for audit rows — platform owner or invited team member."""
    if actor.get("kind") == "school" and actor.get("school"):
        s = actor["school"]
        return (s.email or f"school#{s.id}", getattr(s, "id", None))
    member = actor.get("member")
    if member is not None:
        return (getattr(member, "email", "") or f"team#{getattr(member, 'id', 0)}", getattr(member, "id", None))
    return ("unknown", None)


def _audit(db: Session, actor: dict, action: str, target: str = "", meta: Optional[dict] = None, request: Optional[Request] = None):
    label, uid = _actor_identity(actor)
    ip = ""
    try:
        ip = (request.client.host if request and request.client else "") or ""
    except Exception:  # noqa: BLE001
        ip = ""
    db.add(
        AuditLog(
            school_id=getattr(actor.get("school"), "id", None) or None,
            actor_user_id=uid,
            action=action[:80],
            target=(target or label)[:180],
            ip=ip[:64],
            meta_json=json.dumps({"actor": label, **(meta or {})}, ensure_ascii=False)[:4000],
        )
    )
    db.commit()


def _check(check_id: str, label: str, status: str, detail: str, why: str, fix: str, action: str = "") -> dict:
    return {
        "id": check_id,
        "label": label,
        "status": status,  # ok | warn | fail
        "detail": detail,
        "why": why,
        "fix": fix,
        "action": action,  # rotate_signing_key | rotate_db_password | sign_out_everyone | ""
    }


def _build_checks(db: Session) -> List[dict]:
    settings = get_settings()
    keys = secrets.keyring_overview(db, "token_signing")
    active = next((k for k in keys if k["status"] == "active"), None)
    max_age = int(getattr(settings, "KEY_MAX_AGE_DAYS", 90) or 90)
    checks: List[dict] = []

    # 1. Signing key
    if not active:
        checks.append(
            _check(
                "signing_key",
                "Website signing key",
                "fail",
                "No active key found.",
                "Every login session is signed with this key. Without it the platform cannot "
                "verify who is logged in.",
                "Tap Fix now to generate a new key automatically.",
                "rotate_signing_key",
            )
        )
    else:
        age = active["age_days"]
        status = "ok" if age <= max_age else "warn"
        checks.append(
            _check(
                "signing_key",
                "Website signing key",
                status,
                f"Active key {active['key_id']} · {age} day(s) old · 384-bit random.",
                "Sessions are signed with this key. Rotating it regularly limits the damage if a "
                "key is ever leaked. Rotating never logs people out instantly — old sessions keep "
                "working during a grace window.",
                "Rotate every 90 days (one click, no code, no downtime).",
                "rotate_signing_key",
            )
        )

    # 2. Key encryption (KEK) separation
    source = secrets.master_key_source()
    prod = (settings.ENVIRONMENT or "").lower() == "production"
    detail_map = {
        "env": "Stored in the hosting secret manager (strongest).",
        "secret_key": (
            "Derived from the existing SECRET_KEY secret — stable across restarts. "
            "Add MASTER_KEY once and SECRET_KEY can then be rotated freely."
        ),
        "file": "Stored on this server at backend/.secrets/master.key (good for a single machine).",
        "none": "Not created yet — it is created automatically on first save.",
    }
    kek_status = "ok"
    if source == "file" and prod:
        kek_status = "warn"
        detail_map["file"] = (
            "Stored in a file inside the server. On cloud hosting that file is lost when the "
            "service restarts, which would make saved keys unreadable."
        )
    checks.append(
        _check(
            "master_key",
            "Key protection (master key)",
            kek_status,
            detail_map[source],
            "Signing keys are encrypted in the database. The master key stays outside the database, "
            "so a database leak alone cannot forge logins.",
            "Keep the master key in Secret Manager (MASTER_KEY) for cloud deployments, and back up "
            "the file on a single server.",
        )
    )

    # 3. Environment mode
    env = (settings.ENVIRONMENT or "development").lower()
    checks.append(
        _check(
            "environment",
            "Production mode",
            "ok" if env == "production" else "warn",
            f"Currently running as “{env}”.",
            "In production mode the platform hides debug details and applies stricter checks.",
            "Set ENVIRONMENT=production on the live deployment.",
        )
    )

    # 4. HTTPS / public URL
    public_url = (settings.PUBLIC_APP_URL or "").rstrip("/")
    https_ok = public_url.startswith("https://")
    checks.append(
        _check(
            "https",
            "Secure web address (HTTPS)",
            "ok" if https_ok else "warn",
            public_url or "Not set",
            "Client logins and admission forms must travel encrypted. Browsers also mark plain "
            "HTTP as “Not secure”.",
            "Use the https:// address of the live site in PUBLIC_APP_URL.",
        )
    )

    # 5. Database password
    db_url = settings.DATABASE_URL or ""
    pw = secrets.password_from_url(db_url)
    score, label = secrets.password_strength(pw)
    rotated = secrets.get_setting(db, "db_password_rotated_at", "") or ""
    max_db_age = int(getattr(settings, "DB_PASSWORD_MAX_AGE_DAYS", 90) or 90)
    age_note = ""
    if rotated:
        try:
            when = datetime.fromisoformat(rotated)
            days = (datetime.now(timezone.utc) - when).days
            age_note = f" · rotated {days} day(s) ago"
            if days > max_db_age:
                score = min(score, 55)
                label = "Rotation due"
        except Exception:  # noqa: BLE001
            age_note = ""
    else:
        age_note = " · rotation never recorded"
    db_status = "ok" if score >= 70 else "warn" if score >= 45 else "fail"
    checks.append(
        _check(
            "database_password",
            "Database password",
            db_status,
            f"{secrets.mask_connection_url(db_url)} · {label}{age_note}",
            "This password opens the client database. If it leaks, every school's data is exposed, "
            "so it must be long, random, and rotated periodically.",
            "Rotate it in Supabase, then paste the new connection link here — the platform tests it "
            "before switching, so a mistake can never take the site down.",
            "rotate_db_password",
        )
    )

    # 6. Weak / demo account passwords still active
    try:
        from app.models.models import AdminTeamMember, School

        owners = db.query(School.id, School.email, School.password_hash).all()
        team = db.query(AdminTeamMember.id, AdminTeamMember.email, AdminTeamMember.password_hash).all()
        total = len(owners) + len(team)
        weak = [o.email or f"school#{o.id}" for o in owners if _is_weak(o.password_hash)]
        weak += [m.email or f"team#{m.id}" for m in team if _is_weak(m.password_hash)]
        if not total:
            checks.append(
                _check(
                    "demo_passwords",
                    "Account passwords",
                    "warn",
                    "No accounts loaded yet.",
                    "Every account needs its own strong password before real clients arrive.",
                    "Create the owner accounts, then re-check.",
                )
            )
        elif weak:
            sample = ", ".join(weak[:3])
            checks.append(
                _check(
                    "demo_passwords",
                    "Account passwords",
                    "fail",
                    f"{len(weak)} of {total} account(s) still use a demo/weak password ({sample}{'…' if len(weak) > 3 else ''}).",
                    "Demo passwords are published in documentation. Anyone who finds the login page "
                    "could sign in as a school owner.",
                    "Open Team & Settings, reset each flagged team password, and ask client owners to "
                    "change theirs. Audit accounts before real clients sign in.",
                    "open_team",
                )
            )
        else:
            checks.append(
                _check(
                    "demo_passwords",
                    "Account passwords",
                    "ok",
                    f"All {total} account(s) have unique passwords.",
                    "Every account needs its own strong password before real clients arrive.",
                    "Keep it this way; new invites must set their own password.",
                )
            )
    except Exception as exc:  # noqa: BLE001
        log.warning("Password health check failed: %s", exc)

    # 7. Session hygiene
    try:
        now = datetime.now(timezone.utc)
        rows = db.query(RefreshSession).filter(RefreshSession.revoked_at.is_(None)).all()

        def _live(row) -> bool:
            exp = row.expires_at
            if not exp:
                return False
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            return exp > now

        live = [r for r in rows if _live(r)]
        stale = len(rows) - len(live)
        detail = f"{len(live)} signed-in device(s)."
        if stale:
            detail += f" {stale} expired pass(es) waiting to be cleaned up."
        checks.append(
            _check(
                "sessions",
                "Active sessions",
                "ok" if len(live) < 500 else "warn",
                detail,
                "Long-lived sessions on unknown devices are a risk. Signing everyone out is the "
                "fastest response to a suspected leak.",
                "Use Sign out everyone after a suspected compromise or a password rotation.",
                "sign_out_everyone",
            )
        )
    except Exception:  # noqa: BLE001
        pass

    return checks


def _score(checks: List[dict]) -> int:
    if not checks:
        return 0
    total = 0.0
    for c in checks:
        total += 1.0 if c["status"] == "ok" else 0.5 if c["status"] == "warn" else 0.0
    return int(round(total / len(checks) * 100))


# ── Routes ──────────────────────────────────────────────────────────────────
# The overview runs ~10 sequential queries against a remote database, so the
# computed payload is cached briefly. Every write route below clears it.
_OVERVIEW_CACHE: dict = {"at": 0.0, "payload": None}
_OVERVIEW_TTL = 20.0


def _invalidate_overview() -> None:
    _OVERVIEW_CACHE["at"] = 0.0
    _OVERVIEW_CACHE["payload"] = None


@router.get("/admin/security/overview")
def security_overview(db: Session = Depends(get_db), actor: dict = Depends(require_admin_perm("manage_security"))):
    import time as _time

    if _OVERVIEW_CACHE["payload"] is not None and (_time.monotonic() - _OVERVIEW_CACHE["at"]) < _OVERVIEW_TTL:
        return _OVERVIEW_CACHE["payload"]
    settings = get_settings()
    secrets.ensure_bootstrap(db)
    checks = _build_checks(db)
    keys = secrets.keyring_overview(db, "token_signing")
    db_url = settings.DATABASE_URL or ""
    score, label = secrets.password_strength(secrets.password_from_url(db_url))
    recent = (
        db.query(AuditLog)
        .filter(AuditLog.action.like("security.%"))
        .order_by(AuditLog.id.desc())
        .limit(12)
        .all()
    )
    payload = {
        "score": _score(checks),
        "checks": checks,
        "keys": keys,
        "grace_hours": int(getattr(settings, "KEY_ROTATION_GRACE_HOURS", 24) or 24),
        "max_age_days": int(getattr(settings, "KEY_MAX_AGE_DAYS", 90) or 90),
        "environment": (settings.ENVIRONMENT or "development").lower(),
        "master_key_source": secrets.master_key_source(),
        "database": {
            "masked_url": secrets.mask_connection_url(db_url),
            "engine": "postgresql" if not db_url.startswith("sqlite") else "sqlite",
            "strength": score,
            "strength_label": label,
            "rotated_at": secrets.get_setting(db, "db_password_rotated_at", "") or "",
        },
        "activity": [
            {
                "action": row.action.replace("security.", "").replace("_", " "),
                "target": row.target,
                "at": row.created_at.isoformat() if row.created_at else "",
                "meta": json.loads(row.meta_json or "{}"),
            }
            for row in recent
        ],
    }
    _OVERVIEW_CACHE["payload"] = payload
    _OVERVIEW_CACHE["at"] = _time.monotonic()
    return payload


class PasswordBody(BaseModel):
    password: str = ""


class RotateBody(BaseModel):
    password: str = ""
    grace_hours: Optional[int] = None
    note: str = ""


def _confirm_password(actor: dict, password: str) -> None:
    """Destructive actions require the operator's own login password."""
    if actor.get("kind") == "school" and actor.get("school"):
        stored = getattr(actor["school"], "password_hash", "") or ""
        if not verify_password(password or "", stored):
            raise HTTPException(status_code=400, detail="Your account password is incorrect.")
        return
    member = actor.get("member")
    if member is not None:
        if verify_password(password or "", getattr(member, "password_hash", "") or ""):
            return
    raise HTTPException(status_code=400, detail="Please confirm your account password.")


@router.post("/admin/security/keys/rotate")
def rotate_signing_key(
    body: RotateBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_security")),
):
    _confirm_password(actor, body.password)
    label, _ = _actor_identity(actor)
    secrets.ensure_bootstrap(db)
    requested = body.grace_hours
    applied = int(
        requested
        if requested is not None
        else (getattr(get_settings(), "KEY_ROTATION_GRACE_HOURS", 24) or 24)
    )
    applied = max(0, min(applied, 24 * 7))
    row = secrets.rotate_key(
        db,
        "token_signing",
        created_by=label,
        note=body.note or "Manual rotation from Security page",
        grace_hours=applied,
    )
    _invalidate_overview()
    _audit(
        db,
        actor,
        "security.signing_key_rotated",
        target=row.key_id,
        meta={"fingerprint": row.fingerprint, "grace_hours": applied},
        request=request,
    )
    return {
        "ok": True,
        "key_id": row.key_id,
        "grace_hours": applied,
        "message": "New key is live. Existing sessions keep working during the grace window.",
    }


@router.post("/admin/security/keys/{key_id}/retire")
def retire_signing_key(
    key_id: str,
    body: PasswordBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_security")),
):
    _confirm_password(actor, body.password)
    if not secrets.retire_key(db, key_id):
        raise HTTPException(status_code=404, detail="Key not found.")
    _invalidate_overview()
    _audit(db, actor, "security.signing_key_retired", target=key_id, request=request)
    return {"ok": True, "message": "Key retired. Sessions signed with it must sign in again."}


@router.post("/admin/security/sign-out-everyone")
def sign_out_everyone(
    body: PasswordBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_security")),
):
    _confirm_password(actor, body.password)
    revoked = db.query(RefreshSession).filter(RefreshSession.revoked_at.is_(None)).all()
    now = datetime.now(timezone.utc)
    for row in revoked:
        row.revoked_at = now
    db.commit()
    _invalidate_overview()
    _audit(db, actor, "security.signed_out_everyone", meta={"devices": len(revoked)}, request=request)
    return {
        "ok": True,
        "devices": len(revoked),
        "message": "Refresh sessions cleared. People stay signed in until their current access pass expires (up to 15 minutes).",
    }


class DbUrlBody(BaseModel):
    password: str = ""
    database_url: str = ""


def _test_connection(url: str) -> tuple:
    """Open a throwaway engine and run SELECT 1. Never touches the live engine."""
    from sqlalchemy import create_engine

    engine = None
    try:
        kwargs: Dict[str, Any] = {"pool_pre_ping": True}
        if url.startswith("sqlite"):
            kwargs = {"connect_args": {"check_same_thread": False}}
        else:
            kwargs.update({"pool_size": 1, "max_overflow": 0, "connect_args": {"connect_timeout": 8}})
        engine = create_engine(url, future=True, **kwargs)
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, "Connection successful."
    except Exception as exc:  # noqa: BLE001
        from urllib.parse import urlparse

        from sqlalchemy.exc import OperationalError

        if isinstance(exc, OperationalError):
            try:
                host = urlparse(url).hostname or "the database"
            except Exception:  # noqa: BLE001
                host = "the database"
            blob = str(getattr(exc, "orig", None) or exc).lower()
            if "refused" in blob:
                reason = "connection refused"
            elif "timed out" in blob or "timeout" in blob:
                reason = "connection timed out"
            elif "password" in blob or "authentication" in blob:
                reason = "the login or password was rejected"
            else:
                reason = "the server did not answer"
            return False, f"Could not reach the database at {host}: {reason}."
        return False, f"{exc.__class__.__name__}: {str(exc)[:240]}"
    finally:
        if engine is not None:
            try:
                engine.dispose()
            except Exception:  # noqa: BLE001
                pass


@router.post("/admin/security/database/test")
def test_database_credentials(
    body: DbUrlBody,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_security")),
):
    url = (body.database_url or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="Paste the full new connection link.")
    if "://" not in url:
        raise HTTPException(
            status_code=400,
            detail="That does not look like a connection link. It must start with postgresql://",
        )
    score, label = secrets.password_strength(secrets.password_from_url(url))
    ok, message = _test_connection(url)
    return {"ok": ok, "message": message, "strength": score, "strength_label": label}


@router.post("/admin/security/database/apply")
def apply_database_credentials(
    body: DbUrlBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_security")),
):
    """Write the new connection link to `.env` after a successful live test."""
    _confirm_password(actor, body.password)
    url = (body.database_url or "").strip()
    if "://" not in url:
        raise HTTPException(status_code=400, detail="Paste a valid connection link first.")
    score, _ = secrets.password_strength(secrets.password_from_url(url))
    if score < 45:
        raise HTTPException(
            status_code=400,
            detail="That password is too weak. Use 20+ random characters from Supabase's generator.",
        )
    ok, message = _test_connection(url)
    if not ok:
        raise HTTPException(status_code=400, detail=f"New link was not saved because the test failed. {message}")

    backup = None
    url_changed = True
    try:
        backup = secrets.write_env_value("DATABASE_URL", url)
    except Exception as exc:  # noqa: BLE001
        # Serverless / read-only filesystems: keep the change in the platform store
        # and tell the operator exactly what to set.
        log.warning("Could not write .env: %s", exc)
        url_changed = False
        secrets.set_setting(db, "pending_database_url", url, updated_by=_actor_identity(actor)[0])

    secrets.set_setting(
        db,
        "db_password_rotated_at",
        datetime.now(timezone.utc).isoformat(),
        updated_by=_actor_identity(actor)[0],
    )
    os.environ["DATABASE_URL"] = url
    try:
        get_settings.cache_clear()  # refresh cached settings for this process
    except Exception:  # noqa: BLE001
        pass
    _audit(
        db,
        actor,
        "security.database_password_rotated",
        target=secrets.mask_connection_url(url),
        meta={"env_written": url_changed},
        request=request,
    )
    return {
        "ok": True,
        "env_written": url_changed,
        "backup": str(backup) if backup else "",
        "restart_required": True,
        "message": (
            "New connection link verified and saved. Restart the backend so every worker picks it "
            "up, then reload this page to confirm."
            if url_changed
            else "Connection verified. This server's file system is read-only — set DATABASE_URL in "
            "your hosting secret settings to the link you pasted, then redeploy."
        ),
    }
