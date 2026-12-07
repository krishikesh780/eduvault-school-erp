"""Super Admin automation gateway settings (Email / WhatsApp / Text SMS).

Credentials entered here are stored in `automation_provider_configs` and take
precedence over the `.env` SMTP block, so the platform can be reconfigured from
the dashboard without a redeploy. Secrets are write-only: the read endpoints
only ever return a `set` flag plus a masked hint.
"""

from __future__ import annotations

import json
import logging
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.core.auth import require_admin_perm
from app.core.config import get_settings
from app.core.mailer import SmtpSettings, is_configured, reset_settings_cache, send_email
from app.db.database import get_db
from app.models.models import AutomationProviderConfig
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

router = APIRouter()

CHANNELS: Dict[str, Dict[str, Any]] = {
    "email": {
        "label": "Email",
        "icon": "mail",
        "available": True,
        "blurb": "Transactional mail, lead drips and reminders for every client.",
        "providers": [
            {"id": "smtp", "label": "Brevo / any SMTP", "port": 587},
        ],
        "fields": [
            {"key": "host", "label": "SMTP host", "placeholder": "smtp-relay.brevo.com", "required": True},
            {
                "key": "port",
                "label": "Port (587 = STARTTLS, 465 = SSL)",
                "placeholder": "587",
                "type": "number",
                "required": True,
            },
            {"key": "from_email", "label": "From address", "placeholder": "no-reply@eduvault.in", "required": True},
            {"key": "from_name", "label": "From name", "placeholder": "EduVault"},
            {"key": "reply_to", "label": "Reply-To", "placeholder": "support@eduvault.in"},
        ],
        "secrets": [
            {"key": "user", "label": "SMTP login", "placeholder": "you@smtp-brevo.com", "required": True},
            {"key": "password", "label": "SMTP password / key", "required": True},
        ],
    },
    "whatsapp": {
        "label": "WhatsApp",
        "icon": "chat",
        "available": False,
        "blurb": "Coming soon — Meta Cloud API / WABA numbers for lead follow-ups.",
        "providers": [
            {"id": "meta_cloud", "label": "Meta WhatsApp Cloud API"},
            {"id": "twilio", "label": "Twilio WhatsApp"},
            {"id": "custom", "label": "Custom gateway"},
        ],
        "fields": [
            {"key": "phone_number_id", "label": "Phone number ID", "placeholder": "1093xxxxxxxxxx"},
            {"key": "business_account_id", "label": "WABA ID", "placeholder": "1022xxxxxxxxxx"},
            {"key": "api_version", "label": "API version", "placeholder": "v21.0"},
            {"key": "template_name", "label": "Default template", "placeholder": "lead_followup"},
        ],
        "secrets": [
            {"key": "access_token", "label": "Permanent access token"},
            {"key": "webhook_verify_token", "label": "Webhook verify token"},
        ],
    },
    "sms": {
        "label": "Text SMS",
        "icon": "message",
        "available": False,
        "blurb": "Coming soon — DLT-compliant SMS for India, plus international gateways.",
        "providers": [
            {"id": "msg91", "label": "MSG91 (DLT)"},
            {"id": "twilio", "label": "Twilio SMS"},
            {"id": "custom", "label": "Custom gateway"},
        ],
        "fields": [
            {"key": "sender_id", "label": "Sender header", "placeholder": "EDUVLT"},
            {"key": "dlt_entity_id", "label": "DLT entity ID", "placeholder": "1701xxxxxxxxxx"},
            {"key": "dlt_template_id", "label": "DLT template ID", "placeholder": "1707xxxxxxxxxx"},
            {"key": "endpoint", "label": "Gateway URL", "placeholder": "https://api.msg91.com/api/v5/flow/"},
        ],
        "secrets": [
            {"key": "api_key", "label": "API key"},
            {"key": "auth_key", "label": "Auth key (if separate)"},
        ],
    },
}

_PUBLIC_CHANNEL_KEYS = ("channel", "label", "icon", "available", "blurb", "providers", "fields", "secrets")


