"""Website design requests stay inside the client's plan."""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_website_requests.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-website-requests-secret-key-000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def test_free_plan_cannot_request_a_custom_domain():
    with TestClient(app) as client:
        email = f"request-{uuid.uuid4().hex[:10]}@example.com"
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "school_name": f"Request {uuid.uuid4().hex[:6]}",
                "principal_name": "Request Tester",
                "email": email,
                "password": "demo12345",
                "phone": "9876500000",
                "city": "Delhi",
                "business_category": "school",
                "plan_code": "free",
            },
        )
        assert reg.status_code == 200, reg.text
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
        res = client.post(
            "/api/v1/website/requests",
            json={"theme_refs": ["royal"], "requested_domain": "free-school.example"},
            headers=headers,
        )
        assert res.status_code == 402, res.text
        mine = client.get("/api/v1/website/requests/mine", headers=headers)
        assert mine.status_code == 200, mine.text
        assert mine.json()["active"] is None
        cross = client.post(
            "/api/v1/website/requests",
            json={"theme_refs": ["gym-iron"], "category": "school"},
            headers=headers,
        )
        assert cross.status_code == 403, cross.text
        assert client.get("/api/v1/website/requests/mine", headers=headers).json()["active"] is None


def test_declined_request_cannot_be_built():
    with TestClient(app) as client:
        email = f"closed-{uuid.uuid4().hex[:10]}@example.com"
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "school_name": f"Closed {uuid.uuid4().hex[:6]}",
                "principal_name": "Closed Tester",
                "email": email,
                "password": "demo12345",
                "phone": "9876500000",
                "city": "Delhi",
                "business_category": "gym",
                "plan_code": "free",
            },
        )
        assert reg.status_code == 200, reg.text
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
        created = client.post(
            "/api/v1/website/requests",
            json={"theme_refs": ["gym-iron"], "category": "gym"},
            headers=headers,
        )
        assert created.status_code == 200, created.text
        rid = created.json()["request"]["id"]
        admin = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
        assert admin.status_code == 200, admin.text
        admin_headers = {"Authorization": f"Bearer {admin.json()['access_token']}"}
        declined = client.put(
            f"/api/v1/website/admin/requests/{rid}",
            json={"status": "declined"},
            headers=admin_headers,
        )
        assert declined.status_code == 200, declined.text
        built = client.post(
            f"/api/v1/website/admin/requests/{rid}/build",
            json={"theme": "gym-iron"},
            headers=admin_headers,
        )
        assert built.status_code == 409, built.text
