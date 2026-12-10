"""Client custom domains: Firebase Hosting mapping, records and one-click DNS.

The bug these pin: the panel used to hand out Cloud Run records
(`ghs.googlehosted.com`, `216.239.x.x`) while this deployment is served by
Firebase Hosting, so a correctly-configured domain still showed "Invalid".
"""

from __future__ import annotations

import json
import os
import tempfile
import uuid
from pathlib import Path
from types import SimpleNamespace

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_client_domains.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-client-domains-secret-key-000000")

from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

_SITE = "eduvault-school-erp"
# Unique per run: the test DB file is reused, and a domain is unique per tenant.
_DOMAIN = f"kumartax-{uuid.uuid4().hex[:8]}.in"

_FIREBASE_MAPPING = {
    "customDomain": _DOMAIN,
    "hostState": "HOST_ACTIVE",
    "ownershipState": "OWNERSHIP_ACTIVE",
    "cert": {"type": "DEDICATED", "state": "CERT_ACTIVE"},
    "requiredDnsUpdates": {
        "discovered": [],
        "desired": [
            {
                "domainName": _DOMAIN,
                "records": [
                    {"domainName": _DOMAIN, "type": "A", "rdata": "199.36.158.100", "requiredAction": "ADD"},
                    {"domainName": _DOMAIN, "type": "A", "rdata": "151.101.65.195", "requiredAction": "ADD"},
                ],
            },
            {
                "domainName": f"www.{_DOMAIN}",
                "records": [
                    {
                        "domainName": f"www.{_DOMAIN}",
                        "type": "CNAME",
                        "rdata": f"{_SITE}.web.app",
                        "requiredAction": "ADD",
                    },
                ],
            },
        ],
    },
}


def _admin(client) -> dict:
    res = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _register(client) -> tuple[dict, int, str]:
    email = f"dom-{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={
            "school_name": f"Domain Test {uuid.uuid4().hex[:6]}",
            "principal_name": "Domain Tester",
            "email": email,
            "password": "demo12345",
            "phone": "9876500000",
            "city": "Delhi",
            "business_category": "tax",
            "plan_code": "free",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, int(body["school"]["id"]), email


# ── provider mapping ───────────────────────────────────────────────────────
def test_firebase_mapping_normalizes_to_live():
    from app.core import firebase_domains

    out = firebase_domains.normalize(_FIREBASE_MAPPING)
    assert out["state"] == "active"
    assert out["ready"] is True
    assert out["ssl"] == "active"
    assert out["live_url"] == f"https://{_DOMAIN}"
    assert out["provider"] == "firebase"
    values = {(r["type"], r["value"]) for r in out["records"]}
    assert ("A", "199.36.158.100") in values
    assert ("CNAME", f"{_SITE}.web.app") in values
    # Removed records and blanks never reach the panel.
    assert all(r["value"] for r in out["records"])


def test_firebase_mapping_pending_keeps_records():
    from app.core import firebase_domains

    pending = json.loads(json.dumps(_FIREBASE_MAPPING))
    pending["hostState"] = "HOST_UNHOSTED"
    pending["cert"] = {"type": "DEDICATED", "state": "CERT_PREPARING"}
    out = firebase_domains.normalize(pending)
    assert out["state"] == "provisioning"
    assert out["ready"] is False
    assert out["live_url"] == ""
    assert len(out["records"]) == 3


def test_conflict_is_an_error_not_a_silent_pending():
    from app.core import firebase_domains

    conflict = dict(_FIREBASE_MAPPING, hostState="HOST_CONFLICT")
    out = firebase_domains.normalize(conflict)
    assert out["state"] == "error"
    assert out["ready"] is False


# ── records shown in the panel ─────────────────────────────────────────────
def _site_with_mapping(mapping: dict) -> SimpleNamespace:
    from app.core import firebase_domains

    return SimpleNamespace(
        custom_domain=_DOMAIN,
        dns_record_type="CNAME",
        dns_token="abc123",
        domain_status="pending_dns",
        domain_mapping_json=json.dumps(firebase_domains.normalize(mapping)),
        domain_mapping_status="provisioning",
    )


def test_dns_instructions_echo_provider_records():
    from app.api.v1.website import _dns_instructions

    site = _site_with_mapping(_FIREBASE_MAPPING)
    info = _dns_instructions(site, None)

    hosts = {(r["type"], r["host"]) for r in info["records"]}
    assert ("A", "@") in hosts
    assert ("CNAME", "www") in hosts
    assert ("TXT", f"_smartweb.{_DOMAIN}") in hosts
    assert all(r["type"] != "ALIAS" for r in info["records"])
    values = {r["value"] for r in info["records"]}
    assert f"{_SITE}.web.app" in values
    assert info["target"] == f"{_SITE}.web.app"
    assert info["provider"] == "firebase"


def test_dns_instructions_fall_back_when_unmapped():
    from app.api.v1.website import _dns_instructions

    site = SimpleNamespace(
        custom_domain=_DOMAIN,
        dns_record_type="CNAME",
        dns_token="abc123",
        domain_status="pending_dns",
        domain_mapping_json="{}",
        domain_mapping_status="missing",
    )
    info = _dns_instructions(site, None)
    types = {r["type"] for r in info["records"]}
    assert {"A", "CNAME", "TXT"} <= types
    assert "ALIAS" not in types


