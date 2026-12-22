"""Per-plan AI writing quota: one source, auto-assigned, enforced on every tenant AI call."""

from __future__ import annotations

import json
import os
import tempfile
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_ai_plan_quota.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-ai-plan-quota-secret-key-0000000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _admin(client) -> dict:
    res = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _register(client) -> tuple[dict, int]:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"AI Quota {uuid.uuid4().hex[:6]}",
            "principal_name": "Quota Tester",
            "email": f"ai-quota-{uuid.uuid4().hex[:10]}@example.com",
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    sid = int((body.get("school") or {}).get("id") or body.get("school_id"))
    return {"Authorization": f"Bearer {body['access_token']}"}, sid


def _plan_ids(client, admin) -> dict:
    from app.db.database import SessionLocal
    from app.models.models import BillingPlan

    db = SessionLocal()
    try:
        return {p.code: p.id for p in db.query(BillingPlan).all()}
    finally:
        db.close()


def _assign(client, admin, school_id: int, code: str) -> None:
    plan_id = _plan_ids(client, admin)[code]
    res = client.put(
        f"/api/v1/admin/billing/clients/{school_id}/subscription",
        headers=admin,
        json={"plan_id": plan_id, "status": "active"},
    )
    assert res.status_code == 200, res.text


def _set_ai_used(school_id: int, count: int) -> None:
    from app.core import plans as P
    from app.db.database import SessionLocal
    from app.models.models import PlanUsage

    db = SessionLocal()
    try:
        per = P.period_now()
        row = (
            db.query(PlanUsage)
            .filter(
                PlanUsage.school_id == school_id,
                PlanUsage.period == per,
                PlanUsage.kind == "ai_build",
            )
            .first()
        )
        if count <= 0:
            if row:
                db.delete(row)
        elif row:
            row.count = count
        else:
            db.add(PlanUsage(school_id=school_id, period=per, kind="ai_build", count=count))
        db.commit()
    finally:
        db.close()


def _seed_build(school_id: int, rewrites_used: int = 0) -> None:
    from app.api.v1 import website as W
    from app.db.database import SessionLocal
    from app.models.models import AiWebsiteBuild

    db = SessionLocal()
    try:
        row = db.query(AiWebsiteBuild).filter(AiWebsiteBuild.school_id == school_id).first()
        if not row:
            row = AiWebsiteBuild(school_id=school_id)
            db.add(row)
        row.generated_json = json.dumps({"tagline": "Old tagline"})
        row.brief_json = "{}"
        row.rewrites_used = rewrites_used
        row.rewrite_date = W._utc_day()
        row.usage_date = W._utc_day()
        row.generations_used = 0
        row.is_locked = False
        db.commit()
    finally:
        db.close()


def _fake_conf():
    return SimpleNamespace(
        api_key="test-key",
        is_active=True,
        builder_enabled=True,
        provider="openai",
        base_url="https://example.invalid/v1",
        model="test-model",
        daily_limit=50,
    )


def test_plan_quota_get_put_updates_limits_bullet_and_audit(client):
    from app.db.database import SessionLocal
    from app.models.auth_models import AuditLog
    from app.models.models import BillingPlan

    admin = _admin(client)
    db = SessionLocal()
    try:
        row = db.query(BillingPlan).filter(BillingPlan.code == "starter").first()
        original = int(json.loads(row.limits_json)["ai_generations_per_month"])
        original_price = int(row.price_minor or 0)
        original_limits = {**json.loads(row.limits_json)}
        original_features = list(json.loads(row.features_json or "[]"))
    finally:
        db.close()

    try:
        put = client.put(
            "/api/v1/website/admin/ai-builder/plan-quotas",
            headers=admin,
            json={"plans": [{"code": "starter", "ai_generations_per_month": 7}]},
        )
        assert put.status_code == 200, put.text
        assert put.json()["changed"] == [{"code": "starter", "previous": original, "next": 7}]

        get = client.get("/api/v1/website/admin/ai-builder/plan-quotas", headers=admin)
        assert get.status_code == 200, get.text
        rows = {p["code"]: p for p in get.json()["plans"]}
        assert rows["starter"]["ai_generations_per_month"] == 7

        db = SessionLocal()
        try:
            row = db.query(BillingPlan).filter(BillingPlan.code == "starter").first()
            limits = json.loads(row.limits_json)
            features = json.loads(row.features_json or "[]")
            assert int(row.price_minor or 0) == original_price
            assert limits["ai_generations_per_month"] == 7
            for key, value in original_limits.items():
                if key != "ai_generations_per_month":
                    assert limits[key] == value
            assert any("7 full-site writes / month" in line for line in features)
            log = (
                db.query(AuditLog)
                .filter(AuditLog.action == "ai.plan_quota.updated")
                .order_by(AuditLog.id.desc())
                .first()
            )
            assert log is not None and "starter" in (log.meta_json or "")
        finally:
            db.close()

        plans = {p["code"]: p for p in client.get("/api/v1/admin/billing/plans", headers=admin).json()["plans"]}
        joined = " ".join(plans["starter"]["included_lines"])
        assert "AI writes content on all pages — 7 full-site writes / month" in joined
    finally:
        db = SessionLocal()
        try:
            row = db.query(BillingPlan).filter(BillingPlan.code == "starter").first()
            row.limits_json = json.dumps(original_limits)
            row.features_json = json.dumps(original_features)
            db.commit()
        finally:
            db.close()


