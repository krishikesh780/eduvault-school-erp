"""Automatic Cloud Run domain mappings for client custom domains.

Cloud Run's legacy `domainmappings` API does the three jobs Vercel's custom-domain
flow does for us:

  1. registers the hostname on our Cloud Run service,
  2. hands the hostname to Google for a managed SSL certificate (auto-renewed),
  3. returns the exact `resourceRecords` the client must publish at the registrar.

Called from the Super Admin DNS save / verify endpoints, so a new client domain
needs zero `gcloud` steps: save the domain, we create the mapping, Google issues
the cert, and `Re-check DNS` reports SSL progress next to the DNS records.

Everything degrades gracefully: when the deployment has no Google credentials
(local dev, or mappings disabled) `state` is `"disabled"` / `"manual"` and the
caller keeps working with DNS-only verification.
"""
from __future__ import annotations

import logging
import os
import time
from typing import Optional

logger = logging.getLogger("eduvault.domains")

_API_ROOT = "https://run.googleapis.com"
_API_VERSION = "domainmappings"

# A missing mapping is reported as disabled/manual rather than an exception, so a
# local SQLite demo never breaks when someone types a domain.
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
        _setting("GCP_PROJECT_ID")
        or (os.getenv("GOOGLE_CLOUD_PROJECT") or "").strip()
        or (os.getenv("GCP_PROJECT") or "").strip()
    )


def service_name() -> str:
    return (
        _setting("GCP_RUN_SERVICE")
        or (os.getenv("K_SERVICE") or "").strip()
        or (os.getenv("CLOUD_RUN_SERVICE") or "").strip()
    )


def region() -> str:
    return _setting("GCP_RUN_REGION", "asia-south1") or "asia-south1"


def record_defaults_enabled() -> bool:
    """True when DNS instructions should use Google's domain-mapping records.

    Separate from `enabled()`: instructions must be correct even where the API
    credentials are absent (local dev, first production boot before the service
    account has `run.domainmappings.*`).
    """
    return _setting("DOMAIN_MAPPING_ENABLED", "true").lower() not in ("0", "false", "no", "off")


def enabled() -> bool:
    """True only when we can actually create mappings (API + credentials)."""
    if not record_defaults_enabled():
        return False
    return bool(project_id() and service_name())


def problem() -> str:
    """Human-readable reason automation is off (empty when it is on)."""
    if enabled():
        return ""
    if _setting("DOMAIN_MAPPING_ENABLED", "true").lower() in ("0", "false", "no", "off"):
        return "Automatic domain mapping is disabled (DOMAIN_MAPPING_ENABLED=0)."
    if not project_id():
        return "GCP_PROJECT_ID is not set — add it to the Cloud Run env."
    return "GCP_RUN_SERVICE is not set — add it to the Cloud Run env."


def _auth_session():
    """AuthorizedSession backed by the Cloud Run runtime service account."""
    global _session, _credentials_error
    if _session is not None:
        return _session
    try:
        import google.auth  # imported lazily — dev installs may skip google libs
        from google.auth.transport.requests import AuthorizedSession

        creds, _ = google.auth.default(
            scopes=["https://www.googleapis.com/auth/cloud-platform"]
        )
        _session = AuthorizedSession(creds)
        _credentials_error = ""
        return _session
    except Exception as exc:  # noqa: BLE001
        _credentials_error = f"{type(exc).__name__}: {exc}"
        logger.warning("Cloud Run domain mapping credentials unavailable: %s", _credentials_error)
        return None


def _base() -> str:
    project = project_id()
    return f"{_API_ROOT}/apis/domains.cloudrun.com/v1/namespaces/{project}/domainmappings"


def _clean(domain: str) -> str:
    host = (domain or "").strip().lower().rstrip(".")
    host = host.replace("https://", "").replace("http://", "").split("/")[0]
    if host.startswith("www."):
        host = host[4:]
    return host


