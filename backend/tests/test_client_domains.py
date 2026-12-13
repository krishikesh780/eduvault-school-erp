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

import pytest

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


@pytest.fixture(autouse=True)
def _offline_registrar(monkeypatch):
    """Never hit DNS-over-HTTPS from unit tests: the panel copy is deterministic."""
    from app.api.v1 import website as website_mod

    fallback = {
        "id": "other", "label": "", "panel_url": "", "docs_url": "",
        "note": "", "auto": False, "nameservers": [],
        "ns_panel_url": "", "ns_hint": "",
    }
    monkeypatch.setattr(
        website_mod, "_registrar_info", lambda domain, allow_network=True: dict(fallback)
    )


@pytest.fixture(autouse=True)
def _offline_zone_dns(monkeypatch):
    """Never talk to Cloudflare from unit tests.

    A developer with CLOUDFLARE_* exported (or present in `.env`) would otherwise
    create real zones while running the suite. Individual tests re-patch
    `_setting`/`_client` when they want the enabled path.
    """
    from app.core import zone_dns

    monkeypatch.setattr(zone_dns, "_setting", lambda name, default="": "")
    zone_dns._zone_cache.clear()
    zone_dns._STATUS_CACHE.clear()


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


def test_records_ignore_discovered_only():
    """`discovered` is the registrar's current DNS — never what we hand out."""
    from app.core import firebase_domains

    noisy = json.loads(json.dumps(_FIREBASE_MAPPING))
    noisy["requiredDnsUpdates"] = {
        "desired": [],
        "discovered": [
            {
                "domainName": _DOMAIN,
                "records": [
                    {"domainName": _DOMAIN, "type": "TXT", "rdata": "v=spf1 include:spf.registrar ~all", "requiredAction": "ADD"},
                    {"domainName": _DOMAIN, "type": "TXT", "rdata": "google-site-verification=abc", "requiredAction": "ADD"},
                ],
            }
        ],
    }
    assert firebase_domains._records(noisy) == []


def test_dns_instructions_ignore_noisy_discovered_records():
    """A messy registrar (extra TXT, missing www) never changes the 4-row set."""
    from app.api.v1.website import _dns_instructions

    clean = json.loads(json.dumps(_FIREBASE_MAPPING))
    noisy = json.loads(json.dumps(_FIREBASE_MAPPING))
    noisy["requiredDnsUpdates"]["discovered"] = [
        {
            "domainName": _DOMAIN,
            "records": [
                {"domainName": _DOMAIN, "type": "TXT", "rdata": "v=spf1 include:spf.registrar ~all", "requiredAction": "ADD"},
                {"domainName": _DOMAIN, "type": "CNAME", "rdata": "legacy.example.com", "requiredAction": "ADD"},
            ],
        }
    ]

    def shape(mapping):
        return {
            (r["type"], r["host"], r["key"])
            for r in _dns_instructions(_site_with_mapping(mapping), None)["records"]
        }

    expected = {
        ("A", "@", "apex"),
        ("CNAME", "www", "www"),
        ("TXT", "@", "platform"),
        ("TXT", f"_smartweb.{_DOMAIN}", "ownership"),
    }
    assert shape(clean) == expected
    assert shape(noisy) == expected
    # No discovered value ever leaks in as an emitted row.
    values = {r["value"] for r in _dns_instructions(_site_with_mapping(noisy), None)["records"]}
    assert "legacy.example.com" not in values
    assert not any("spf.registrar" in v for v in values)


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


def test_row_set_never_varies(monkeypatch):
    """The panel contract: the same row keys for every domain, every state.

    Apex IPs used to come from live DNS, so a resolution failure silently dropped
    the A row and an unmapped provider dropped the platform TXT — two different
    domains then showed a different number of rows.
    """
    from app.api.v1 import website as website_mod

    monkeypatch.setattr(website_mod, "_resolve_host", lambda name: [])
    monkeypatch.setattr(website_mod, "_platform_a_records", lambda: [])

    def shape(mapping):
        info = website_mod._dns_instructions(
            _site_with_mapping(mapping) if mapping is not None else _plain_site(), None
        )
        return [(r["type"], r["host"], r["key"]) for r in info["records"]]

    noisy = dict(_FIREBASE_MAPPING, requiredDnsUpdates={"desired": [], "discovered": []})
    expected_pairs = {("A", "@"), ("CNAME", "www"), ("TXT", "@"), ("TXT", f"_smartweb.{_DOMAIN}")}
    for rows in (shape(_FIREBASE_MAPPING), shape(noisy), shape(None)):
        assert {key for _, _, key in rows} == {"apex", "www", "platform", "ownership"}
        assert {(t, h) for t, h, _ in rows} == expected_pairs
        assert 1 <= len([r for r in rows if r[2] == "apex"]) <= 4


def test_platform_a_records_never_empty(monkeypatch):
    """A DNS outage must not shrink the record set: the published IP is the floor."""
    from app.api.v1 import website as website_mod

    monkeypatch.setattr(website_mod, "_resolve_host", lambda name: [])
    assert website_mod._platform_a_records()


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


# ── stale snapshots, canonical records and the guided panel payload ────────
_STALE_CLOUD_RUN = {
    "state": "provisioning",
    "ready": False,
    "provider": "",
    "records": [
        {"type": "A", "name": _DOMAIN, "value": "216.239.32.21"},
        {"type": "CNAME", "name": f"www.{_DOMAIN}", "value": "ghs.googlehosted.com"},
    ],
}


def _plain_site(**over) -> SimpleNamespace:
    base = {
        "custom_domain": _DOMAIN,
        "dns_record_type": "CNAME",
        "dns_token": "abc123",
        "domain_status": "pending_dns",
        "domain_mapping_json": "{}",
        "domain_mapping_status": "none",
        "dns_last_check_json": "{}",
    }
    base.update(over)
    return SimpleNamespace(**base)


