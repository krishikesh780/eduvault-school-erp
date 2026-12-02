"""Firebase Authentication (Identity Platform) helper.

Identity only: Firebase owns credentials/IDs. Authorization stays in local RBAC tables.
Everything degrades gracefully when Firebase is not configured (AUTH_MODE=legacy or
missing FIREBASE_CREDENTIALS) so local/dev environments keep working.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Optional

import httpx
from app.core.config import get_settings

log = logging.getLogger(__name__)

_app = None
_app_failed = False

_IDENTITY_BASE = "https://identitytoolkit.googleapis.com/v1/accounts"


class FirebaseAuthError(Exception):
    def __init__(self, code: str, message: str = ""):
        self.code = code
        self.message = message or code
        super().__init__(f"{code}: {self.message}")


def _settings():
    return get_settings()


def _api_key() -> str:
    """Secret Manager/pipes often add a trailing newline; always trim it."""
    return (_settings().FIREBASE_API_KEY or "").strip()


def is_configured() -> bool:
    cfg = _settings()
    return bool((cfg.FIREBASE_CREDENTIALS or "").strip())


def _ensure_app():
    """Lazily initialise firebase_admin from the FIREBASE_CREDENTIALS JSON string."""
    global _app, _app_failed
    if _app is not None or _app_failed:
        return _app
    cfg = _settings()
    raw = (cfg.FIREBASE_CREDENTIALS or "").strip()
    if not raw:
        _app_failed = True
        return None
    try:
        import firebase_admin
        from firebase_admin import credentials

        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            # Allow a file path too (local dev convenience).
            with open(raw, "r", encoding="utf-8") as fh:
                data = json.load(fh)
        cred = credentials.Certificate(data)
        options = {"projectId": cfg.FIREBASE_PROJECT_ID} if cfg.FIREBASE_PROJECT_ID else None
        _app = firebase_admin.initialize_app(cred, options)
        log.info("Firebase Admin SDK initialised for project %s", cfg.FIREBASE_PROJECT_ID)
    except Exception as exc:  # pragma: no cover - depends on environment
        _app_failed = True
        log.warning("Firebase Admin SDK init failed: %s", exc)
        return None
    return _app


def _error_code(payload: dict) -> str:
    message = ((payload or {}).get("error") or {}).get("message") or "UNKNOWN"
    # Firebase returns e.g. "INVALID_LOGIN_CREDENTIALS", "EMAIL_NOT_FOUND", "USER_DISABLED"
    return message.split(":")[0].strip() or "UNKNOWN"


def sign_in_with_password(email: str, password: str) -> dict:
    """Sign in through Identity Toolkit REST. Raises FirebaseAuthError on failure."""
    _settings()  # fail-fast on config errors; only the API key is needed here
    key = _api_key()
    if not key:
        raise FirebaseAuthError("NOT_CONFIGURED", "FIREBASE_API_KEY is not set")
    url = f"{_IDENTITY_BASE}:signInWithPassword?key={key}"
    body = {"email": email, "password": password, "returnSecureToken": True}
    try:
        resp = httpx.post(url, json=body, timeout=15)
    except Exception as exc:
        raise FirebaseAuthError("NETWORK", str(exc)) from exc
    data = resp.json() if resp.content else {}
    if resp.status_code >= 400 or "error" in data:
        raise FirebaseAuthError(_error_code(data), (data.get("error") or {}).get("message", ""))
    return {
        "uid": data.get("localId", ""),
        "id_token": data.get("idToken", ""),
        "refresh_token": data.get("refreshToken", ""),
        "email": data.get("email", email),
    }


def verify_id_token(token: str) -> Optional[dict]:
    """Verify a Firebase ID token (needs Admin SDK credentials)."""
    if not _ensure_app():
        return None
    try:
        from firebase_admin import auth as fb_auth

        return fb_auth.verify_id_token(token)
    except Exception as exc:
        log.info("Firebase ID token verification failed: %s", exc)
        return None


def get_user_by_email(email: str) -> Optional[dict]:
    if not _ensure_app():
        return None
    try:
        from firebase_admin import auth as fb_auth

        user = fb_auth.get_user_by_email(email)
        return {"uid": user.uid, "email": user.email, "disabled": user.disabled}
    except Exception:
        return None


def create_user(email: str, password: str) -> Optional[str]:
    """Create (or return existing) Firebase user. Returns uid or None when unconfigured."""
    if not _ensure_app():
        return None
    from firebase_admin import auth as fb_auth

    try:
        user = fb_auth.create_user(email=email, password=password, email_verified=False)
        return user.uid
    except fb_auth.EmailAlreadyExistsError:
        existing = get_user_by_email(email)
        return (existing or {}).get("uid")
    except Exception as exc:
        log.warning("Firebase create_user failed for %s: %s", email, exc)
        return None


def set_password(uid: str, password: str) -> bool:
    if not _ensure_app():
        return False
    try:
        from firebase_admin import auth as fb_auth

        fb_auth.update_user(uid, password=password)
        return True
    except Exception as exc:
        log.warning("Firebase set_password failed for %s: %s", uid, exc)
        return False


def set_email(uid: str, email: str) -> bool:
    """Change the Firebase identity email (keeps sign-in working after a rename)."""
    if not _ensure_app():
        return False
    try:
        from firebase_admin import auth as fb_auth

        fb_auth.update_user(uid, email=email)
        return True
    except Exception as exc:
        log.warning("Firebase set_email failed for %s: %s", uid, exc)
        return False


def set_disabled(uid: str, disabled: bool) -> bool:
    if not _ensure_app():
        return False
    try:
        from firebase_admin import auth as fb_auth

        fb_auth.update_user(uid, disabled=disabled)
        return True
    except Exception:
        return False


def password_reset_link(email: str) -> Optional[str]:
    """Generate a Firebase password reset link (caller delivers it via SMTP)."""
    if not _ensure_app():
        return None
    try:
        from firebase_admin import auth as fb_auth

        return fb_auth.generate_password_reset_link(email)
    except Exception as exc:
        log.info("Firebase password reset link failed for %s: %s", email, exc)
        return None


def send_password_reset_email(email: str) -> tuple[bool, str]:
    """Ask Firebase to email the reset link itself (works without our own SMTP).

    `continueUrl` brings the user back to our branded sign-in page with a
    success state, so they are never stranded on a generic provider page.
    """
    key = _api_key()
    if not key:
        return False, "NO_API_KEY"
    url = f"{_IDENTITY_BASE}:sendOobCode?key={key}"
    payload = {"requestType": "PASSWORD_RESET", "email": email}
    base = (os.getenv("PUBLIC_APP_URL") or "").rstrip("/")
    if base:
        payload["continueUrl"] = f"{base}/login?reset=1"
    try:
        resp = httpx.post(url, json=payload, timeout=15)
        # A continueUrl on an unauthorised domain must never block the email.
        if resp.status_code >= 400 and "continueUrl" in payload:
            resp = httpx.post(
                url,
                json={"requestType": "PASSWORD_RESET", "email": email},
                timeout=15,
            )
    except Exception as exc:
        log.info("Firebase reset email failed for %s: %s", email, exc)
        return False, "NETWORK"
    if resp.status_code >= 400:
        code = _error_code(resp.json() if resp.content else {})
        log.info("Firebase reset email rejected for %s: %s", email, code)
        return False, code
    return True, "OK"


def revoke_refresh_tokens(uid: str) -> bool:
    if not _ensure_app():
        return False
    try:
        from firebase_admin import auth as fb_auth

        fb_auth.revoke_refresh_tokens(uid)
        return True
    except Exception:
        return False


def confirm_password_reset(oob_code: str, new_password: str) -> str:
    """Redeem a Firebase reset code. Returns the account email.

    Raises FirebaseAuthError with a machine code (EXPIRED_OOB_CODE,
    INVALID_OOB_CODE, WEAK_PASSWORD) so the UI can show a clear message.
    """
    key = _api_key()
    if not key:
        raise FirebaseAuthError("NOT_CONFIGURED", "FIREBASE_API_KEY is not set")
    url = f"{_IDENTITY_BASE}:resetPassword?key={key}"
    try:
        resp = httpx.post(url, json={"oobCode": oob_code, "newPassword": new_password}, timeout=20)
    except Exception as exc:
        raise FirebaseAuthError("NETWORK", str(exc)) from exc
    data = resp.json() if resp.content else {}
    if resp.status_code >= 400 or "error" in data:
        raise FirebaseAuthError(_error_code(data), (data.get("error") or {}).get("message", ""))
    return (data.get("email") or "").lower()


def check_reset_code(oob_code: str) -> Optional[str]:
    """Validate a reset code before showing the form. Returns email when valid."""
    key = _api_key()
    if not key:
        return None
    url = f"{_IDENTITY_BASE}:resetPassword?key={key}"
    try:
        resp = httpx.post(url, json={"oobCode": oob_code}, timeout=15)
    except Exception:
        return None
    data = resp.json() if resp.content else {}
    if resp.status_code >= 400 or "error" in data:
        return None
    return (data.get("email") or "").lower()
