"""One-click DNS writes at the registrar (Hostinger DNS API).

The Vercel flow is "add domain → we show records → you paste them". This module
removes the pasting step for clients whose domain is hosted at Hostinger: the
platform already knows the exact records the hosting provider wants, so it can
write them straight into the zone.

Scope is deliberately narrow — only records we generated are written, and the
registrar is detected from the live NS delegation first, so a domain parked
somewhere else is never touched.
"""

from __future__ import annotations

import logging
from typing import Iterable

import httpx

logger = logging.getLogger("eduvault.dns")

_API = "https://developers.hostinger.com/api/dns/v1/zones"
_NS_SUFFIXES = ("dns-parking.com",)  # Hostinger's nameservers

# Pseudo types we never write (they are display hints, not DNS).
_SKIP_TYPES = {"ALIAS", "ANAME", "URL", "CAA"}

# A DNS name holds a CNAME or an address record, never both. A stale pointer of
# the wrong kind makes a correct write look successful while the domain still
# resolves elsewhere, so it is removed first. Only the hosting names are touched
# (never MX/TXT), so a client's email keeps working.
_HOSTING_TYPES = {"A", "AAAA", "CNAME", "ALIAS"}
_HOSTING_NAMES = {"@", "www"}
_HOSTING_CONFLICT = {
    "CNAME": ("A", "AAAA", "ALIAS"),
    "A": ("CNAME", "ALIAS"),
    "AAAA": ("CNAME", "ALIAS"),
    "ALIAS": ("CNAME", "A", "AAAA"),
}


def _setting(name: str, default: str = "") -> str:
    try:
        from app.core.config import get_settings

        return str(getattr(get_settings(), name, default) or default).strip()
    except Exception:  # noqa: BLE001
        return default


def _clean(domain: str) -> str:
    host = (domain or "").strip().lower().rstrip(".")
    host = host.replace("https://", "").replace("http://", "").split("/")[0].split(":")[0]
    return host[4:] if host.startswith("www.") else host


def enabled() -> bool:
    return bool(_setting("HOSTINGER_API_TOKEN"))


def problem() -> str:
    if enabled():
        return ""
    return "HOSTINGER_API_TOKEN is not set — add the records manually (or press Copy all)."


def _doh(name: str, rtype: str) -> list[str]:
    """DNS-over-HTTPS lookup (Cloudflare then Google), quote-stripped."""
    types = {"NS": {2}, "TXT": {16}, "A": {1}, "CNAME": {5}}
    for url, headers in (
        ("https://cloudflare-dns.com/dns-query", {"accept": "application/dns-json"}),
        ("https://dns.google/resolve", {}),
    ):
        try:
            with httpx.Client(timeout=6.0) as client:
                res = client.get(url, params={"name": name, "type": rtype}, headers=headers)
                if res.status_code != 200:
                    continue
                data = res.json()
                out = [
                    str(a.get("data", "")).strip().strip('"').rstrip(".")
                    for a in (data.get("Answer") or [])
                    if a.get("type") in types.get(rtype, set())
                ]
                if out or data.get("Status") in (0, 3):
                    return [v for v in out if v]
        except Exception:  # noqa: BLE001 - DNS is best-effort
            continue
    return []


def registrar(domain: str) -> str:
    """'hostinger' when the domain's nameservers are Hostinger's, else ''."""
    host = _clean(domain)
    if not host:
        return ""
    servers = [ns.lower() for ns in _doh(host, "NS")]
    if any(ns.endswith(suffix) for ns in servers for suffix in _NS_SUFFIXES):
        return "hostinger"
    return ""


def _zone_name(host: str, domain: str) -> str:
    """Panel-style name: '@', 'www', '_smartweb'."""
    name = (host or "").strip().lower().rstrip(".")
    if not name:
        return "@"
    if name in ("@", domain):
        return "@"
    if name.endswith(f".{domain}"):
        return name[: -len(domain) - 1]
    return name


def build_zone(domain: str, records: Iterable[dict]) -> list[dict]:
    """Group records by (name, type) into one Hostinger zone entry each."""
    grouped: dict[tuple[str, str], list[str]] = {}
    for rec in records:
        rtype = str(rec.get("type") or "").strip().upper()
        value = str(rec.get("value") or "").strip()
        if not rtype or not value or rtype in _SKIP_TYPES:
            continue
        if value.lower().startswith("use alias"):  # display hint, not a value
            continue
        name = _zone_name(str(rec.get("host") or rec.get("name") or ""), domain)
        grouped.setdefault((name, rtype), []).append(value)

    zone = []
    for (name, rtype), values in grouped.items():
        zone.append(
            {
                "name": name,
                "type": rtype,
                "ttl": 3600,
                "records": [{"content": v} for v in values],
            }
        )
    return zone


def _existing_zone(client: httpx.Client, host: str, token: str) -> dict[tuple[str, str], set[str]]:
    """(name, TYPE) -> set of contents already in the Hostinger zone."""
    try:
        res = client.get(
            f"{_API}/{host}",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        )
        if res.status_code != 200:
            return {}
        out: dict[tuple[str, str], set[str]] = {}
        for entry in res.json() or []:
            key = (str(entry.get("name") or "").lower(), str(entry.get("type") or "").upper())
            values = {
                str(r.get("content") or "").strip().rstrip(".").strip('"')
                for r in (entry.get("records") or [])
            }
            out.setdefault(key, set()).update(v for v in values if v)
        return out
    except Exception:  # noqa: BLE001 - read is best-effort
        return {}