def normalize_status(mapping: Optional[dict]) -> dict:
    """Flatten a DomainMapping resource into what the Super Admin UI shows."""
    if not mapping:
        return {
            "state": "missing",
            "ready": False,
            "ssl": "pending",
            "message": "No Google domain mapping yet.",
            "records": [],
        }
    status = mapping.get("status") or {}
    conditions = status.get("conditions") or []
    ready = any(
        str(c.get("type")) == "Ready" and str(c.get("status")) == "True" for c in conditions
    )
    failed = next(
        (
            c
            for c in conditions
            if str(c.get("type")) == "Ready" and str(c.get("status")) == "False"
        ),
        None,
    )
    records = [
        {
            "type": str(r.get("type") or "").upper(),
            "name": str(r.get("name") or ""),
            "value": str(r.get("rrdata") or ""),
            "verify": str(r.get("verify") or ""),
        }
        for r in (status.get("resourceRecords") or [])
    ]
    cert = ((mapping.get("metadata") or {}).get("annotations") or {}).get(
        "run.googleapis.com/certificateName", ""
    )
    if ready:
        state, ssl, message = "active", "active", "Mapping active — managed SSL is live."
    elif failed:
        state = "error"
        ssl = "error"
        message = str(failed.get("message") or "Google rejected this mapping.")
    else:
        state = "provisioning"
        ssl = "provisioning"
        message = "Google is registering the domain and issuing the certificate."
    return {
        "state": state,
        "ready": ready,
        "ssl": ssl,
        "message": message,
        "certificate": cert,
        "records": records,
        "domain": (mapping.get("metadata") or {}).get("name", ""),
        "route": (mapping.get("spec") or {}).get("routeName", ""),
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
        logger.warning("domain mapping get failed for %s: %s", host, exc)
        return {"state": "error", "ready": False, "ssl": "unknown", "message": str(exc), "records": []}
    if res.status_code == 404:
        return {
            "state": "missing",
            "ready": False,
            "ssl": "pending",
            "message": "Not registered with Google yet.",
            "records": [],
        }
    if res.status_code >= 400:
        return {
            "state": "error",
            "ready": False,
            "ssl": "unknown",
            "message": f"Google API {res.status_code}: {res.text[:200]}",
            "records": [],
        }
    return normalize_status(res.json())


def ensure_mapping(domain: str, aliases: tuple[str, ...] = ("www.",), wait_seconds: int = 0) -> dict:
    """Create the mapping if missing, then return its live status.

    Apex and `www` are both registered so the canonical and the `www` hostname
    each get their own managed certificate (Google issues one per mapping).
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

    project = project_id()
    service = service_name()
    hosts = [host] + [f"{prefix}{host}" for prefix in aliases if prefix]

    for name in hosts:
        try:
            res = http.post(
                _base(),
                params={"dryRun": "false"},
                json={
                    "apiVersion": "domains.cloudrun.com/v1",
                    "kind": "DomainMapping",
                    "metadata": {"name": name, "namespace": project},
                    "spec": {"routeName": service},
                },
                timeout=20,
            )
            if res.status_code in (200, 201):
                logger.info("domain mapping created: %s -> %s", name, service)
            elif res.status_code == 409:
                pass  # already mapped to this service
            else:
                logger.info(
                    "domain mapping create skipped for %s (%s): %s",
                    name,
                    res.status_code,
                    res.text[:200],
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("domain mapping create failed for %s: %s", name, exc)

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
    primary["project"] = project
    primary["service"] = service
    primary["region"] = region()
    return primary


def delete_mapping(domain: str) -> dict:
    """Remove every Google mapping for a domain when a client drops it."""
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
                logger.info("domain mapping delete %s -> %s", name, res.status_code)
        except Exception as exc:  # noqa: BLE001
            logger.warning("domain mapping delete failed for %s: %s", name, exc)
    return {"deleted": deleted}


def summary() -> dict:
    """Configuration snapshot for the Super Admin 'Hosting' panel."""
    return {
        "enabled": enabled(),
        "problem": problem(),
        "project": project_id(),
        "service": service_name(),
        "region": region(),
        "cname": _setting("DOMAIN_MAPPING_CNAME", "ghs.googlehosted.com"),
        "apex_ips": [
            ip.strip()
            for ip in _setting(
                "DOMAIN_MAPPING_A_RECORDS", "216.239.32.21,216.239.36.21,216.239.38.21"
            ).split(",")
            if ip.strip()
        ],
    }
