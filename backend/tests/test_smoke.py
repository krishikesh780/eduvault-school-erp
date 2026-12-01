"""Smoke tests: boot the API against a throwaway SQLite DB and hit the probes."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_smoke.db"
if _TEST_DB.exists():
    _TEST_DB.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{_TEST_DB.as_posix()}"
os.environ["RUN_DB_SEED"] = "1"
os.environ["ENVIRONMENT"] = "development"
os.environ["SECRET_KEY"] = "ci-smoke-test-secret-key-0000000000000000"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def test_health_is_ok():
    with TestClient(app) as client:
        resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["db_status"] == "ok"


def test_ready_reports_db_ok():
    with TestClient(app) as client:
        resp = client.get("/ready")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ready"


def test_public_website_samples_available():
    with TestClient(app) as client:
        resp = client.get("/api/v1/public/website-samples")
    assert resp.status_code == 200
    assert isinstance(resp.json(), (list, dict))