class ChannelIn(BaseModel):
    is_enabled: Optional[bool] = None
    provider: Optional[str] = None
    config: Optional[Dict[str, Any]] = None
    secret: Optional[Dict[str, Any]] = None
    clear_secrets: bool = False


class ToggleIn(BaseModel):
    is_enabled: bool


class TestIn(BaseModel):
    to: str = ""
    host: str = ""
    port: Optional[int] = None
    user: str = ""
    password: str = ""
    from_email: str = ""
    from_name: str = ""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _load(raw) -> dict:
    try:
        value = json.loads(raw or "{}")
        return value if isinstance(value, dict) else {}
    except (TypeError, ValueError):
        return {}


def _row(db: Session, channel: str) -> Optional[AutomationProviderConfig]:
    return (
        db.query(AutomationProviderConfig)
        .filter(AutomationProviderConfig.channel == channel)
        .first()
    )


def _mask(value: str) -> str:
    value = (value or "").strip()
    if not value:
        return ""
    if "@" in value:
        head, _, domain = value.partition("@")
        return f"{head[:2]}***@{domain}"
    return f"{'•' * max(4, min(len(value), 10))}…{value[-2:]}" if len(value) > 6 else "••••••••"


def _meta(channel: str) -> dict:
    meta = dict(CHANNELS[channel])
    meta["channel"] = channel
    return meta


def _channel_out(channel: str, row: Optional[AutomationProviderConfig]) -> dict:
    meta = _meta(channel)
    conf = _load(row.config_json) if row else {}
    secret = _load(row.secret_json) if row else {}
    has_secret = any((secret.get(item["key"]) or "").strip() for item in meta["secrets"])
    configured = bool(has_secret)
    if channel == "email":
        configured = configured and bool((conf.get("host") or "").strip())
    out = {key: meta[key] for key in _PUBLIC_CHANNEL_KEYS}
    if channel == "email":
        out["provider"] = (row.provider if row else "") or "smtp"
    else:
        out["provider"] = (row.provider if row else "") or meta["providers"][0]["id"]
    out.update(
        {
            "is_enabled": bool(row.is_enabled) if row else False,
            "config": {item["key"]: conf.get(item["key"], "") for item in meta["fields"]},
            "secrets": [
                {
                    "key": item["key"],
                    "label": item["label"],
                    "placeholder": item.get("placeholder", ""),
                    "required": bool(item.get("required")),
                    "set": bool((secret.get(item["key"]) or "").strip()),
                    "hint": _mask(secret.get(item["key"]) or ""),
                }
                for item in meta["secrets"]
            ],
            "has_secret": has_secret,
            "configured": configured,
            "status": "live" if row and row.is_enabled and has_secret else ("saved" if has_secret else "setup"),
            "last_tested_at": row.last_tested_at.isoformat() if row and row.last_tested_at else "",
            "last_test_status": (row.last_test_status if row else "") or "",
            "last_test_note": (row.last_test_note if row else "") or "",
            "updated_by": (row.updated_by if row else "") or "",
            "updated_at": row.updated_at.isoformat() if row and row.updated_at else "",
        }
    )
    return out


def _actor_label(actor: dict) -> str:
    school = actor.get("school")
    member = actor.get("member")
    if school is not None:
        return (getattr(school, "school_name", "") or getattr(school, "email", "") or "Super Admin")[:160]
    if member is not None:
        return (getattr(member, "name", "") or getattr(member, "email", "") or "Platform Team")[:160]
    return "Super Admin"


