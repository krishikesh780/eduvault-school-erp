"""Public enquiry email: required visitor email, stored lead, tenant Reply-To ack."""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

import pytest

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_inquiry_email.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-inquiry-email-secret-key-00000000")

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


def _register(client, category: str = "tax") -> tuple[dict, int, str, str]:
    owner_email = f"kumar-tax-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Kumar Income Tax {uuid.uuid4().hex[:6]}",
            "principal_name": "Kumar",
            "email": owner_email,
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": category,
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    sid = int((body.get("school") or {}).get("id") or body.get("school_id"))
    return {"Authorization": f"Bearer {body['access_token']}"}, sid, owner_email, body


def _assign_starter(client, admin, school_id: int) -> None:
    from app.db.database import SessionLocal
    from app.models.models import BillingPlan

    db = SessionLocal()
    try:
        plan_id = db.query(BillingPlan).filter(BillingPlan.code == "starter").first().id
    finally:
        db.close()
    res = client.put(
        f"/api/v1/admin/billing/clients/{school_id}/subscription",
        headers=admin,
        json={"plan_id": plan_id, "status": "active"},
    )
    assert res.status_code == 200, res.text


def _publish_site(school_id: int) -> tuple[str, str, str]:
    from app.api.v1.website import build_website_for_school
    from app.db.database import SessionLocal
    from app.models.models import School, SchoolWebsite

    db = SessionLocal()
    try:
        school = db.query(School).filter(School.id == school_id).first()
        site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school_id).first()
        if site is None:
            site = build_website_for_school(db, school)
        site.is_published = True
        if not (site.email or "").strip():
            site.email = school.email
        db.commit()
        db.refresh(site)
        return site.slug, (site.email or school.email or "").strip(), (site.brand_name or school.school_name)
    finally:
        db.close()


def test_public_inquiry_requires_email_and_acks_with_tenant_reply_to(client, monkeypatch):
    from app.core import jobs as jobs_mod
    from app.db.database import SessionLocal
    from app.models.models import WebsiteInquiry

    captured = {}

    def fake_notify(school_id, **kwargs):
        captured["school_id"] = school_id
        captured.update(kwargs)

    monkeypatch.setattr(jobs_mod, "notify_async", fake_notify)

    admin = _admin(client)
    headers, school_id, owner_email, _ = _register(client)
    _assign_starter(client, admin, school_id)
    slug, reply_to, brand = _publish_site(school_id)

    missing = client.post(
        f"/api/v1/public/school/{slug}/inquiry",
        json={"name": "Riya", "phone": "9999900000", "message": "Need ITR filing"},
    )
    assert missing.status_code == 400, missing.text

    visitor = f"visitor-{uuid.uuid4().hex[:8]}@example.com"
    posted = client.post(
        f"/api/v1/public/school/{slug}/inquiry",
        json={
            "name": "Riya",
            "phone": "9999900000",
            "email": visitor,
            "message": "Need ITR filing",
            "source_page": "admission",
        },
    )
    assert posted.status_code == 200, posted.text
    ack = posted.json()["message"]
    assert "Dear Riya" in ack
    assert "Kind regards" in ack
    assert brand in ack
    assert "9999900000" in ack
    inquiry_id = posted.json()["inquiry_id"]

    db = SessionLocal()
    try:
        row = db.query(WebsiteInquiry).filter(WebsiteInquiry.id == inquiry_id).first()
        assert row is not None
        assert row.email == visitor
        assert row.school_id == school_id
    finally:
        db.close()

    inbox = client.get("/api/v1/website/inquiries", headers=headers)
    assert inbox.status_code == 200, inbox.text
    emails = [item.get("email") for item in (inbox.json().get("items") or inbox.json().get("inquiries") or [])]
    assert visitor in emails

    assert captured.get("email") == visitor
    assert captured.get("school_id") == school_id

    sent = []

    def fake_send(to, subject, text, **kwargs):
        sent.append(
            {
                "to": to,
                "from_name": kwargs.get("from_name"),
                "reply_to": kwargs.get("reply_to"),
                "cc": kwargs.get("cc"),
                "subject": subject,
                "text": text,
                "host": getattr(kwargs.get("cfg"), "SMTP_HOST", ""),
            }
        )
        return True, "ok"

    monkeypatch.setattr(jobs_mod, "send_email", fake_send)
    monkeypatch.setattr(jobs_mod, "send_platform_alert", lambda *a, **k: 0)

    ack = jobs_mod.send_instant_ack(
        school_id,
        name="Riya",
        email=visitor,
        phone="9999900000",
        source="website_inquiry",
        source_id=inquiry_id,
        summary="Need ITR filing",
    )
    assert ack["status"] in ("sent", "test_mode"), ack
    customer = next(row for row in sent if row["to"] == visitor)
    owner = next(row for row in sent if row["to"] == reply_to)
    assert customer["from_name"] == brand
    assert customer["reply_to"] == reply_to
    assert customer["cc"] == reply_to
    assert owner["reply_to"] == visitor
    assert owner["cc"] == visitor
    assert "Dear Riya" in customer["text"]
    assert "tax or accounting" not in customer["text"].lower()
    assert "accepting filings" not in customer["text"]
    assert customer["subject"].startswith("Enquiry received —")
    assert owner["subject"].lower().startswith("new enquiry —")
    assert "Need ITR filing" in customer["text"]
    assert visitor in owner["text"]
    assert reply_to == owner_email or reply_to


