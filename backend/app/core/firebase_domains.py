"""Firebase Hosting custom domains — the front door this deployment actually uses.

`smartweb.selectionaim.com` is a Firebase Hosting site (`eduvault-school-erp`) that
rewrites `**` to the Cloud Run service. Attaching a client domain there is the same
job Vercel's "add domain" does:

  1. register the hostname on the site,
  2. let Google verify ownership and issue a managed certificate,
  3. hand back the exact DNS records the client must publish (`requiredDnsUpdates`).

That is why `firebase_domains` is the default provider instead of Cloud Run domain
mappings: no Search Console ownership step, one `web.app` target, managed SSL, and
the records come straight from Google rather than being hardcoded here.

Everything degrades gracefully: without `FIREBASE_CREDENTIALS` (local dev) the
module reports `state: "manual"` / `"disabled"` and the caller keeps working with
static fallback records.
"""

from __future__ import annotations

import json
import logging
import os
import time
from typing import Optional

logger = logging.getLogger("eduvault.domains")

_API_ROOT = "https://firebasehosting.googleapis.com/v1beta1"
_SCOPES = ["https://www.googleapis.com/auth/cloud-platform"]

_session = None
_credentials_error = ""


def _setting(name: str, default: str = "") -> str:
    try:
        from app.core.config import get_settings

        return str(getattr(get_settings(), name, default) or default).strip()
    except Exception:  # noqa: BLE001
        return default


def project_id() -> str:
    return (
        _setting("FIREBASE_PROJECT_ID")
        or (os.getenv("GOOGLE_CLOUD_PROJECT") or "").strip()
        or (os.getenv("GCP_PROJECT") or "").strip()
    )


def site_id() -> str:
    """Firebase Hosting site that serves client websites."""
    return _setting("FIREBASE_HOSTING_SITE") or project_id()


def cname_target() -> str:
    site = site_id()
    return f"{site}.web.app" if site else ""


def record_defaults_enabled() -> bool:
    """Whether instructions should use the Firebase records."""
    return _setting("HOSTING_PROVIDER", "firebase").lower() != "cloudrun"


def enabled() -> bool:
    """True only when the API can actually be called (credentials + project)."""
    if not record_defaults_enabled():
        return False
    return bool(project_id() and site_id() and (_setting("FIREBASE_CREDENTIALS") or ""))


def problem() -> str:
    """Human-readable reason automation is off (empty when it is on)."""
    if enabled():
        return ""
    if not record_defaults_enabled():
        return "Hosting provider is set to Cloud Run (HOSTING_PROVIDER=cloudrun)."
    if not project_id():
        return "FIREBASE_PROJECT_ID is not set."
    if not (_setting("FIREBASE_CREDENTIALS") or ""):
        return "FIREBASE_CREDENTIALS is not set — custom domains stay manual."
    return "FIREBASE_HOSTING_SITE is not set."


def _auth_session():
    """AuthorizedSession backed by the service account in FIREBASE_CREDENTIALS."""
    global _session, _credentials_error
    if _session is not None:
        return _session
    raw = _setting("FIREBASE_CREDENTIALS")
    if not raw:
        _credentials_error = "FIREBASE_CREDENTIALS is not set"
        return None
    try:
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account

        try:
            info = json.loads(raw)
        except json.JSONDecodeError:
            with open(raw, "r", encoding="utf-8") as fh:
                info = json.load(fh)
        creds = service_account.Credentials.from_service_account_info(info, scopes=_SCOPES)
        _session = AuthorizedSession(creds)
        _credentials_error = ""
        return _session
    except Exception as exc:  # noqa: BLE001 - missing libs or bad JSON
        _credentials_error = f"{type(exc).__name__}: {exc}"
        logger.warning("Firebase domain credentials unavailable: %s", _credentials_error)
        return None


def _base() -> str:
    return f"{_API_ROOT}/projects/{project_id()}/sites/{site_id()}/customDomains"


def _clean(domain: str) -> str:
    host = (domain or "").strip().lower().rstrip(".")
    host = host.replace("https://", "").replace("http://", "").split("/")[0]
    if host.startswith("www."):
        host = host[4:]
    return host