def test_stale_cloud_run_snapshot_is_ignored():
    from app.api.v1.website import _dns_instructions

    info = _dns_instructions(_plain_site(), None, mapping=_STALE_CLOUD_RUN)
    values = " ".join(r["value"] for r in info["records"])
    assert "216.239." not in values
    assert "ghs.googlehosted.com" not in values
    assert info["target"] == f"{_SITE}.web.app"

    by_key = {(r["type"], r["host"], r["key"]) for r in info["records"]}
    assert ("A", "@", "apex") in by_key
    assert ("CNAME", "www", "www") in by_key
    assert ("TXT", "@", "platform") in by_key
    assert ("TXT", f"_smartweb.{_DOMAIN}", "ownership") in by_key
    assert "199.36.158.100" in values
    platform = [r for r in info["records"] if r["key"] == "platform"][0]
    assert platform["value"] == f"hosting-site={_SITE}"


def test_registrar_detection_maps_nameservers():
    from app.core import dns_providers

    assert dns_providers.detect(["ns1.dns-parking.com", "ns2.dns-parking.com"])["id"] == "hostinger"
    assert dns_providers.detect(["ns1.domaincontrol.com"])["id"] == "godaddy"
    assert dns_providers.detect(["kai.ns.cloudflare.com"])["id"] == "cloudflare"
    assert dns_providers.detect(["dns1.registrar-servers.com"])["id"] == "namecheap"
    assert dns_providers.detect(["ns1.bigrock.in"])["id"] == "bigrock"
    assert dns_providers.detect(["NS1.DNS-PARKING.COM."])["id"] == "hostinger"
    assert dns_providers.detect(["ns1.example.net"])["id"] == "other"


def test_registrar_panel_url_and_steps():
    from app.core import dns_providers

    assert "livicafe.in" in dns_providers._panel_url("hostinger", "livicafe.in")
    assert "livicafe.in" in dns_providers._panel_url("godaddy", "livicafe.in")
    assert dns_providers._panel_url("other", "livicafe.in") == ""
    steps = dns_providers.instructions("cloudflare", "livicafe.in", _SITE)
    assert any("livicafe.in" in s for s in steps)
    assert any("DNS only" in s for s in steps)  # proxy-off warning
    assert any("hosting-site=" in s for s in steps)


def test_verify_accepts_firebase_hosting_txt(monkeypatch):
    from app.api.v1 import website as website_mod

    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        domain = f"verify-{uuid.uuid4().hex[:8]}.in"
        saved = client.put(
            f"/api/v1/website/admin/clients/{sid}/dns",
            json={"custom_domain": domain},
            headers=admin,
        )
        assert saved.status_code == 200, saved.text

    answers = {
        (domain, "A"): ["199.36.158.100"],
        (domain, "TXT"): [f"hosting-site={_SITE}"],
        (f"www.{domain}", "CNAME"): [f"{_SITE}.web.app"],
        (f"www.{domain}", "A"): [],
        (f"_smartweb.{domain}", "TXT"): [],  # no platform token at all
    }
    monkeypatch.setattr(website_mod, "_doh", lambda name, rtype: answers.get((name, rtype), []))
    monkeypatch.setattr(website_mod, "_platform_a_records", lambda: ["199.36.158.100"])
    monkeypatch.setattr(website_mod, "_platform_cname", lambda: f"{_SITE}.web.app")
    # A ready mapping with no live `www` sub-state: apex-only readiness must
    # still read as connected (the www certificate is a separate signal).
    monkeypatch.setattr(
        website_mod,
        "_site_mapping",
        lambda site: {"state": "active", "ready": True, "ssl": "active", "records": []},
    )

    with TestClient(app) as client:
        admin = _admin(client)
        res = client.post(f"/api/v1/website/admin/clients/{sid}/dns/verify", headers=admin)
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["ok"] is True, body
        assert body["platform_ok"] is True
        assert body["connection"]["state"] == "connected"
        assert "mapping" in body and "connection" in body
        keys = {c["key"] for c in body["checks"]}
        assert {"ownership", "platform", "apex", "www"} <= keys
        assert body["dns"]["records"], body