def _write_zone(domain: str, records: Iterable[dict], overwrite: bool = False) -> dict:
    """Write the records into the Hostinger zone. Never raises."""
    host = _clean(domain)
    if not host:
        return {"ok": False, "state": "error", "message": "No domain to configure.", "applied": []}
    zone = build_zone(host, records)
    if not zone:
        return {"ok": False, "state": "error", "message": "No records to write.", "applied": []}
    return _put_zone(host, zone, overwrite=overwrite)


def _put_zone(host: str, zone: list[dict], overwrite: bool = False) -> dict:
    """PUT an already-built zone list at Hostinger. Never raises."""
    if not enabled():
        return {
            "ok": False,
            "state": "manual",
            "message": problem(),
            "applied": [],
            "records": zone,
        }

    token = _setting("HOSTINGER_API_TOKEN")
    try:
        with httpx.Client(timeout=30.0) as client:
            res = client.put(
                f"{_API}/{host}",
                headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                json={"overwrite": bool(overwrite), "zone": zone},
            )
    except Exception as exc:  # noqa: BLE001 - network failure must not 500 the panel
        logger.warning("hostinger dns apply failed for %s: %s", host, exc)
        return {"ok": False, "state": "error", "message": str(exc)[:200], "applied": [], "records": zone}

    if res.status_code >= 400:
        detail = res.text[:300]
        logger.info("hostinger dns apply %s -> %s: %s", host, res.status_code, detail)
        message = (
            "Hostinger rejected the token or the zone."
            if res.status_code in (401, 403)
            else f"Hostinger API {res.status_code}: {detail}"
        )
        return {"ok": False, "state": "error", "message": message, "applied": [], "records": zone}

    applied = [
        {"type": entry["type"], "host": entry["name"], "value": r["content"]}
        for entry in zone
        for r in entry["records"]
    ]
    return {
        "ok": True,
        "state": "applied",
        "message": f"{len(applied)} record(s) written to the Hostinger zone.",
        "applied": applied,
        "records": zone,
        "registrar": "hostinger",
    }


def apply_records(domain: str, records: Iterable[dict], overwrite: bool = False) -> dict:
    """Idempotent write: only names that are missing or stale are touched.

    Hostinger rejects a zone write whose records already exist (422 / [DNS:4008]),
    so a second click on Connect would otherwise look like a failure even though
    the domain is already correct.
    """
    host = _clean(domain)
    records = list(records)
    if not host or not enabled():
        return _write_zone(domain, records, overwrite=overwrite)

    token = _setting("HOSTINGER_API_TOKEN")
    zone = build_zone(host, records)
    removed: list[dict] = []
    try:
        with httpx.Client(timeout=30.0) as client:
            existing = _existing_zone(client, host, token)
            pending: list[dict] = []
            for entry in zone:
                key = (str(entry["name"]).lower(), str(entry["type"]).upper())
                want = {str(r["content"]).strip().rstrip(".") for r in entry["records"]}
                have = existing.get(key, set())
                # Clear the opposite kind at the same name first (A vs CNAME):
                # leaving it in place is the classic "written but still broken".
                if key[0] in _HOSTING_NAMES:
                    for other in _HOSTING_CONFLICT.get(key[1], ()):
                        if other not in _HOSTING_TYPES:
                            continue
                        stale = existing.get((key[0], other), set())
                        if not stale:
                            continue
                        client.delete(
                            f"{_API}/{host}/{other}/{key[0]}",
                            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                        )
                        removed.extend(
                            {"type": other, "name": key[0], "value": v} for v in sorted(stale)
                        )
                        existing.pop((key[0], other), None)
                if not have:
                    pending.append(entry)
                elif not want <= have:
                    client.delete(
                        f"{_API}/{host}/{key[1]}/{key[0]}",
                        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                    )
                    pending.append(entry)
            if not pending:
                return {
                    "ok": True,
                    "state": "applied",
                    "message": "Records already match — nothing to change.",
                    "applied": [],
                    "removed": removed,
                    "records": zone,
                    "registrar": "hostinger",
                }
    except Exception as exc:  # noqa: BLE001 - fall back to a plain write
        logger.warning("hostinger dns diff failed for %s: %s", host, exc)
        result = _write_zone(domain, records, overwrite=overwrite)
        result.setdefault("removed", removed)
        return result

    result = _put_zone(host, pending, overwrite=False)
    result.setdefault("removed", removed)
    if not result.get("ok"):
        # A concurrent/late write can still 4008: re-read and accept the zone if
        # what we asked for is already there.
        try:
            with httpx.Client(timeout=20.0) as client:
                now = _existing_zone(client, host, token)
            if all(
                {str(r["content"]).strip().rstrip(".")} <= now.get((str(e["name"]).lower(), str(e["type"]).upper()), set())
                for e in pending
                for r in e["records"]
            ):
                return {
                    "ok": True,
                    "state": "applied",
                    "message": "Records already match — nothing to change.",
                    "applied": [],
                    "removed": removed,
                    "records": zone,
                    "registrar": "hostinger",
                }
        except Exception:  # noqa: BLE001
            pass
    return result
