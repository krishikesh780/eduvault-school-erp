"""Nameserver delegation: the only true one-click path for any registrar.

No registrar lets a third party write records into a zone it does not host —
except by handing over the zone. That is exactly what Vercel does, and what this
module does: the platform keeps every client zone on Cloudflare, the client
changes **only the NS pair** at GoDaddy / Google / AWS / Hostinger / BigRock /
Namecheap, and from then on every A / CNAME / TXT record (and renewals) is ours
to manage. One paste, then nothing.

Config-gated on purpose: without a token the module reports `manual` and the
panel falls back to the copy-paste records.
"""

from __future__ import annotations

import logging
from typing import Iterable, Optional

import httpx

logger = logging.getLogger("eduvault.dns")

_API = "https://api.cloudflare.com/client/v4"
# Pseudo types are display hints, never real DNS records.
_SKIP_TYPES = {"ALIAS", "ANAME", "URL", "CAA"}
_zone_cache: dict[str, dict] = {}


def _setting(name: str, default: str = "") -> str:
    try:
        from app.core.config import get_settings

        return str(getattr(get_settings(), name, default) or default).strip()
    except Exception:  # noqa: BLE001
        return default


def enabled() -> bool:
    return bool(_setting("CLOUDFLARE_API_TOKEN") and _setting("CLOUDFLARE_ACCOUNT_ID"))


def problem() -> str:
    if enabled():
        return ""
    if not _setting("CLOUDFLARE_API_TOKEN"):
        return "CLOUDFLARE_API_TOKEN is not set — nameserver delegation is off."
    return "CLOUDFLARE_ACCOUNT_ID is not set — nameserver delegation is off."


def nameservers() -> list[str]:
    """The NS pair a client publishes at their registrar.

    Cloudflare issues these per zone, so they are read from the zone and only
    overridden by config when the account has a fixed pair.
    """
    raw = _setting("SAAS_DELEGATION_NAMESERVERS")
    return [ns.strip().lower().rstrip(".") for ns in raw.split(",") if ns.strip()]


def _clean(domain: str) -> str:
    host = (domain or "").strip().lower().rstrip(".")
    host = host.replace("https://", "").replace("http://", "").split("/")[0].split(":")[0]
    return host[4:] if host.startswith("www.") else host


def _client() -> Optional[httpx.Client]:
    token = _setting("CLOUDFLARE_API_TOKEN")
    if not token:
        return None
    return httpx.Client(
        timeout=20.0,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )


def _ok(res: httpx.Response) -> tuple[bool, dict]:
    try:
        data = res.json()
    except Exception:  # noqa: BLE001 - non-JSON error page
        return False, {"errors": [{"message": res.text[:200]}]}
    return bool(data.get("success")) and res.status_code < 400, data


def ensure_zone(domain: str) -> dict:
    """Create (or reuse) the Cloudflare zone for a client domain. Never raises."""
    host = _clean(domain)
    if not host:
        return {"ok": False, "state": "error", "message": "No domain to delegate.", "zone_id": ""}
    if not enabled():
        return {"ok": False, "state": "manual", "message": problem(), "zone_id": "", "nameservers": []}

    cached = _zone_cache.get(host)
    if cached:
        return cached

    http = _client()
    if http is None:  # pragma: no cover - guarded by enabled()
        return {"ok": False, "state": "manual", "message": problem(), "zone_id": ""}

    try:
        with http:
            res = http.post(
                f"{_API}/zones",
                json={
                    "name": host,
                    "account": {"id": _setting("CLOUDFLARE_ACCOUNT_ID")},
                    "type": "full",
                },
            )
            ok, data = _ok(res)
            if not ok and res.status_code == 409:
                # Already ours: look it up instead of treating it as a failure.
                found = http.get(f"{_API}/zones", params={"name": host})
                ok, data = _ok(found)
                zones = (data.get("result") or []) if ok else []
                result = zones[0] if zones else None
            else:
                result = data.get("result") if ok else None

            if not result:
                message = (
                    "; ".join(str(e.get("message") or "") for e in (data.get("errors") or []))[:200]
                    or f"Cloudflare API {res.status_code}"
                )
                logger.info("cloudflare zone create failed for %s: %s", host, message)
                return {"ok": False, "state": "error", "message": message, "zone_id": ""}

            info = {
                "ok": True,
                "state": "created",
                "message": "Zone ready — publish the nameservers below at the registrar.",
                "zone_id": str(result.get("id") or ""),
                "nameservers": [str(ns).lower().rstrip(".") for ns in (result.get("name_servers") or [])]
                or nameservers(),
                "status": str(result.get("status") or ""),
            }
            _zone_cache[host] = info
            # A zone may have been created *after* `delegation()` cached "missing"
            # for this host in the same request; drop that so the panel sees the
            # nameservers immediately instead of on the next page load.
            _STATUS_CACHE.pop(host, None)
            return info
    except Exception as exc:  # noqa: BLE001 - network failure must not 500 the panel
        logger.warning("cloudflare zone create failed for %s: %s", host, exc)
        return {"ok": False, "state": "error", "message": str(exc)[:200], "zone_id": ""}