def test_get_dns_preview_does_not_save():
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        preview = f"preview-{uuid.uuid4().hex[:8]}.in"
        res = client.get(
            f"/api/v1/website/admin/clients/{sid}/dns",
            params={"domain": preview},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["custom_domain"] == ""
        assert body["preview_domain"] == preview
        assert body["dns"]["domain"] == preview
        assert body["dns"]["records"]
        assert all(r["key"] != "ownership" for r in body["dns"]["records"])
        assert body["dns"]["connection"]["state"] == "add_records"

        stored = client.get(f"/api/v1/website/admin/clients/{sid}/dns", headers=admin)
        assert stored.status_code == 200
        assert stored.json()["custom_domain"] == ""


# ── one-click connect (Vercel-style) ───────────────────────────────────────
def test_connect_requires_a_domain():
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        res = client.post(
            f"/api/v1/website/admin/clients/{sid}/dns/connect",
            json={"custom_domain": ""},
            headers=admin,
        )
        assert res.status_code == 400, res.text


def test_connect_saves_and_returns_records_when_nothing_is_writable():
    """Without registrar tokens the click still saves + verifies (never errors)."""
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        domain = f"connect-{uuid.uuid4().hex[:8]}.com"
        res = client.post(
            f"/api/v1/website/admin/clients/{sid}/dns/connect",
            json={"custom_domain": f"https://WWW.{domain}/about"},
            headers=admin,
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["custom_domain"] == domain
        assert body["mode"] == "manual"
        assert body["dns"]["records"], body
        assert body["connection"]["label"]
        assert body["verified"]["status"] in ("pending_dns", "misconfigured", "verified_ssl")
        assert "delegation" in body["dns"]
        # Saved, so a follow-up GET reports the domain.
        check = client.get(f"/api/v1/website/admin/clients/{sid}/dns", headers=admin)
        assert check.json()["custom_domain"] == domain


def test_connect_rejects_a_domain_in_use():
    with TestClient(app) as client:
        _, first, _ = _register(client)
        _, second, _ = _register(client)
        admin = _admin(client)
        domain = f"taken-{uuid.uuid4().hex[:8]}.com"
        assert client.put(
            f"/api/v1/website/admin/clients/{first}/dns",
            json={"custom_domain": domain},
            headers=admin,
        ).status_code == 200
        res = client.post(
            f"/api/v1/website/admin/clients/{second}/dns/connect",
            json={"custom_domain": domain},
            headers=admin,
        )
        assert res.status_code == 409, res.text


def test_zone_dns_disabled_is_manual_not_an_error(monkeypatch):
    from app.core import zone_dns

    monkeypatch.setattr(zone_dns, "_setting", lambda name, default="": "")
    assert zone_dns.enabled() is False
    assert "CLOUDFLARE_API_TOKEN" in zone_dns.problem()

    info = zone_dns.delegation("example.com")
    assert info["available"] is False
    assert info["nameservers"] == []

    written = zone_dns.write_records("example.com", [{"type": "A", "host": "@", "value": "199.36.158.100"}])
    assert written["ok"] is False
    assert written["state"] == "manual"


def test_zone_dns_builds_zone_names():
    from app.core import zone_dns

    assert zone_dns._zone_name("@", "livicafe.in") == "@"
    assert zone_dns._zone_name("livicafe.in", "livicafe.in") == "@"
    assert zone_dns._zone_name("www.livicafe.in", "livicafe.in") == "www"
    assert zone_dns._zone_name("_smartweb", "livicafe.in") == "_smartweb"


def test_ns_steps_point_at_the_right_registrar_panel():
    from app.core import dns_providers

    pair = ["ns1.example.net", "ns2.example.net"]
    for provider, needle in (
        ("godaddy", "godaddy.com"),
        ("aws", "console.aws.amazon.com"),
        ("google", "squarespace.com"),
        ("namecheap", "namecheap.com"),
        ("bigrock", "bigrock.in"),
    ):
        url = dns_providers._panel_url(provider, "livicafe.in", "ns_panel")
        assert needle in url, (provider, url)
        steps = dns_providers.ns_steps(provider, "livicafe.in", pair)
        assert any("ns1.example.net" in s for s in steps)

    # AWS Route 53 is detected from its own nameserver suffix.
    assert dns_providers.detect(["ns-123.awsdns-45.com"])["id"] == "aws"
    # Unknown registrar still yields usable steps with the pair.
    fallback = dns_providers.ns_steps("other", "livicafe.in", pair)
    assert any("ns2.example.net" in s for s in fallback)


def test_dns_payload_carries_registrar_nameserver_fields():
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        res = client.get(f"/api/v1/website/admin/clients/{sid}/dns", headers=admin)
        assert res.status_code == 200
        dns = res.json()["dns"]
        assert "ns_panel_url" in dns["registrar"]
        assert "ns_hint" in dns["registrar"]
        assert dns["delegation"]["available"] is False


class _FakeResponse:
    def __init__(self, payload: dict, status_code: int = 200):
        self._payload = payload
        self.status_code = status_code
        self.text = str(payload)

    def json(self) -> dict:
        return self._payload


class _FakeCloudflare:
    """Just enough of httpx.Client for the two calls zone_dns makes."""

    def __init__(self) -> None:
        self.posted: list[tuple[str, dict]] = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def post(self, url: str, json: dict | None = None, **_):
        self.posted.append((url, dict(json or {})))
        if url.endswith("/zones"):
            return _FakeResponse(
                {
                    "success": True,
                    "result": {"id": "zone123", "status": "pending", "name_servers": ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"]},
                }
            )
        # dns_records: replay "already exists" once to prove idempotency is handled.
        if len([p for p in self.posted if p[0].endswith("/dns_records")]) == 1:
            return _FakeResponse({"success": False, "errors": [{"code": 81057, "message": "Record already exists"}]}, 400)
        return _FakeResponse({"success": True, "result": {"id": "rec1"}})

    def get(self, url: str, params: dict | None = None, **_):
        return _FakeResponse(
            {
                "success": True,
                "result": [
                    {
                        "id": "zone123",
                        "status": "active",
                        "name_servers": ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"],
                    }
                ],
            }
        )


def test_zone_dns_writes_platform_records_when_enabled(monkeypatch):
    from app.core import zone_dns

    zone_dns._zone_cache.clear()
    fake = _FakeCloudflare()
    monkeypatch.setattr(zone_dns, "_setting", lambda name, default="": "token" if name != "SAAS_DELEGATION_NAMESERVERS" else "")
    monkeypatch.setattr(zone_dns, "_client", lambda: fake)

    assert zone_dns.enabled() is True
    out = zone_dns.write_records(
        "livicafe.in",
        [
            {"type": "A", "host": "@", "value": "199.36.158.100", "key": "apex"},
            {"type": "CNAME", "host": "www", "value": "eduvault-school-erp.web.app"},
            {"type": "TXT", "host": "@", "value": "hosting-site=eduvault-school-erp"},
            {"type": "TXT", "host": "_smartweb.livicafe.in", "value": "smartweb-verify=abc"},
            {"type": "ALIAS", "host": "@", "value": "ignored"},
        ],
    )
    assert out["ok"] is True, out
    assert out["nameservers"] == ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"]
    assert len(out["applied"]) == 4  # ALIAS pseudo-type never becomes a record

    names = {}
    for url, body in fake.posted:
        if url.endswith("/dns_records"):
            names[(body["type"], body["name"])] = body["content"]
    assert names[("A", "@")] == "199.36.158.100"
    assert names[("CNAME", "www")] == "eduvault-school-erp.web.app"
    assert names[("TXT", "@")] == "hosting-site=eduvault-school-erp"
    assert names[("TXT", "_smartweb")] == "smartweb-verify=abc"
    assert all("ALIAS" not in key for key in names)

    status = zone_dns.zone_status("livicafe.in")
    assert status["active"] is True
    assert status["state"] == "active"


# ── mail-safe delegation ───────────────────────────────────────────────────
def test_mail_profile_detects_google_workspace(monkeypatch):
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(
        website,
        "_doh",
        lambda name, rtype: (
            ["10 aspmx.l.google.com", "20 alt1.aspmx.l.google.com"]
            if rtype == "MX"
            else ["v=spf1 include:_spf.google.com ~all"]
        ),
    )
    info = website._mail_profile("school.edu.in")
    assert info["has_mail"] is True
    assert info["mx"][0] == {"priority": 10, "host": "aspmx.l.google.com"}
    assert "Google Workspace" in info["providers"]
    assert info["spf"].startswith("v=spf1")


def test_mail_profile_empty_zone_is_safe_to_delegate(monkeypatch):
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_doh", lambda name, rtype: [])
    info = website._mail_profile("parked-example.in")
    assert info["has_mail"] is False
    assert info["mx"] == []


def test_dns_instructions_flag_mail_and_block_delegation(monkeypatch):
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(
        website,
        "_doh",
        lambda name, rtype: ["10 mx.zoho.in"] if rtype == "MX" else [],
    )
    site = _site_with_mapping(_FIREBASE_MAPPING)
    info = website._dns_instructions(site, None)
    assert info["mail"]["has_mail"] is True
    assert info["delegation"]["blocked_by_mail"] is True


def test_connect_with_mail_refuses_the_zone_write(monkeypatch):
    """A school on Zoho/Google must not lose MX just because NS was writable."""
    from app.api.v1 import website
    from app.core import zone_dns

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_doh", lambda name, rtype: ["10 mx.zoho.in"] if rtype == "MX" else [])
    called: list[str] = []
    monkeypatch.setattr(zone_dns, "enabled", lambda: True)
    monkeypatch.setattr(zone_dns, "write_records", lambda *a, **k: called.append("write") or {"ok": True})
    monkeypatch.setattr(zone_dns, "delete_zone", lambda *a, **k: {"ok": True})

    mail_domain = f"school-mail-{uuid.uuid4().hex[:8]}.in"
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        res = client.post(
            f"/api/v1/website/admin/clients/{sid}/dns/connect",
            headers=admin,
            json={"custom_domain": mail_domain, "mode": "delegation"},
        )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["state"] == "manual"
    assert body["blocked_by_mail"] is True
    assert "email" in body["message"].lower()
    assert called == []  # no zone was written behind the operator's back


def test_mail_domains_can_still_delegate_when_explicitly_allowed(monkeypatch):
    from app.api.v1 import website
    from app.core import zone_dns

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_doh", lambda name, rtype: ["10 mx.zoho.in"] if rtype == "MX" else [])
    monkeypatch.setattr(zone_dns, "enabled", lambda: True)
    monkeypatch.setattr(zone_dns, "delete_zone", lambda *a, **k: {"ok": True})
    seen: list[str] = []

    def _write(domain, records):
        seen.append(domain)
        return {"ok": True, "state": "pending", "nameservers": ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"], "applied": records}

    monkeypatch.setattr(zone_dns, "write_records", _write)

    optin_domain = f"school-optin-{uuid.uuid4().hex[:8]}.in"
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        res = client.post(
            f"/api/v1/website/admin/clients/{sid}/dns/connect",
            headers=admin,
            json={"custom_domain": optin_domain, "mode": "delegation", "allow_delegation": True},
        )
    assert res.status_code == 200, res.text
    assert res.json()["mode"] == "delegation"
    assert seen == [optin_domain]


# ── Firebase host conflict ─────────────────────────────────────────────────
def test_host_conflict_is_flagged_and_not_a_generic_error(monkeypatch):
    from app.api.v1 import website
    from app.core import firebase_domains

    out = firebase_domains.normalize(dict(_FIREBASE_MAPPING, hostState="HOST_CONFLICT"))
    assert out["conflict"] is True
    assert out["host_state"] == "HOST_CONFLICT"

    # A conflicting domain still reports OWNERSHIP_ACTIVE, so ownership alone
    # must never be trusted to decide the state.
    assert website._mapping_is_conflict(dict(_FIREBASE_MAPPING, hostState="HOST_CONFLICT")) is True
    assert website._mapping_is_conflict({"state": "error", "ownership_state": "OWNERSHIP_ACTIVE"}) is False

    state = website._connection_state(
        SimpleNamespace(custom_domain=_DOMAIN, dns_last_check_json="{}"),
        {"conflict": True, "state": "error", "host_state": "HOST_CONFLICT"},
        {},
        True,
    )
    assert state["state"] == "conflict"
    assert state["tone"] == "rose"


# ── stale zone cleanup ─────────────────────────────────────────────────────
def test_delete_zone_drops_the_zone_and_clears_caches(monkeypatch):
    from app.core import zone_dns

    zone_dns._zone_cache.clear()
    zone_dns._STATUS_CACHE.clear()
    zone_dns._zone_cache["stale.in"] = {"id": "zone123"}
    zone_dns._STATUS_CACHE["stale.in"] = (0.0, {"available": True})
    fake = _FakeCloudflare()
    fake.get = lambda url, params=None, **_: _FakeResponse(
        {"success": True, "result": [{"id": "zone123", "status": "pending", "name_servers": []}]}
    )
    deleted: list[str] = []
    fake.delete = lambda url, **_: deleted.append(url) or _FakeResponse({"success": True})
    monkeypatch.setattr(zone_dns, "_setting", lambda name, default="": "token" if name != "SAAS_DELEGATION_NAMESERVERS" else "")
    monkeypatch.setattr(zone_dns, "_client", lambda: fake)

    out = zone_dns.delete_zone("stale.in")
    assert out["ok"] is True
    assert out["deleted"] == ["zone123"]
    assert "stale.in" not in zone_dns._zone_cache
    assert "stale.in" not in zone_dns._STATUS_CACHE
    assert any(url.endswith("/zones/zone123") for url in deleted)


def test_delete_zone_never_takes_down_a_live_zone(monkeypatch):
    """If the client really moved their NS, a manual connect must not wipe it."""
    from app.core import zone_dns

    zone_dns._zone_cache.clear()
    zone_dns._STATUS_CACHE.clear()

    class _ActiveZone(_FakeCloudflare):
        def get(self, url: str, params: dict | None = None, **_):
            return _FakeResponse(
                {"success": True, "result": [{"id": "livezone", "status": "active", "name_servers": []}]}
            )

    deleted: list[str] = []
    fake = _ActiveZone()
    fake.delete = lambda url, **_: deleted.append(url) or _FakeResponse({"success": True})
    monkeypatch.setattr(zone_dns, "_setting", lambda name, default="": "token" if name != "SAAS_DELEGATION_NAMESERVERS" else "")
    monkeypatch.setattr(zone_dns, "_client", lambda: fake)

    out = zone_dns.delete_zone("live.in")
    assert out["deleted"] == []
    assert out["skipped"] == ["livezone"]
    assert deleted == []

    # Removing the domain outright may still clear it.
    out = zone_dns.delete_zone("live.in", include_active=True)
    assert out["deleted"] == ["livezone"]


# ── manual-first connect ───────────────────────────────────────────────────
def test_manual_connect_never_stages_a_zone(monkeypatch):
    """Default path: records to copy. No Cloudflare zone, no NS request."""
    from app.api.v1 import website
    from app.core import zone_dns

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_doh", lambda name, rtype: [])
    monkeypatch.setattr(zone_dns, "enabled", lambda: True)
    called: list[str] = []
    monkeypatch.setattr(zone_dns, "write_records", lambda *a, **k: called.append("write") or {"ok": True})
    monkeypatch.setattr(zone_dns, "delete_zone", lambda *a, **k: {"ok": True})

    domain = f"manual-{uuid.uuid4().hex[:8]}.in"
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        res = client.post(
            f"/api/v1/website/admin/clients/{sid}/dns/connect",
            headers=admin,
            json={"custom_domain": domain},
        )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["mode"] == "manual"
    assert called == []
    assert body["dns"]["records"], "manual path must still return the copy-paste records"
    assert "nameserver" not in str(body.get("message") or "").lower()


def test_explicit_manual_mode_is_respected(monkeypatch):
    from app.api.v1 import website
    from app.core import zone_dns

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_doh", lambda name, rtype: [])
    monkeypatch.setattr(zone_dns, "enabled", lambda: True)
    called: list[str] = []
    monkeypatch.setattr(zone_dns, "write_records", lambda *a, **k: called.append("write") or {"ok": True})
    monkeypatch.setattr(zone_dns, "delete_zone", lambda *a, **k: {"ok": True})

    domain = f"manual2-{uuid.uuid4().hex[:8]}.in"
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        res = client.post(
            f"/api/v1/website/admin/clients/{sid}/dns/connect",
            headers=admin,
            json={"custom_domain": domain, "mode": "manual"},
        )
    assert res.status_code == 200, res.text
    assert res.json()["mode"] == "manual"
    assert called == []


def test_missing_zone_is_not_nameservers_pending(monkeypatch):
    """A domain with no zone is a manual job, not a delegation in progress."""
    from app.api.v1 import website
    from app.core import zone_dns

    monkeypatch.setattr(zone_dns, "enabled", lambda: True)
    monkeypatch.setattr(
        zone_dns,
        "delegation",
        lambda domain: {"available": False, "state": "missing", "nameservers": [], "steps": []},
    )
    monkeypatch.setattr(website, "_mail_profile", lambda *a, **k: {"has_mail": False, "mx": [], "spf": "", "providers": []})

    site = SimpleNamespace(
        custom_domain="school-pending.in",
        dns_record_type="CNAME",
        dns_token="pendingtoken",
        domain_status="pending_dns",
        domain_mapping_json="{}",
        domain_mapping_status="missing",
        dns_last_check_json="{}",
    )
    info = website._dns_instructions(
        site,
        None,
        mapping={"state": "provisioning", "records": []},
        detect_registrar=False,
    )
    assert info["delegation"]["state"] == "missing"
    assert info["connection"]["state"] != "delegating"


def test_replacing_a_domain_deletes_the_old_zone(monkeypatch):
    from app.api.v1 import website
    from app.core import zone_dns

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_doh", lambda name, rtype: [])
    deleted: list[tuple[str, bool]] = []

    def _delete(domain, include_active=False):
        deleted.append((domain, include_active))
        return {"ok": True}

    monkeypatch.setattr(zone_dns, "enabled", lambda: True)
    monkeypatch.setattr(zone_dns, "delete_zone", _delete)

    old_domain = f"old-{uuid.uuid4().hex[:8]}.in"
    new_domain = f"new-{uuid.uuid4().hex[:8]}.in"
    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        first = client.put(
            f"/api/v1/website/admin/clients/{sid}/dns",
            headers=admin,
            json={"custom_domain": old_domain},
        )
        assert first.status_code == 200, first.text
        deleted.clear()
        second = client.put(
            f"/api/v1/website/admin/clients/{sid}/dns",
            headers=admin,
            json={"custom_domain": new_domain},
        )
    assert second.status_code == 200, second.text
    assert (old_domain, True) in deleted


# ── www certificate ────────────────────────────────────────────────────────
def test_www_pending_is_ssl_issuing_not_connected():
    from app.api.v1 import website

    site = SimpleNamespace(custom_domain="school-www.in", dns_last_check_json="{}")
    mapping = {
        "state": "active",
        "ready": True,
        "ssl": "active",
        "domain": "school-www.in",
        "www": {"state": "provisioning", "ready": False, "ssl": "provisioning"},
    }
    out = website._connection_state(site, mapping, {}, True)
    assert out["state"] == "ssl_issuing"
    assert "www" in out["detail"].lower()


def test_www_ready_keeps_connected():
    from app.api.v1 import website

    site = SimpleNamespace(custom_domain="school-www.in", dns_last_check_json="{}")
    mapping = {
        "state": "active",
        "ready": True,
        "ssl": "active",
        "www": {"state": "active", "ready": True, "ssl": "active"},
    }
    assert website._connection_state(site, mapping, {}, True)["state"] == "connected"


def test_old_snapshot_without_www_stays_connected():
    from app.api.v1 import website

    site = SimpleNamespace(custom_domain="school-www.in", dns_last_check_json="{}")
    mapping = {"state": "active", "ready": True, "ssl": "active"}
    assert website._connection_state(site, mapping, {}, True)["state"] == "connected"


def test_get_mapping_attaches_www(monkeypatch):
    from app.core import domains

    class _FakeModule:
        @staticmethod
        def get_mapping(domain):
            if domain.startswith("www."):
                return {"state": "provisioning", "ready": False, "ssl": "provisioning", "message": ""}
            return {"state": "active", "ready": True, "ssl": "active", "records": []}

    monkeypatch.setattr(domains, "_module", lambda: _FakeModule())
    out = domains.get_mapping("school-www.in", include_www=True)
    assert out["www"]["ready"] is False
    plain = domains.get_mapping("school-www.in")
    assert "www" not in plain


# ── proxied (orange cloud) ─────────────────────────────────────────────────
def test_cloudflare_proxy_ips_are_detected():
    from app.api.v1 import website

    assert website._is_cloudflare_ip("104.16.132.229") is True
    assert website._is_cloudflare_ip("172.67.1.1") is True
    assert website._is_cloudflare_ip("199.36.158.100") is False
    assert website._is_cloudflare_ip("not-an-ip") is False


def test_proxied_apex_is_named_in_the_result(monkeypatch):
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(
        website,
        "_doh",
        lambda name, rtype: {
            "A": ["104.16.132.229"],
            "TXT": ["hosting-site=eduvault-school-erp"],
        }.get(rtype, []),
    )
    monkeypatch.setattr(website, "_platform_a_records", lambda: ["199.36.158.100"])
    monkeypatch.setattr(website, "_registrar_info", lambda *a, **k: {})

    site = SimpleNamespace(
        custom_domain="proxied.in",
        dns_record_type="CNAME",
        dns_token="tok",
        domain_status="pending_dns",
        domain_mapping_json="{}",
        domain_mapping_status="missing",
        is_published=False,
        request_status="pending",
    )

    class _DB:
        def commit(self):
            return None

    out = website._verify_site_dns_records(site, _DB())
    assert out["proxied"] is True
    assert "proxy" in out["message"].lower()


# ── strict verification (same rows the panel shows) ────────────────────────
def _verified_site(domain: str = "strict.in") -> SimpleNamespace:
    return SimpleNamespace(
        custom_domain=domain,
        dns_record_type="CNAME",
        dns_token="tok",
        domain_status="pending_dns",
        domain_mapping_json="{}",
        domain_mapping_status="missing",
        dns_last_check_json="{}",
        is_published=False,
        request_status="pending",
    )


class _NoCommit:
    def commit(self):
        return None


def test_apex_needs_every_published_ip(monkeypatch):
    """Half the issued A set resolves for some visitors only — not "verified"."""
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    ips = ["199.36.158.100", "151.101.65.195"]
    monkeypatch.setattr(website, "_platform_a_records", lambda: list(ips))
    monkeypatch.setattr(website, "_platform_cname", lambda: "site.web.app")
    monkeypatch.setattr(website, "_registrar_info", lambda *a, **k: {})
    answers = {
        ("strict.in", "A"): [ips[0]],
        ("strict.in", "TXT"): ["hosting-site=eduvault-school-erp"],
        ("www.strict.in", "CNAME"): ["site.web.app"],
        ("www.strict.in", "A"): [],
        ("_smartweb.strict.in", "TXT"): [],
    }
    monkeypatch.setattr(website, "_doh", lambda name, rtype: answers.get((name, rtype), []))

    out = website._verify_site_dns_records(_verified_site(), _NoCommit())
    apex = next(c for c in out["checks"] if c["key"] == "apex")
    assert apex["ok"] is False
    assert out["ok"] is False
    assert out["status"] != "verified_ssl"


def test_self_referencing_www_cname_does_not_pass(monkeypatch):
    """`www.<domain>` pointing at itself used to count, publishing a broken site."""
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_platform_a_records", lambda: ["199.36.158.100"])
    monkeypatch.setattr(website, "_platform_cname", lambda: "site.web.app")
    monkeypatch.setattr(website, "_registrar_info", lambda *a, **k: {})
    answers = {
        ("strict2.in", "A"): ["199.36.158.100"],
        ("strict2.in", "TXT"): ["hosting-site=eduvault-school-erp"],
        ("www.strict2.in", "CNAME"): ["www.strict2.in"],
        ("www.strict2.in", "A"): [],
        ("_smartweb.strict2.in", "TXT"): [],
    }
    monkeypatch.setattr(website, "_doh", lambda name, rtype: answers.get((name, rtype), []))

    out = website._verify_site_dns_records(_verified_site("strict2.in"), _NoCommit())
    www = next(c for c in out["checks"] if c["key"] == "www")
    assert www["ok"] is False
    assert out["ok"] is False


def test_correct_rows_verify(monkeypatch):
    from app.api.v1 import website

    website._MAIL_CACHE.clear()
    monkeypatch.setattr(website, "_platform_a_records", lambda: ["199.36.158.100"])
    monkeypatch.setattr(website, "_platform_cname", lambda: "site.web.app")
    monkeypatch.setattr(website, "_registrar_info", lambda *a, **k: {})
    answers = {
        ("strict3.in", "A"): ["199.36.158.100"],
        ("strict3.in", "TXT"): ["hosting-site=eduvault-school-erp"],
        ("www.strict3.in", "CNAME"): ["site.web.app"],
        ("www.strict3.in", "A"): [],
        ("_smartweb.strict3.in", "TXT"): [],
    }
    monkeypatch.setattr(website, "_doh", lambda name, rtype: answers.get((name, rtype), []))

    out = website._verify_site_dns_records(_verified_site("strict3.in"), _NoCommit())
    assert out["ok"] is True, out["checks"]
    assert out["status"] == "verified_ssl"


# ── registrar writes clear the opposite record kind ────────────────────────
class _ConflictZone:
    """Zone that already has a legacy `CNAME @` (and a mail TXT) at the apex."""

    def __init__(self) -> None:
        self.deleted: list[str] = []
        self.put_body: dict = {}

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def get(self, url, params=None, **_):
        host = url.rsplit("/", 1)[-1]
        return _FakeResponse(
            [
                {"name": "@", "type": "CNAME", "records": [{"content": "legacy.example.com"}]},
                {"name": "@", "type": "TXT", "records": [{"content": "v=spf1 include:_spf.google.com ~all"}]},
            ]
        ) if host == "conflict.in" else _FakeResponse([])

    def delete(self, url, **_):
        self.deleted.append(url)
        return _FakeResponse({"ok": True})

    def put(self, url, json=None, **_):
        self.put_body = dict(json or {})
        return _FakeResponse({"ok": True})


def test_hostinger_replaces_a_conflicting_cname_at_apex(monkeypatch):
    from app.core import hostinger_dns

    fake = _ConflictZone()
    monkeypatch.setattr(
        hostinger_dns,
        "_setting",
        lambda name, default="": "tok" if name == "HOSTINGER_API_TOKEN" else default,
    )
    monkeypatch.setattr(hostinger_dns.httpx, "Client", lambda *a, **k: fake)

    out = hostinger_dns.apply_records(
        "conflict.in",
        [
            {"type": "A", "host": "@", "value": "199.36.158.100"},
            {"type": "CNAME", "host": "www", "value": "site.web.app"},
            {"type": "TXT", "host": "_smartweb.conflict.in", "value": "smartweb-verify=x"},
        ],
    )
    assert out["ok"] is True, out
    assert any(url.endswith("/CNAME/@") for url in fake.deleted)
    # Mail keeps working: the apex TXT is never touched.
    assert not any("/TXT/" in url for url in fake.deleted)
    assert any(r["type"] == "CNAME" and r["name"] == "@" for r in out["removed"])
    assert not any("spf" in r["value"] for r in out["removed"])


# ── one host, one tenant (API level) ───────────────────────────────────────
def test_resolve_host_reports_the_real_app_origin(monkeypatch):
    """A client domain cannot guess the app origin — the server has to report it.

    `livicafe.in/login` used to redirect to the apex (`selectionaim.com`), which
    is the marketing site, so the app login was never reached.
    """
    from app.api.v1 import website as website_mod

    monkeypatch.setattr(website_mod, "_hosting_base_url", lambda: "https://smartweb.selectionaim.com")

    with TestClient(app) as client:
        _, sid, _ = _register(client)
        admin = _admin(client)
        domain = f"appurl-{uuid.uuid4().hex[:8]}.in"
        saved = client.put(
            f"/api/v1/website/admin/clients/{sid}/dns",
            json={"custom_domain": domain},
            headers=admin,
        )
        assert saved.status_code == 200, saved.text

        custom = client.get("/api/v1/public/resolve-host", params={"host": domain})
        assert custom.status_code == 200, custom.text
        assert custom.json()["app_base_url"] == "https://smartweb.selectionaim.com"

        sub = client.get("/api/v1/public/resolve-host", params={"host": "gd-school.selectionaim.com"})
        assert sub.status_code == 200, sub.text
        assert sub.json()["app_base_url"] == "https://smartweb.selectionaim.com"
        assert sub.json()["kind"] == "subdomain"


def test_save_rejects_a_domain_owned_by_another_client():
    with TestClient(app) as client:
        _, first, _ = _register(client)
        _, second, _ = _register(client)
        admin = _admin(client)
        domain = f"unique-{uuid.uuid4().hex[:8]}.com"
        assert (
            client.put(
                f"/api/v1/website/admin/clients/{first}/dns",
                json={"custom_domain": domain},
                headers=admin,
            ).status_code
            == 200
        )
        res = client.put(
            f"/api/v1/website/admin/clients/{second}/dns",
            json={"custom_domain": domain},
            headers=admin,
        )
        assert res.status_code == 409, res.text
        assert domain in res.text


# ── client shell meta: tab title + share preview ───────────────────────────
def _publish_site(sid: int, **fields):
    """Publish a tenant's site with the branding a share card needs."""
    from app.api.v1.website import build_website_for_school
    from app.db.database import SessionLocal
    from app.models.models import School, SchoolWebsite

    db = SessionLocal()
    try:
        site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == sid).first()
        if site is None:
            school = db.query(School).filter(School.id == sid).first()
            site = build_website_for_school(db, school)
        site.is_published = True
        for key, value in fields.items():
            setattr(site, key, value)
        db.commit()
        return site.slug
    finally:
        db.close()


def _shell_request(host: str):
    from starlette.requests import Request

    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "query_string": b"",
            "headers": [(b"host", b"eduvault-api-abc.run.app"), (b"x-forwarded-host", host.encode())],
        }
    )


def test_shell_meta_is_the_clients_own_brand_and_share_card():
    """A shared client link must preview the client, not SmartWeb."""
    from app.api.v1.website import public_shell_meta
    from app.db.database import SessionLocal

    with TestClient(app) as client:
        _, sid, _ = _register(client)
        domain = f"share-{uuid.uuid4().hex[:8]}.in"
        slug = _publish_site(
            sid,
            custom_domain=domain,
            brand_name="Kumar & Sons",
            tagline="Tax and compliance",
            hero_subtitle="GST, ITR and audit support for growing businesses.",
            logo_url="/uploads/brand/kumar.png",
            theme_images_json=json.dumps({"hero_campus": "/uploads/brand/hero.jpg"}),
            photos_json="[]",
            gallery_json="[]",
        )

        db = SessionLocal()
        try:
            meta = public_shell_meta(_shell_request(f"www.{domain}"), db)
        finally:
            db.close()

    assert meta is not None
    assert meta["title"] == "Kumar & Sons | Tax and compliance"
    assert meta["site_name"] == "Kumar & Sons"
    assert meta["description"].startswith("GST, ITR")
    # Hero beats logo, and crawlers reject relative URLs.
    assert meta["image"] == f"https://{domain}/uploads/brand/hero.jpg"
    # `www.` and the apex are one site, so the canonical never carries www.
    assert meta["canonical"] == f"https://{domain}/tax/{slug}"
    assert meta["icon"] == f"https://{domain}/uploads/brand/kumar.png"


def test_shell_image_uses_any_uploaded_slot_not_only_the_hero():
    """A client whose only artwork is a leader photo still gets their own card."""
    from types import SimpleNamespace

    from app.api.v1.website import _shell_image

    site = SimpleNamespace(
        theme_images_json=json.dumps({"leader_photo": "/uploads/site/leader.webp"}),
        photos_json="[]",
        gallery_json="[]",
        logo_url="",
    )
    assert _shell_image(site) == "/uploads/site/leader.webp"
    # The hero still wins when both exist.
    site.theme_images_json = json.dumps(
        {"hero_campus": "/uploads/site/hero.webp", "leader_photo": "/uploads/site/leader.webp"}
    )
    assert _shell_image(site) == "/uploads/site/hero.webp"


def test_shell_meta_falls_back_to_uploads_photo_then_platform_card():
    from app.api.v1.website import public_shell_meta
    from app.db.database import SessionLocal

    with TestClient(app) as client:
        _, sid, _ = _register(client)
        domain = f"share2-{uuid.uuid4().hex[:8]}.in"
        _publish_site(
            sid,
            custom_domain=domain,
            brand_name="Bare Site",
            theme_images_json="{}",
            photos_json=json.dumps([{"url": "/uploads/site/photo.jpg"}]),
            gallery_json="[]",
            logo_url="",
        )
        db = SessionLocal()
        try:
            meta = public_shell_meta(_shell_request(domain), db)
        finally:
            db.close()
    assert meta["image"] == f"https://{domain}/uploads/site/photo.jpg"


def test_shell_meta_ignores_apex_and_unpublished_sites():
    from app.api.v1.website import public_shell_meta
    from app.db.database import SessionLocal

    with TestClient(app) as client:
        _, sid, _ = _register(client)
        domain = f"share3-{uuid.uuid4().hex[:8]}.in"
        _publish_site(sid, custom_domain=domain, brand_name="Draft Only")
        db = SessionLocal()
        try:
            assert public_shell_meta(_shell_request("selectionaim.com"), db) is None
            from app.models.models import SchoolWebsite

            site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == sid).first()
            site.is_published = False
            db.commit()
            assert public_shell_meta(_shell_request(domain), db) is None
        finally:
            db.close()