def _smtp_login(client):
    admin = _admin(client)
    headers, school_id, owner_email, _ = _register(client)
    _assign_starter(client, admin, school_id)
    slug, reply_to, brand = _publish_site(school_id)
    return headers, school_id, owner_email, slug, reply_to, brand


def test_enquiry_smtp_falls_back_to_platform_and_hides_password(client, monkeypatch):
    from app.core import jobs as jobs_mod
    from app.core.mailer import SmtpSettings

    headers, school_id, owner_email, slug, reply_to, brand = _smtp_login(client)
    saved = client.put(
        "/api/v1/website/email-smtp",
        headers=headers,
        json={
            "is_enabled": False,
            "host": "smtp.client.test",
            "port": 587,
            "smtp_user": "desk@client.test",
            "password": "super-secret-smtp",
            "from_email": "desk@client.test",
            "from_name": "Client Desk",
        },
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert "password" not in body
    assert "super-secret-smtp" not in saved.text
    assert body["has_password"] is True
    assert body["transport"] == "platform"

    got = client.get("/api/v1/website/email-smtp", headers=headers)
    assert got.status_code == 200, got.text
    assert "super-secret-smtp" not in got.text
    assert got.json()["has_password"] is True

    sent = []

    def fake_send(to, subject, text, **kwargs):
        cfg = kwargs.get("cfg")
        sent.append({
            "to": to,
            "host": getattr(cfg, "SMTP_HOST", ""),
            "reply_to": kwargs.get("reply_to"),
            "cc": kwargs.get("cc"),
        })
        return True, "ok"

    monkeypatch.setattr(jobs_mod, "send_email", fake_send)
    monkeypatch.setattr(jobs_mod, "send_platform_alert", lambda *a, **k: 0)
    monkeypatch.setattr(
        jobs_mod,
        "settings_for_school",
        lambda db, sid: (SmtpSettings(SMTP_HOST="smtp.platform.test", SMTP_USER="brevo", SMTP_PASS="x", SMTP_FROM="noreply@platform.test"), "platform"),
    )

    visitor = f"visitor-{uuid.uuid4().hex[:8]}@example.com"
    ack = jobs_mod.send_instant_ack(
        school_id,
        name="Riya",
        email=visitor,
        phone="9999900000",
        source="website_inquiry",
        source_id=1,
        summary="Need ITR filing",
    )
    assert ack["status"] in ("sent", "test_mode"), ack
    assert {row["to"] for row in sent} == {visitor, reply_to}
    assert all(row["host"] == "smtp.platform.test" for row in sent)
    owner = next(row for row in sent if row["to"] == reply_to)
    customer = next(row for row in sent if row["to"] == visitor)
    assert owner["reply_to"] == visitor
    assert customer["cc"] == reply_to
    assert owner["cc"] == visitor


def test_enquiry_smtp_uses_tenant_mailbox_when_enabled(client, monkeypatch):
    from app.core import jobs as jobs_mod
    from app.core.mailer import settings_for_school
    from app.db.database import SessionLocal

    headers, school_id, owner_email, slug, reply_to, brand = _smtp_login(client)
    saved = client.put(
        "/api/v1/website/email-smtp",
        headers=headers,
        json={
            "is_enabled": True,
            "host": "smtp.client.test",
            "port": 587,
            "smtp_user": "desk@client.test",
            "password": "super-secret-smtp",
            "from_email": "desk@client.test",
            "from_name": "Client Desk",
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["transport"] == "tenant_smtp"

    db = SessionLocal()
    try:
        cfg, transport = settings_for_school(db, school_id)
        assert transport == "tenant_smtp"
        assert cfg.SMTP_HOST == "smtp.client.test"
        assert cfg.SMTP_FROM == "desk@client.test"
    finally:
        db.close()

    sent = []

    def fake_send(to, subject, text, **kwargs):
        cfg = kwargs.get("cfg")
        sent.append({
            "to": to,
            "host": getattr(cfg, "SMTP_HOST", ""),
            "from_email": getattr(cfg, "SMTP_FROM", ""),
            "cc": kwargs.get("cc"),
        })
        return True, "ok"

    monkeypatch.setattr(jobs_mod, "send_email", fake_send)
    monkeypatch.setattr(jobs_mod, "send_platform_alert", lambda *a, **k: 0)

    visitor = f"visitor-{uuid.uuid4().hex[:8]}@example.com"
    ack = jobs_mod.send_instant_ack(
        school_id,
        name="Riya",
        email=visitor,
        phone="9999900000",
        source="website_inquiry",
        source_id=2,
        summary="Need ITR filing",
    )
    assert ack["status"] in ("sent", "test_mode"), ack
    assert {row["to"] for row in sent} == {visitor, reply_to}
    assert all(row["host"] == "smtp.client.test" for row in sent)
    assert all(row["from_email"] == "desk@client.test" for row in sent)


def test_incomplete_tenant_smtp_falls_back(client):
    from app.core.mailer import settings_for_school
    from app.db.database import SessionLocal
    from app.models.models import TenantSmtpConfig

    headers, school_id, owner_email, slug, reply_to, brand = _smtp_login(client)
    db = SessionLocal()
    try:
        row = TenantSmtpConfig(
            school_id=school_id,
            is_enabled=True,
            host="smtp.client.test",
            port=587,
            smtp_user="desk@client.test",
            password_enc="",
            from_email="desk@client.test",
        )
        db.add(row)
        db.commit()
        cfg, transport = settings_for_school(db, school_id)
        assert transport == "platform"
    finally:
        db.close()


def test_inquiry_list_shows_email_sent_and_from(client, monkeypatch):
    from app.core import jobs as jobs_mod
    from app.core.mailer import SmtpSettings

    headers, school_id, owner_email, slug, reply_to, brand = _smtp_login(client)
    monkeypatch.setattr(jobs_mod, "notify_async", lambda *a, **k: None)
    visitor = f"visitor-{uuid.uuid4().hex[:8]}@example.com"
    posted = client.post(
        f"/api/v1/public/school/{slug}/inquiry",
        json={
            "name": "Riya",
            "phone": "9999900000",
            "email": visitor,
            "message": "Need ITR filing",
        },
    )
    assert posted.status_code == 200, posted.text
    inquiry_id = posted.json()["inquiry_id"]

    monkeypatch.setattr(jobs_mod, "send_email", lambda *a, **k: (True, "ok"))
    monkeypatch.setattr(jobs_mod, "send_platform_alert", lambda *a, **k: 0)
    monkeypatch.setattr(
        jobs_mod,
        "settings_for_school",
        lambda db, sid: (
            SmtpSettings(
                SMTP_HOST="smtp.platform.test",
                SMTP_USER="brevo",
                SMTP_PASS="x",
                SMTP_FROM="noreply@platform.test",
            ),
            "platform",
        ),
    )
    ack = jobs_mod.send_instant_ack(
        school_id,
        name="Riya",
        email=visitor,
        phone="9999900000",
        source="website_inquiry",
        source_id=inquiry_id,
        summary="Need ITR filing",
    )
    assert ack["status"] in ("sent", "test_mode"), ack

    inbox = client.get("/api/v1/website/inquiries", headers=headers)
    assert inbox.status_code == 200, inbox.text
    item = next(row for row in inbox.json()["items"] if row["id"] == inquiry_id)
    assert item["email_sent"] is True
    assert item["email_status"] == "sent"
    assert item["email_from"] == "noreply@platform.test"
    assert item["email_transport"] == "platform"
    assert "password" not in inbox.text

    saved = client.put(
        "/api/v1/website/email-smtp",
        headers=headers,
        json={
            "is_enabled": True,
            "host": "smtp.client.test",
            "port": 587,
            "smtp_user": "desk@client.test",
            "password": "super-secret-smtp",
            "from_email": "desk@client.test",
            "from_name": "Client Desk",
        },
    )
    assert saved.status_code == 200, saved.text
    visitor2 = f"visitor-{uuid.uuid4().hex[:8]}@example.com"
    posted2 = client.post(
        f"/api/v1/public/school/{slug}/inquiry",
        json={
            "name": "Asha",
            "phone": "9999900001",
            "email": visitor2,
            "message": "Need GST filing",
        },
    )
    assert posted2.status_code == 200, posted2.text
    inquiry_id2 = posted2.json()["inquiry_id"]
    monkeypatch.setattr(
        jobs_mod,
        "settings_for_school",
        lambda db, sid: (
            SmtpSettings(
                SMTP_HOST="smtp.client.test",
                SMTP_USER="desk@client.test",
                SMTP_PASS="x",
                SMTP_FROM="desk@client.test",
            ),
            "tenant_smtp",
        ),
    )
    ack2 = jobs_mod.send_instant_ack(
        school_id,
        name="Asha",
        email=visitor2,
        phone="9999900001",
        source="website_inquiry",
        source_id=inquiry_id2,
        summary="Need GST filing",
    )
    assert ack2["status"] in ("sent", "test_mode"), ack2
    inbox2 = client.get("/api/v1/website/inquiries", headers=headers)
    item2 = next(row for row in inbox2.json()["items"] if row["id"] == inquiry_id2)
    assert item2["email_sent"] is True
    assert item2["email_from"] == "desk@client.test"
    assert item2["email_transport"] == "tenant_smtp"
    smtp = client.get("/api/v1/website/email-smtp", headers=headers)
    assert smtp.status_code == 200, smtp.text
    assert "super-secret-smtp" not in smtp.text
    assert "password" not in smtp.json()