def test_seed_quotas_and_assignment_apply_automatically(client):
    from app.core import plans as P

    expected = {"free": 1, "starter": 3, "growth": 25, "custom": 0}
    for code, quota in expected.items():
        assert P.default_limits_for_code(code)["ai_generations_per_month"] == quota

    admin = _admin(client)
    headers, school_id = _register(client)
    first = client.get("/api/v1/billing/me/quota", headers=headers)
    assert first.status_code == 200, first.text
    assert first.json()["quotas"]["ai_build"]["limit"] == 1

    for code, quota in expected.items():
        _assign(client, admin, school_id, code)
        res = client.get("/api/v1/billing/me/quota", headers=headers)
        assert res.status_code == 200, res.text
        meter = res.json()["quotas"]["ai_build"]
        assert meter["limit"] == quota
        assert meter["unlimited"] is (code == "custom")
        assert meter["allowed"] is True


def test_exhausted_plan_blocks_full_site_and_legacy_generation(client, monkeypatch):
    from app.api.v1 import website as W

    calls = {"count": 0}

    async def provider(*args, **kwargs):
        calls["count"] += 1
        raise RuntimeError("provider down")

    monkeypatch.setattr(W, "_get_ai_config", lambda db: _fake_conf())
    monkeypatch.setattr(W, "generate_site_content", provider)

    headers, school_id = _register(client)
    _set_ai_used(school_id, 1)

    legacy = client.post("/api/v1/website/ai/generate", headers=headers, json={})
    assert legacy.status_code == 402, legacy.text
    modern = client.post("/api/v1/website/ai/builder/generate", headers=headers, json={})
    assert modern.status_code == 402, modern.text
    assert calls["count"] == 0


def test_failed_provider_call_refunds_plan_write(client, monkeypatch):
    from app.api.v1 import website as W

    async def provider(*args, **kwargs):
        raise RuntimeError("provider down")

    monkeypatch.setattr(W, "_get_ai_config", lambda db: _fake_conf())
    monkeypatch.setattr(W, "generate_site_content", provider)

    headers, school_id = _register(client)
    _set_ai_used(school_id, 0)

    res = client.post("/api/v1/website/ai/builder/generate", headers=headers, json={})
    assert res.status_code == 502, res.text
    meter = client.get("/api/v1/billing/me/quota", headers=headers).json()["quotas"]["ai_build"]
    assert meter["used"] == 0 and meter["allowed"] is True

    legacy = client.post("/api/v1/website/ai/generate", headers=headers, json={})
    assert legacy.status_code == 502, legacy.text
    meter = client.get("/api/v1/billing/me/quota", headers=headers).json()["quotas"]["ai_build"]
    assert meter["used"] == 0 and meter["allowed"] is True


def test_studio_routes_gate_exhausted_plan_and_share_daily_cap(client, monkeypatch):
    from app.api.v1 import website as W

    compose_calls = {"count": 0}

    async def compose(*args, **kwargs):
        compose_calls["count"] += 1
        return {"tagline": "New tagline"}

    monkeypatch.setattr(W, "_get_ai_config", lambda db: _fake_conf())
    monkeypatch.setattr(W, "compose_field_copy", compose)

    admin = _admin(client)
    headers, school_id = _register(client)
    _assign(client, admin, school_id, "growth")
    _set_ai_used(school_id, 0)
    _seed_build(school_id, rewrites_used=19)

    site_text = {"fields": [{"key": "tagline", "label": "Tagline", "kind": "text", "current": "Old"}], "mode": "rewrite"}
    rewrite = {"section": "tagline", "text": "Old tagline"}

    ok = client.post("/api/v1/website/ai/site-text", headers=headers, json=site_text)
    assert ok.status_code == 200, ok.text
    assert compose_calls["count"] == 1

    blocked_site = client.post("/api/v1/website/ai/site-text", headers=headers, json=site_text)
    assert blocked_site.status_code == 429, blocked_site.text
    blocked_rewrite = client.post("/api/v1/website/ai/builder/rewrite-section", headers=headers, json=rewrite)
    assert blocked_rewrite.status_code == 429, blocked_rewrite.text

    _seed_build(school_id, rewrites_used=0)
    _set_ai_used(school_id, 25)
    gate_rewrite = client.post("/api/v1/website/ai/builder/rewrite-section", headers=headers, json=rewrite)
    assert gate_rewrite.status_code == 402, gate_rewrite.text
    gate_site = client.post("/api/v1/website/ai/site-text", headers=headers, json=site_text)
    assert gate_site.status_code == 402, gate_site.text
    assert compose_calls["count"] == 1