def _records(mapping: dict) -> list[dict]:
    """Flatten `requiredDnsUpdates` into the rows the panel shows.

    The API returns `{discovered: [...], desired: [...], checkTime}`, where each
    entry is `{domainName, records: [{type, rdata, requiredAction}]}`. `desired`
    is what must exist, so that is what we hand out.

    `discovered` is the registrar's *current* state (the client's own TXT/SPF,
    a missing `www`, etc.), so it is never used for the rows — otherwise every
    domain renders a different record set depending on what is already there.
    """
    updates = mapping.get("requiredDnsUpdates") or {}
    if isinstance(updates, dict):
        groups = updates.get("desired") or []
    else:  # older/alternate shape: a plain list of updates
        groups = updates

    out: list[dict] = []
    seen: set[tuple[str, str, str]] = set()
    for update in groups:
        if not isinstance(update, dict):
            continue
        for rec in update.get("records") or []:
            if not isinstance(rec, dict):
                continue
            if str(rec.get("requiredAction") or "").upper() == "REMOVE":
                continue
            rtype = str(rec.get("type") or "").upper()
            name = str(rec.get("domainName") or update.get("domainName") or "").rstrip(".")
            value = str(rec.get("rdata") or "").strip().rstrip(".")
            if not (rtype and name and value):
                continue
            key = (rtype, name, value)
            if key in seen:
                continue
            seen.add(key)
            out.append({"type": rtype, "name": name, "value": value, "verify": ""})
    return out


def normalize(mapping: Optional[dict]) -> dict:
    """Flatten a CustomDomain resource into what the Super Admin UI shows."""
    if not mapping:
        return {
            "state": "missing",
            "ready": False,
            "ssl": "pending",
            "message": "Not added to the hosting site yet.",
            "records": [],
            "provider": "firebase",
        }

    host_state = str(mapping.get("hostState") or "").upper()
    ownership = str(mapping.get("ownershipState") or "").upper()
    cert = mapping.get("cert") or {}
    cert_state = str(cert.get("state") or "").upper()
    domain = str(mapping.get("customDomain") or "").lower()

    ready = host_state == "HOST_ACTIVE" and cert_state in ("CERT_ACTIVE", "CERT_EXPIRING_SOON")
    ssl = "active" if cert_state == "CERT_ACTIVE" else "pending"
    if cert_state in ("CERT_EXPIRED", "CERT_INVALID"):
        ssl = "error"

    if host_state == "HOST_CONFLICT":
        state, message = "error", "This domain is already connected to another Firebase project or site."
    elif host_state == "HOST_MIGRATING":
        state, message = "provisioning", "Google is moving the domain over — no action needed."
    elif ready:
        state, message = "active", "Live — managed SSL is active."
    elif ownership == "OWNERSHIP_MISSING" and host_state != "HOST_ACTIVE":
        state, message = "provisioning", "Add the DNS records below, then ownership verifies itself."
    elif host_state == "HOST_ACTIVE":
        state = "provisioning"
        message = "DNS points at us — Google is issuing the certificate."
    else:
        state, message = "provisioning", "Waiting for the DNS records to propagate."

    return {
        "state": state,
        "ready": ready,
        "ssl": ssl,
        "message": message,
        "certificate": f"{cert.get('type', '')}/{cert.get('state', '')}".strip("/"),
        "records": _records(mapping),
        "domain": domain,
        # A hostname can only be attached to one Firebase project/site. Google
        # reports that as HOST_CONFLICT while ownership often still reads ACTIVE,
        # so the flag (not the ownership state) is what tells the panel apart.
        "conflict": host_state == "HOST_CONFLICT",
        "host_state": host_state,
        "ownership_state": ownership,
        "provider": "firebase",
        "live_url": f"https://{domain}" if ready and domain else "",
    }