def _zone_name(host: str, domain: str) -> str:
    """Panel-style name: '@', 'www', '_smartweb'."""
    name = (host or "").strip().lower().rstrip(".")
    if not name or name in ("@", domain):
        return "@"
    if name.endswith(f".{domain}"):
        return name[: -len(domain) - 1]
    return name


def write_records(domain: str, records: Iterable[dict]) -> dict:
    """Create the platform records inside the delegated zone (idempotent)."""
    host = _clean(domain)
    zone = ensure_zone(host)
    if not zone.get("ok"):
        return {**zone, "applied": []}

    entries = []
    seen: set[tuple[str, str, str]] = set()
    for rec in records:
        rtype = str(rec.get("type") or "").strip().upper()
        value = str(rec.get("value") or "").strip()
        if not rtype or not value or rtype in _SKIP_TYPES:
            continue
        name = _zone_name(str(rec.get("host") or rec.get("name") or ""), host)
        sig = (rtype, name, value)
        if sig in seen:
            continue
        seen.add(sig)
        entries.append({"type": rtype, "name": name, "content": value, "ttl": 1, "proxied": False})

    if not entries:
        return {"ok": False, "state": "error", "message": "No records to write.", "applied": []}

    http = _client()
    if http is None:  # pragma: no cover - guarded by ensure_zone()
        return {"ok": False, "state": "manual", "message": problem(), "applied": []}

    applied: list[dict] = []
    errors: list[str] = []
    try:
        with http:
            for entry in entries:
                res = http.post(f"{_API}/zones/{zone['zone_id']}/dns_records", json=entry)
                ok, data = _ok(res)
                if ok:
                    applied.append({"type": entry["type"], "host": entry["name"], "value": entry["content"]})
                    continue
                codes = {str(e.get("code") or "") for e in (data.get("errors") or [])}
                # 81057 / 81058 = record already exists / conflicting CNAME.
                if res.status_code == 400 and codes & {"81057", "81058"}:
                    applied.append({"type": entry["type"], "host": entry["name"], "value": entry["content"]})
                    continue
                detail = "; ".join(str(e.get("message") or "") for e in (data.get("errors") or []))
                errors.append(f"{entry['type']} {entry['name']}: {detail[:120]}")
    except Exception as exc:  # noqa: BLE001
        logger.warning("cloudflare dns write failed for %s: %s", host, exc)
        errors.append(str(exc)[:160])

    if errors and not applied:
        return {
            "ok": False,
            "state": "error",
            "message": errors[0],
            "zone_id": zone.get("zone_id", ""),
            "nameservers": zone.get("nameservers") or nameservers(),
            "applied": [],
        }
    return {
        "ok": True,
        "state": "applied",
        "message": (
            f"{len(applied)} record(s) staged — change the nameservers to activate them."
            if applied
            else "Records already present."
        ),
        "zone_id": zone.get("zone_id", ""),
        "nameservers": zone.get("nameservers") or nameservers(),
        "applied": applied,
        "errors": errors,
    }