# ── Hostinger writes ───────────────────────────────────────────────────────
def test_hostinger_zone_groups_records():
    from app.core import hostinger_dns

    zone = hostinger_dns.build_zone(
        "example.com",
        [
            {"type": "A", "host": "@", "value": "1.1.1.1"},
            {"type": "A", "host": "@", "value": "2.2.2.2"},
            {"type": "CNAME", "host": "www", "value": "site.web.app"},
            {"type": "TXT", "host": "_smartweb.example.com", "value": "smartweb-verify=x"},
            {"type": "ALIAS", "host": "@", "value": "site.web.app"},
            {"type": "A", "host": "@", "value": "use ALIAS → site.web.app"},
        ],
    )
    by_type = {entry["type"]: entry for entry in zone}
    assert set(by_type) == {"A", "CNAME", "TXT"}  # ALIAS + display hints dropped
    assert by_type["A"]["name"] == "@"
    assert [r["content"] for r in by_type["A"]["records"]] == ["1.1.1.1", "2.2.2.2"]
    assert by_type["CNAME"]["name"] == "www"
    assert by_type["TXT"]["name"] == "_smartweb"


def test_hostinger_apply_posts_the_zone(monkeypatch):
    from app.core import hostinger_dns

    captured = {}

    class _Res:
        status_code = 200
        text = "{}"

    class _Client:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def put(self, url, headers=None, json=None):
            captured.update(url=url, headers=headers, body=json)
            return _Res()

    monkeypatch.setattr(hostinger_dns, "_setting", lambda name, default="": "tok-123" if name == "HOSTINGER_API_TOKEN" else default)
    monkeypatch.setattr(hostinger_dns.httpx, "Client", _Client)

    out = hostinger_dns.apply_records(
        "example.com", [{"type": "A", "host": "@", "value": "1.1.1.1"}]
    )
    assert out["ok"] is True
    assert out["state"] == "applied"
    assert captured["url"].endswith("/zones/example.com")
    assert captured["headers"]["Authorization"] == "Bearer tok-123"
    assert captured["body"]["overwrite"] is False
    assert captured["body"]["zone"][0]["name"] == "@"


def test_hostinger_without_token_is_manual(monkeypatch):
    from app.core import hostinger_dns

    monkeypatch.setattr(hostinger_dns, "_setting", lambda name, default="": default)
    out = hostinger_dns.apply_records("example.com", [{"type": "A", "host": "@", "value": "1.1.1.1"}])
    assert out["ok"] is False
    assert out["state"] == "manual"
    assert out["records"]  # the panel still gets something to copy


# ── edge proxying (Firebase Hosting rewrites) ──────────────────────────────
def test_request_public_host_prefers_forwarded_host():
    from app.api.v1.website import _request_public_host
    from starlette.requests import Request

    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "query_string": b"",
        "headers": [
            (b"host", b"eduvault-api-abc-as.a.run.app"),
            (b"x-forwarded-host", b"livicafe.in"),
        ],
    }
    assert _request_public_host(Request(scope)) == "livicafe.in"


def test_request_public_host_ignores_platform_hosts():
    from app.api.v1.website import _request_public_host
    from starlette.requests import Request

    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "query_string": b"",
        "headers": [(b"host", b"eduvault-school-erp.web.app"), (b"referer", b"https://livicafe.in/")],
    }
    assert _request_public_host(Request(scope)) == "livicafe.in"


def test_resolve_host_matches_behind_proxy(monkeypatch):
    from app.db.database import SessionLocal

    monkeypatch.setattr("app.core.hostinger_dns.registrar", lambda domain: "")
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        domain = f"proxy-{uuid.uuid4().hex[:8]}.in"
        saved = client.put(
            f"/api/v1/website/admin/clients/{sid}/dns",
            json={"custom_domain": domain},
            headers=admin,
        )
        assert saved.status_code == 200, saved.text

        db = SessionLocal()
        try:
            from app.models.models import SchoolWebsite

            site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == sid).first()
            site.is_published = True
            db.commit()
        finally:
            db.close()

        res = client.get(
            "/api/v1/public/resolve-host",
            headers={"host": "eduvault-api-abc.run.app", "x-forwarded-host": domain},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["matched"] is True and body["kind"] == "custom_domain", body


# ── endpoint guards ────────────────────────────────────────────────────────
def test_auto_apply_requires_permission_and_a_domain(monkeypatch):
    from app.core import hostinger_dns

    monkeypatch.setattr(hostinger_dns, "registrar", lambda domain: "")
    with TestClient(app) as client:
        tenant, sid, _ = _register(client)
        admin = _admin(client)

        # Tenant seats cannot drive platform DNS.
        assert (
            client.post(f"/api/v1/website/admin/clients/{sid}/dns/auto-apply", json={}, headers=tenant).status_code
            == 403
        )
        # No domain yet -> a clear 400, never a silent no-op.
        assert (
            client.post(f"/api/v1/website/admin/clients/{sid}/dns/auto-apply", json={}, headers=admin).status_code
            == 400
        )
        assert (
            client.post("/api/v1/website/admin/clients/99999999/dns/auto-apply", json={}, headers=admin).status_code
            == 404
        )


def test_auto_apply_reports_unsupported_registrar(monkeypatch):
    from app.core import hostinger_dns

    monkeypatch.setattr(hostinger_dns, "registrar", lambda domain: "")
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        saved = client.put(
            f"/api/v1/website/admin/clients/{sid}/dns",
            json={"custom_domain": _DOMAIN},
            headers=admin,
        )
        assert saved.status_code == 200, saved.text
        assert saved.json()["dns"]["records"], saved.text

        res = client.post(f"/api/v1/website/admin/clients/{sid}/dns/auto-apply", json={}, headers=admin)
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["state"] in ("unsupported", "manual"), body
        assert body["ok"] is False
        assert body["dns"]["records"], body
