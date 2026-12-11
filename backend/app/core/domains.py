"""Hosting-provider selector for client custom domains.

Two providers implement the same surface (`enabled`, `problem`, `summary`,
`get_mapping`, `ensure_mapping`, `delete_mapping`, `record_defaults_enabled`):

  * `firebase`      — Firebase Hosting custom domains. This deployment's real front
                      door (`*.web.app`), so it is the default.
  * `cloud_run`     — Cloud Run domain mappings (`ghs.googlehosted.com`), kept as a
                      fallback for a load balancer-less Cloud Run-only setup.

Callers import this module, never a provider directly, so switching is one env var.
"""

from __future__ import annotations


def _provider() -> str:
    try:
        from app.core.config import get_settings

        raw = str(getattr(get_settings(), "HOSTING_PROVIDER", "") or "").strip().lower()
    except Exception:  # noqa: BLE001
        raw = ""
    return "cloudrun" if raw in ("cloudrun", "cloud_run", "cloud-run") else "firebase"


def _module():
    if _provider() == "cloudrun":
        from app.core import cloud_run_domains as mod
    else:
        from app.core import firebase_domains as mod
    return mod


def provider() -> str:
    return "cloud_run" if _provider() == "cloudrun" else "firebase"


def enabled() -> bool:
    try:
        return bool(_module().enabled())
    except Exception:  # noqa: BLE001 - a broken provider must not break the panel
        return False


def problem() -> str:
    try:
        return str(_module().problem() or "")
    except Exception:  # noqa: BLE001
        return "Domain automation module unavailable."


def record_defaults_enabled() -> bool:
    try:
        return bool(_module().record_defaults_enabled())
    except Exception:  # noqa: BLE001
        return False


def summary() -> dict:
    try:
        data = dict(_module().summary())
    except Exception:  # noqa: BLE001
        return {"provider": provider(), "enabled": False, "problem": "module unavailable", "apex_ips": [], "cname": ""}
    data.setdefault("provider", provider())
    return data


def get_mapping(domain: str, include_www: bool = False) -> dict:
    """Live mapping snapshot. `include_www` adds the `www` certificate state.

    `www` is registered as its own custom domain at the hosting provider, so it
    gets its own certificate: an apex that is live can still have a pending
    `https://www.` URL. Never raises — a provider without www support simply
    returns the apex snapshot unchanged.
    """
    module = _module()
    data = module.get_mapping(domain)
    if not include_www or not isinstance(data, dict) or not data.get("state"):
        return data
    host = str(domain or "").strip().lower().rstrip(".")
    if not host or host.startswith("www."):
        return data
    try:
        www = module.get_mapping(f"www.{host}") or {}
    except Exception:  # noqa: BLE001 - the www probe must never break the panel
        return data
    if isinstance(www, dict) and www.get("state"):
        data["www"] = {
            "state": www.get("state"),
            "ready": bool(www.get("ready")),
            "ssl": www.get("ssl"),
            "message": www.get("message") or "",
            "records": www.get("records") or [],
        }
    return data


def ensure_mapping(domain: str, aliases: tuple[str, ...] = ("www.",), wait_seconds: int = 0) -> dict:
    module = _module()
    try:
        return module.ensure_mapping(domain, aliases=aliases, wait_seconds=wait_seconds)
    except TypeError:  # a provider without the wait argument
        return module.ensure_mapping(domain, aliases=aliases)


def delete_mapping(domain: str) -> dict:
    return _module().delete_mapping(domain)