def zone_status(domain: str) -> dict:
    """`active` once the registrar's NS delegation has propagated to Cloudflare."""
    host = _clean(domain)
    if not host or not enabled():
        return {"state": "manual" if host else "none", "active": False, "message": problem(), "nameservers": []}
    http = _client()
    if http is None:  # pragma: no cover
        return {"state": "manual", "active": False, "message": problem(), "nameservers": []}
    try:
        with http:
            res = http.get(f"{_API}/zones", params={"name": host})
        ok, data = _ok(res)
        zones = (data.get("result") or []) if ok else []
        if not zones:
            return {
                "state": "missing",
                "active": False,
                "message": "Domain is not delegated to the platform zone yet.",
                "nameservers": nameservers(),
            }
        zone = zones[0]
        status = str(zone.get("status") or "")
        return {
            "state": "active" if status == "active" else "pending",
            "active": status == "active",
            "message": (
                "Nameservers are live — records are served by the platform."
                if status == "active"
                else "Waiting for the registrar's nameserver change to propagate."
            ),
            "zone_id": str(zone.get("id") or ""),
            "nameservers": [str(ns).lower().rstrip(".") for ns in (zone.get("name_servers") or [])] or nameservers(),
        }
    except Exception as exc:  # noqa: BLE001
        logger.warning("cloudflare zone status failed for %s: %s", host, exc)
        return {"state": "error", "active": False, "message": str(exc)[:160], "nameservers": nameservers()}


def summary() -> dict:
    """Config snapshot for the panel (never raises)."""
    return {
        "enabled": enabled(),
        "problem": problem(),
        "nameservers": nameservers(),
    }


_STATUS_TTL = 60.0
_STATUS_CACHE: dict[str, tuple[float, dict]] = {}


def delegation(domain: str) -> dict:
    """What the panel needs: is the NS route available, which pair, what state.

    Cached for a minute because the Domain tab is reopened often and the answer
    only changes when the client edits nameservers at the registrar.
    """
    import time as _time

    host = _clean(domain)
    if not host:
        return {"available": False, "nameservers": [], "steps": [], "panel_url": "", "state": "none"}
    if not enabled():
        return {
            "available": False,
            "nameservers": [],
            "steps": [],
            "panel_url": "",
            "state": "disabled",
            "problem": problem(),
        }

    cached = _STATUS_CACHE.get(host)
    if cached and (_time.time() - cached[0]) < _STATUS_TTL:
        return cached[1]

    status = zone_status(host)
    names = status.get("nameservers") or nameservers()
    info = {
        "available": bool(names),
        "nameservers": names,
        "state": status.get("state") or "missing",
        "message": status.get("message") or "",
        "active": bool(status.get("active")),
        "zone_id": status.get("zone_id") or "",
    }
    # Only cache answers that carry a pair: caching "missing" would keep the Easy
    # tab hidden after the very request that created the zone.
    if info["available"]:
        _STATUS_CACHE[host] = (_time.time(), info)
    return info


def delete_zone(domain: str, include_active: bool = False) -> dict:
    """Drop a delegation zone we created for a client domain. Never raises.

    A zone left behind makes the panel keep saying "Nameservers pending" for a
    domain that was never delegated (a transient NS lookup can route a connect
    into the delegation branch). Removing the domain must clean it up too.

    An `active` zone means the client really did move their nameservers, so it
    is only removed when the caller is deleting the domain outright.
    """
    host = _clean(domain)
    if not host:
        return {"ok": False, "message": "No domain to remove."}
    _zone_cache.pop(host, None)
    _STATUS_CACHE.pop(host, None)
    if not enabled():
        return {"ok": False, "message": problem(), "skipped": True}

    http = _client()
    if http is None:  # pragma: no cover - guarded by enabled()
        return {"ok": False, "message": problem(), "skipped": True}
    try:
        with http:
            res = http.get(f"{_API}/zones", params={"name": host})
            ok, data = _ok(res)
            zones = (data.get("result") or []) if ok else []
            if not zones:
                return {"ok": True, "deleted": [], "message": "No zone to remove."}
            deleted: list[str] = []
            skipped: list[str] = []
            for zone in zones:
                zone_id = str(zone.get("id") or "")
                if not zone_id:
                    continue
                # A live zone is serving traffic — only an explicit domain
                # removal is allowed to take it down.
                if str(zone.get("status") or "").lower() == "active" and not include_active:
                    skipped.append(zone_id)
                    continue
                drop = http.delete(f"{_API}/zones/{zone_id}")
                if drop.status_code in (200, 202, 204):
                    deleted.append(zone_id)
                else:
                    logger.info("cloudflare zone delete %s -> %s", zone_id, drop.status_code)
        return {"ok": True, "deleted": deleted, "skipped": skipped, "message": "Zone removed."}
    except Exception as exc:  # noqa: BLE001 - cleanup must never 500 the panel
        logger.warning("cloudflare zone delete failed for %s: %s", host, exc)
        return {"ok": False, "message": str(exc)[:160]}