@router.get("/admin/automation/channels")
def list_channels(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    """Every channel plus its saved shape, so the dashboard can render itself."""
    env = get_settings()
    env_ready = is_configured()
    rows = {row.channel: row for row in db.query(AutomationProviderConfig).all()}
    channels = [_channel_out(name, rows.get(name)) for name in ("email", "whatsapp", "sms")]
    email_channel = channels[0]
    if not email_channel["configured"] and env_ready:
        # .env still works, but the dashboard should say so rather than look empty.
        email_channel["env_fallback"] = True
        email_channel["config"]["host"] = email_channel["config"].get("host") or getattr(env, "SMTP_HOST", "")
        email_channel["config"]["port"] = email_channel["config"].get("port") or getattr(env, "SMTP_PORT", "")
        email_channel["config"]["from_email"] = email_channel["config"].get("from_email") or getattr(env, "SMTP_FROM", "")
        email_channel["status"] = "env"
    return {
        "channels": channels,
        "email_ready": env_ready or bool(email_channel.get("configured")),
        "env_fallback": env_ready and not email_channel.get("has_secret"),
        "coming_soon": [name for name, meta in CHANNELS.items() if not meta["available"]],
    }


@router.put("/admin/automation/channels/{channel}")
def save_channel(
    channel: str,
    body: ChannelIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_automation")),
):
    meta = CHANNELS.get(channel)
    if not meta:
        raise HTTPException(status_code=404, detail="Unknown automation channel.")

    row = _row(db, channel) or AutomationProviderConfig(channel=channel)
    conf = _load(row.config_json)
    secret = _load(row.secret_json)

    allowed = {item["key"] for item in meta["fields"]}
    for key, value in (body.config or {}).items():
        if key not in allowed:
            continue
        text = "" if value is None else str(value).strip()
        conf[key] = int(text) if key == "port" and text.isdigit() else text[:300]

    if body.clear_secrets:
        secret = {}
    for key, value in (body.secret or {}).items():
        text = ("" if value is None else str(value)).strip()
        # Blank means "leave the saved credential alone" so the form can be
        # re-saved without retyping the password every time.
        if text:
            secret[key] = text[:400]

    if body.provider:
        provider_ids = {item["id"] for item in meta["providers"]}
        row.provider = body.provider if body.provider in provider_ids else meta["providers"][0]["id"]
    elif not row.provider:
        row.provider = meta["providers"][0]["id"]

    if body.is_enabled is not None:
        row.is_enabled = bool(body.is_enabled)

    row.config_json = json.dumps(conf, ensure_ascii=False)
    row.secret_json = json.dumps(secret, ensure_ascii=False)
    row.updated_by = _actor_label(actor)
    row.updated_at = _now()
    if row.id is None:
        db.add(row)
    db.commit()
    db.refresh(row)
    reset_settings_cache()

    try:
        from app.core.audit import write_audit

        write_audit(
            db,
            f"automation.{channel}.saved",
            target=row.provider or channel,
            ip=(request.client.host if request.client else "")[:60],
            meta={"enabled": bool(row.is_enabled), "fields": sorted(allowed)},
        )
    except Exception:  # noqa: BLE001 - audit must never block a save
        pass

    return _channel_out(channel, row)


@router.get("/admin/automation/schedules")
def admin_list_schedules(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    """Every tenant's scheduled reminder with its real next run state.

    Scheduled automation is executed by the background runner (`app.core.jobs`),
    so this view answers "is my automation actually firing?" for the operator.
    """
    from app.models.models import FeeReminderSchedule, School

    rows = (
        db.query(FeeReminderSchedule, School)
        .join(School, School.id == FeeReminderSchedule.school_id)
        .order_by(FeeReminderSchedule.id.desc())
        .all()
    )
    items = [
        {
            "id": s.id,
            "school_id": s.school_id,
            "school_name": school.school_name,
            "name": s.name or "",
            "audience_class": s.audience_class or "ALL",
            "send_time": s.send_time or "09:00",
            "repeat_mode": s.repeat_mode or "once",
            "run_date": s.run_date or "",
            "is_active": bool(s.is_active),
            "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
            "last_status": s.last_status or "",
        }
        for s, school in rows
    ]
    return {
        "items": items,
        "stats": {
            "total": len(items),
            "active": sum(1 for i in items if i["is_active"]),
            "never_run": sum(1 for i in items if i["is_active"] and not i["last_run_at"]),
        },
    }


@router.post("/admin/automation/run-due")
def admin_run_due(
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    """Run every due schedule and drip step immediately (manual tick)."""
    from app.core.jobs import run_once

    return run_once()


@router.post("/admin/automation/channels/{channel}/toggle")
def toggle_channel(
    channel: str,
    body: ToggleIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_automation")),
):
    if channel not in CHANNELS:
        raise HTTPException(status_code=404, detail="Unknown automation channel.")
    row = _row(db, channel)
    if not row:
        raise HTTPException(status_code=400, detail="Save the credentials for this channel first.")
    if body.is_enabled and not _channel_out(channel, row).get("configured"):
        raise HTTPException(
            status_code=400,
            detail="Save the credentials for this channel first.",
        )
    if body.is_enabled and channel == "email":
        conf = _load(row.config_json)
        secret = _load(row.secret_json)
        if not (conf.get("host") and secret.get("user") and secret.get("password")):
            raise HTTPException(
                status_code=400,
                detail="Add the SMTP host, login and password before enabling email.",
            )
    row.is_enabled = bool(body.is_enabled)
    row.updated_by = _actor_label(actor)
    row.updated_at = _now()
    db.commit()
    db.refresh(row)
    reset_settings_cache()
    return _channel_out(channel, row)


@router.post("/admin/automation/channels/{channel}/test")
def test_channel(
    channel: str,
    body: TestIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    if channel not in CHANNELS:
        raise HTTPException(status_code=404, detail="Unknown automation channel.")
    if not CHANNELS[channel]["available"]:
        raise HTTPException(
            status_code=400,
            detail=f"{CHANNELS[channel]['label']} automation is coming soon — credentials are saved but not yet wired.",
        )
    if channel != "email":
        raise HTTPException(status_code=400, detail="Test harness not wired for this channel yet.")

    row = _row(db, channel)
    conf = _load(row.config_json) if row else {}
    secret = _load(row.secret_json) if row else {}

    def pick(value, key):
        return (value or "").strip() or (conf.get(key) or "")

    host = pick(body.host, "host")
    user = (body.user or "").strip() or (secret.get("user") or "")
    password = (body.password or "").strip() or (secret.get("password") or "")
    port = body.port or int(conf.get("port") or getattr(get_settings(), "SMTP_PORT", 587) or 587)
    from_email = pick(body.from_email, "from_email") or user
    from_name = pick(body.from_name, "from_name") or "EduVault"

    to = (body.to or "").strip() or getattr(get_settings(), "TEST_EMAIL", "") or user
    if not to or "@" not in to:
        raise HTTPException(status_code=400, detail="Enter the email address that should receive the test message.")
    if not (host and user and password):
        raise HTTPException(status_code=400, detail="SMTP host, login and password are required to test.")

    cfg = SmtpSettings(
        SMTP_HOST=host,
        SMTP_PORT=int(port),
        SMTP_USER=user,
        SMTP_PASS=password,
        SMTP_FROM=from_email,
        SECRET_KEY=getattr(get_settings(), "SECRET_KEY", "") or "",
    )

    started = time.perf_counter()
    ok, detail = send_email(
        to,
        "EduVault automation test",
        (
            "This is a test message from the EduVault Super Admin automation panel.\n\n"
            f"SMTP host: {host}:{port}\nFrom: {from_name} <{from_email}>\n\n"
            "If you can read this, lead automation emails will deliver."
        ),
        html=(
            "<div style='font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1D2B4F'>"
            "<h2 style='margin:0 0 10px'>Automation test successful</h2>"
            "<p>This message was sent from the <b>EduVault Super Admin → Automation</b> panel.</p>"
            f"<p style='color:#64748b'>Host: <code>{host}:{port}</code><br>From: {from_name} &lt;{from_email}&gt;</p>"
            "<p>Lead drips, reminders and notices will deliver from here.</p></div>"
        ),
        from_name=from_name,
        reply_to=(conf.get("reply_to") or "").strip(),
        cfg=cfg,
    )
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    if row:
        row.last_tested_at = _now()
        row.last_test_status = "ok" if ok else "failed"
        row.last_test_note = (f"Sent to {to}" if ok else (detail or "failed"))[:300]
        db.commit()

    if not ok:
        raise HTTPException(status_code=502, detail=f"Test failed: {detail}"[:400])

    return {
        "ok": True,
        "to": to,
        "host": host,
        "port": int(port),
        "from_email": from_email,
        "latency_ms": elapsed_ms,
        "using_unsaved_values": bool(body.host or body.user or body.password),
        "detail": detail,
    }