def test_shell_meta_resolves_a_tenant_subdomain():
    from app.api.v1.website import public_shell_meta
    from app.db.database import SessionLocal

    with TestClient(app) as client:
        _, sid, _ = _register(client)
        slug = _publish_site(sid, brand_name="Subdomain Site", theme_images_json="{}", photos_json="[]")
        db = SessionLocal()
        try:
            meta = public_shell_meta(_shell_request(f"{slug}.selectionaim.com"), db)
        finally:
            db.close()
    assert meta is not None and meta["site_name"] == "Subdomain Site"
    assert meta["canonical"].endswith(f"/tax/{slug}")


def test_shell_renderer_swaps_the_block_and_escapes_the_brand(monkeypatch):
    """Brand text is data: `&` / `<` must never reach the head unescaped."""
    from app.main import _apply_client_shell_meta

    shell = (
        "<head>\n<!-- shell:meta:start -->\n<title>SmartWeb</title>\n"
        "<!-- shell:meta:end -->\n</head>"
    )
    monkeypatch.setattr(
        "app.api.v1.website.public_shell_meta",
        lambda request, db: {
            "title": "A & B <Tax>",
            "description": 'Say "hi" & bye',
            "site_name": "A & B",
            "image": "https://a-b.in/img.png",
            "canonical": "https://a-b.in/tax/ab",
            "icon": "https://a-b.in/fav.png",
            "theme_color": "#123456",
        },
    )
    out = _apply_client_shell_meta(_shell_request("a-b.in"), shell)
    assert "SmartWeb" not in out
    assert "A &amp; B &lt;Tax&gt;" in out
    assert "&quot;hi&quot; &amp; bye" in out
    assert '<link rel="canonical" href="https://a-b.in/tax/ab" />' in out
    assert 'content="#123456"' in out


def test_shell_renderer_keeps_platform_tags_when_no_client_matches(monkeypatch):
    from app.main import _apply_client_shell_meta

    monkeypatch.setattr("app.api.v1.website.public_shell_meta", lambda request, db: None)
    shell = "<head>\n<!-- shell:meta:start -->\n<title>SmartWeb</title>\n<!-- shell:meta:end -->\n</head>"
    assert _apply_client_shell_meta(_shell_request("selectionaim.com"), shell) == shell


def test_shell_template_exposes_the_meta_markers():
    """The renderer keys off these markers; losing them silently reverts every
    client link to the SmartWeb share card."""
    template = (Path(__file__).resolve().parents[2] / "frontend" / "index.html").read_text(encoding="utf-8")
    assert template.count("<!-- shell:meta:start -->") == 1
    assert template.count("<!-- shell:meta:end -->") == 1




