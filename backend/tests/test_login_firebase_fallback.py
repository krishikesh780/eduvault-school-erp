"""A verified local password must sign in when Firebase still has the old one."""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_login_fallback.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-login-fallback-secret-key-000000000")
os.environ.setdefault("AUTH_MODE", "dual")
os.environ.setdefault("FIREBASE_API_KEY", "ci-firebase-key")

from app.core import firebase_auth as fb  # noqa: E402
from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def test_local_password_signs_in_when_firebase_rejects_it(monkeypatch):
    email = f"fallback-{uuid.uuid4().hex[:10]}@example.com"
    password = "demo12345"
    uid = f"firebase-stale-{uuid.uuid4().hex[:10]}"

    monkeypatch.setattr(fb, "is_configured", lambda: True)
    monkeypatch.setattr(
        fb,
        "sign_in_with_password",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(fb.FirebaseAuthError("INVALID_LOGIN_CREDENTIALS")),
    )
    monkeypatch.setattr(fb, "get_user_by_email", lambda _email: {"uid": uid, "email": email, "disabled": False})
    monkeypatch.setattr(fb, "set_password", lambda _uid, _password: True)
    monkeypatch.setattr(fb, "create_user", lambda _email, _password: uid)

    with TestClient(app) as client:
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "school_name": f"Fallback {uuid.uuid4().hex[:6]}",
                "principal_name": "Fallback Owner",
                "email": email,
                "password": password,
                "phone": "9876500000",
                "city": "Delhi",
                "business_category": "school",
                "plan_code": "free",
            },
        )
        assert reg.status_code == 200, reg.text
        login = client.post("/api/v1/auth/login", json={"email": email, "password": password})
        assert login.status_code == 200, login.text
        assert login.json().get("access_token")