def get_mapping(domain: str) -> dict:
    host = _clean(domain)
    if not host:
        return {"state": "missing", "ready": False, "ssl": "pending", "message": "No domain set.", "records": []}
    if not enabled():
        return {
            "state": "manual",
            "ready": False,
            "ssl": "unknown",
            "message": problem() or "Automatic mapping unavailable.",
            "records": [],
        }
    http = _auth_session()
    if http is None:
        return {
            "state": "manual",
            "ready": False,
            "ssl": "unknown",
            "message": "Google credentials unavailable in this runtime.",
            "records": [],
            "detail": _credentials_error,
        }
    try:
        res = http.get(f"{_base()}/{host}", timeout=15)
    except Exception as exc:  # noqa: BLE001
        logger.warning("firebase domain get failed for %s: %s", host, exc)
        return {"state": "error", "ready": False, "ssl": "unknown", "message": str(exc), "records": []}
    if res.status_code == 404:
        return {
            "state": "missing",
            "ready": False,
            "ssl": "pending",
            "message": "Not added to the hosting site yet.",
            "records": [],
        }
    if res.status_code >= 400:
        return {
            "state": "error",
            "ready": False,
            "ssl": "unknown",
            "message": f"Firebase API {res.status_code}: {res.text[:200]}",
            "records": [],
        }
    return normalize(res.json())


def ensure_mapping(domain: str, aliases: tuple[str, ...] = ("www.",), wait_seconds: int = 0) -> dict:
    """Create the custom domain if missing, then return its live status.

    Apex and `www` are registered separately so each gets its own certificate.
    """
    host = _clean(domain)
    if not host:
        return {"state": "missing", "ready": False, "ssl": "pending", "message": "No domain set.", "records": []}
    if not enabled():
        return {
            "state": "manual",
            "ready": False,
            "ssl": "unknown",
            "message": problem() or "Automatic mapping unavailable.",
            "records": [],
        }
    http = _auth_session()
    if http is None:
        return {
            "state": "manual",
            "ready": False,
            "ssl": "unknown",
            "message": "Google credentials unavailable in this runtime.",
            "detail": _credentials_error,
            "records": [],
        }

    hosts = [host] + [f"{prefix}{host}" for prefix in aliases if prefix]
    for name in hosts:
        try:
            res = http.post(
                _base(),
                params={"customDomainId": name},
                json={},  # the ID in the query string is the whole payload
                timeout=20,
            )
            if res.status_code in (200, 201):
                logger.info("firebase custom domain created: %s -> %s", name, site_id())
            elif res.status_code == 409:
                pass  # already registered on this site
            else:
                logger.info(
                    "firebase custom domain create skipped for %s (%s): %s",
                    name,
                    res.status_code,
                    res.text[:200],
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("firebase custom domain create failed for %s: %s", name, exc)

    deadline = time.time() + max(0, wait_seconds)
    primary = get_mapping(host)
    while not primary.get("ready") and time.time() < deadline:
        time.sleep(3)
        primary = get_mapping(host)

    www = get_mapping(f"www.{host}")
    primary["www"] = {
        "state": www.get("state"),
        "ready": www.get("ready"),
        "ssl": www.get("ssl"),
        "message": www.get("message"),
    }
    primary["project"] = project_id()
    primary["site"] = site_id()
    primary["target"] = cname_target()
    return primary


def delete_mapping(domain: str) -> dict:
    """Remove every Firebase custom domain entry when a client drops it."""
    host = _clean(domain)
    if not host or not enabled():
        return {"deleted": [], "skipped": problem() or "no domain"}
    http = _auth_session()
    if http is None:
        return {"deleted": [], "skipped": "credentials unavailable"}
    deleted: list[str] = []
    for name in (host, f"www.{host}"):
        try:
            res = http.delete(f"{_base()}/{name}", timeout=20)
            if res.status_code in (200, 202, 204):
                deleted.append(name)
            elif res.status_code == 404:
                continue
            else:
                logger.info("firebase custom domain delete %s -> %s", name, res.status_code)
        except Exception as exc:  # noqa: BLE001
            logger.warning("firebase custom domain delete failed for %s: %s", name, exc)
    return {"deleted": deleted}


def summary() -> dict:
    """Configuration snapshot for the Super Admin Domain panel."""
    return {
        "provider": "firebase",
        "enabled": enabled(),
        "problem": problem(),
        "project": project_id(),
        "site": site_id(),
        "cname": cname_target(),
        "verify_txt": f"hosting-site={site_id()}" if site_id() else "",
        "docs_url": "https://firebase.google.com/docs/hosting/custom-domain",
        "apex_ips": [
            ip.strip()
            for ip in _setting(
                "FIREBASE_HOSTING_A_RECORDS", "151.101.1.195,151.101.65.195"
            ).split(",")
            if ip.strip()
        ],
    }
