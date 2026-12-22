"""Single email transport for the whole platform.

Every outgoing message in EduVault (password resets, fee reminders, study
material notices, website links and lead automation) goes through this module so
that SMTP behaviour, branding, retries and unsubscribe handling live in one
place.

Design notes:
- One SMTP connection is reused for a whole batch. Opening a fresh TLS session
  per message is what made the old per-module helpers slow and easy to throttle.
- When SMTP is not configured the transport runs in *test mode*: messages are
  logged and reported as ``test_mode`` instead of raising, so local development
  and CI never need real credentials.
- Unsubscribe tokens are HMAC-signed with ``SECRET_KEY`` so a public endpoint can
  suppress an address without exposing a database id.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import re
import smtplib
import time
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import formataddr
from typing import Any, Dict, Iterable, List, Optional

from app.core.config import get_settings

log = logging.getLogger("eduvault.mailer")

DEFAULT_BRAND_COLOR = "#1e3a8a"
DEFAULT_TIMEOUT = 15
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@dataclass
class MailMessage:
    """One message to deliver. ``html`` is optional; text is always sent."""

    to: str
    subject: str
    text: str
    html: str = ""
    from_name: str = ""
    reply_to: str = ""
    cc: str = ""
    headers: Dict[str, str] = field(default_factory=dict)


@dataclass
class MailResult:
    to: str
    status: str  # sent | test_mode | skipped | failed
    detail: str = ""


@dataclass
class SmtpSettings:
    """Duck-types the subset of app settings the mailer needs.

    Built either from `.env` (get_settings) or from the Super Admin dashboard
    row, so callers never care where the credentials came from.
    """

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASS: str = ""
    SMTP_FROM: str = ""
    SECRET_KEY: str = ""


def _as_settings(cfg) -> SmtpSettings:
    if isinstance(cfg, SmtpSettings):
        return cfg
    if cfg is None:
        return SmtpSettings()
    return SmtpSettings(
        SMTP_HOST=getattr(cfg, "SMTP_HOST", "") or "",
        SMTP_PORT=int(getattr(cfg, "SMTP_PORT", 587) or 587),
        SMTP_USER=getattr(cfg, "SMTP_USER", "") or "",
        SMTP_PASS=getattr(cfg, "SMTP_PASS", "") or "",
        SMTP_FROM=getattr(cfg, "SMTP_FROM", "") or "",
        SECRET_KEY=getattr(cfg, "SECRET_KEY", "") or "",
    )


def settings_from_db(db) -> SmtpSettings:
    """Email credentials from the Super Admin dashboard, `.env` for the rest.

    A dashboard row wins only when it is enabled *and* has a host + user +
    password; otherwise the environment values are used so a half-filled form
    never silently breaks production mail.
    """
    env = _as_settings(get_settings())
    try:
        from app.models.models import AutomationProviderConfig

        row = (
            db.query(AutomationProviderConfig)
            .filter(AutomationProviderConfig.channel == "email")
            .first()
        )
    except Exception:  # noqa: BLE001 - a missing table must not break sending
        return env
    if row is None:
        return env
    conf = _load_json(row.config_json)
    secret = _load_json(row.secret_json)
    host = (conf.get("host") or "").strip()
    user = (secret.get("user") or "").strip()
    password = (secret.get("password") or "").strip()
    if not (row.is_enabled and host and user and password):
        return env
    return SmtpSettings(
        SMTP_HOST=host,
        SMTP_PORT=int(conf.get("port") or 587),
        SMTP_USER=user,
        SMTP_PASS=password,
        SMTP_FROM=(conf.get("from_email") or "").strip() or (secret.get("from_email") or "").strip() or user,
        SECRET_KEY=env.SECRET_KEY,
    )


def _load_json(raw) -> dict:
    try:
        value = json.loads(raw or "{}")
        return value if isinstance(value, dict) else {}
    except (TypeError, ValueError):
        return {}


_CACHE: Dict[str, Any] = {"at": 0.0, "value": None}
_CACHE_TTL = 60.0


def reset_settings_cache() -> None:
    """Called after the Super Admin saves credentials so the change is instant."""
    _CACHE["at"] = 0.0
    _CACHE["value"] = None


def settings_for_school(db, school_id) -> tuple[SmtpSettings, str]:
    """SMTP for one tenant: own mailbox when complete, else platform Brevo.

    Returns `(settings, transport)` where transport is `tenant_smtp` or `platform`.
    """
    platform = settings_from_db(db) if db is not None else current_settings()
    if not school_id:
        return platform, "platform"
    try:
        from app.core.secrets_store import decrypt_secret
        from app.models.models import TenantSmtpConfig

        row = db.query(TenantSmtpConfig).filter(TenantSmtpConfig.school_id == int(school_id)).first()
    except Exception:  # noqa: BLE001 - missing table must not break sending
        return platform, "platform"
    if row is None or not row.is_enabled:
        return platform, "platform"
    password = ""
    if (row.password_enc or "").strip():
        try:
            password = decrypt_secret(row.password_enc)
        except Exception:  # noqa: BLE001 - unreadable secret falls back to platform
            password = ""
    host = (row.host or "").strip()
    user = (row.smtp_user or "").strip()
    from_email = (row.from_email or "").strip()
    if not (host and user and password and from_email):
        return platform, "platform"
    env = _as_settings(get_settings())
    return SmtpSettings(
        SMTP_HOST=host,
        SMTP_PORT=int(row.port or 587),
        SMTP_USER=user,
        SMTP_PASS=password,
        SMTP_FROM=from_email,
        SECRET_KEY=env.SECRET_KEY,
    ), "tenant_smtp"


def current_settings() -> SmtpSettings:
    """Credentials actually in force right now.

    The Super Admin dashboard row wins over `.env`; the resolved result is cached
    for a minute so every send/`is_configured()` call does not open a session.
    """
    cached = _CACHE.get("value")
    if cached is not None and (time.monotonic() - float(_CACHE.get("at") or 0)) < _CACHE_TTL:
        return cached

    resolved = _as_settings(get_settings())
    try:
        from app.db.database import SessionLocal

        db = SessionLocal()
        try:
            resolved = settings_from_db(db)
        finally:
            db.close()
    except Exception as exc:  # noqa: BLE001 - DB hiccup must not stop mail
        log.debug("Falling back to .env SMTP settings: %s", exc)

    _CACHE["value"] = resolved
    _CACHE["at"] = time.monotonic()
    return resolved


def normalize_email(email: Optional[str]) -> str:
    """Lower-case + trim. Empty string means "no usable address"."""
    return (email or "").strip().lower()


def is_valid_email(email: Optional[str]) -> bool:
    return bool(EMAIL_RE.match(normalize_email(email)))


def is_configured(cfg=None) -> bool:
    cfg = _as_settings(cfg or current_settings())
    return bool(cfg.SMTP_HOST and cfg.SMTP_USER and cfg.SMTP_PASS)


def _sender(cfg) -> str:
    cfg = _as_settings(cfg)
    return cfg.SMTP_FROM or cfg.SMTP_USER


def sender_address(cfg=None) -> str:
    """From address that will appear on mail sent with this SMTP config."""
    return (_sender(cfg or current_settings()) or "").strip()


def _short(exc: Exception, limit: int = 180) -> str:
    text = f"{type(exc).__name__}: {exc}".replace("\n", " ")
    return text[:limit]


def _build_message(msg: MailMessage, cfg) -> EmailMessage:
    em = EmailMessage()
    em["From"] = formataddr((msg.from_name or "EduVault", _sender(cfg)))
    em["To"] = msg.to
    em["Subject"] = msg.subject
    if msg.cc:
        em["Cc"] = msg.cc
    if msg.reply_to:
        em["Reply-To"] = msg.reply_to
    for key, value in (msg.headers or {}).items():
        if value:
            em[key] = value
    em.set_content(msg.text or "")
    if msg.html:
        em.add_alternative(msg.html, subtype="html")
    return em


class Mailer:
    """Batched SMTP client. Use as a context manager."""

    def __init__(self, cfg=None, timeout: int = DEFAULT_TIMEOUT):
        self.cfg = _as_settings(cfg or current_settings())
        self.timeout = timeout
        self._server: Optional[smtplib.SMTP] = None
        self._broken = False

    # -- connection ---------------------------------------------------------
    def _open(self) -> smtplib.SMTP:
        cfg = self.cfg
        if int(cfg.SMTP_PORT or 587) == 465:
            server: smtplib.SMTP = smtplib.SMTP_SSL(cfg.SMTP_HOST, int(cfg.SMTP_PORT), timeout=self.timeout)
        else:
            server = smtplib.SMTP(cfg.SMTP_HOST, int(cfg.SMTP_PORT or 587), timeout=self.timeout)
            server.starttls()
        server.login(cfg.SMTP_USER, cfg.SMTP_PASS)
        return server

    def _connection(self) -> smtplib.SMTP:
        if self._server is None or self._broken:
            self._server = self._open()
            self._broken = False
        return self._server

    def _reset(self) -> None:
        try:
            if self._server is not None:
                self._server.quit()
        except Exception:  # noqa: BLE001 - closing a dead socket must never raise
            pass
        self._server = None
        self._broken = True

    def close(self) -> None:
        try:
            if self._server is not None:
                self._server.quit()
        except Exception:  # noqa: BLE001
            pass
        self._server = None

    def __enter__(self) -> "Mailer":
        return self

    def __exit__(self, *_exc) -> None:
        self.close()

    # -- delivery -----------------------------------------------------------
    def send_batch(self, messages: Iterable[MailMessage]) -> List[MailResult]:
        items = list(messages)
        live = is_configured(self.cfg)
        results: List[MailResult] = []
        for msg in items:
            if not is_valid_email(msg.to):
                results.append(MailResult(msg.to, "skipped", "invalid recipient"))
                continue
            if not live:
                log.info("mailer[test-mode] %r -> %s", msg.subject, msg.to)
                results.append(MailResult(msg.to, "test_mode", "SMTP not configured"))
                continue
            results.append(self._send_one(msg))
        return results

    def _send_one(self, msg: MailMessage) -> MailResult:
        for attempt in (1, 2):
            try:
                self._connection().send_message(_build_message(msg, self.cfg))
                return MailResult(msg.to, "sent", "ok")
            except (smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError, OSError) as exc:
                # Transport hiccup: drop the socket and retry once.
                self._reset()
                if attempt == 2:
                    log.warning("mailer failed for %s: %s", msg.to, _short(exc))
                    return MailResult(msg.to, "failed", _short(exc))
                time.sleep(0.6)
            except smtplib.SMTPRecipientsRefused as exc:
                log.warning("mailer refused recipient %s: %s", msg.to, _short(exc))
                return MailResult(msg.to, "failed", _short(exc))
            except smtplib.SMTPException as exc:
                log.warning("mailer error for %s: %s", msg.to, _short(exc))
                return MailResult(msg.to, "failed", _short(exc))
        return MailResult(msg.to, "failed", "unknown error")


def send_email(
    to: str,
    subject: str,
    text: str,
    *,
    html: str = "",
    from_name: str = "",
    reply_to: str = "",
    cc: str = "",
    headers: Optional[Dict[str, str]] = None,
    cfg=None,
) -> tuple[bool, str]:
    """Send one message. Returns ``(ok, detail)``.

    ``ok`` is True only when the message actually left the building. Test mode
    (no SMTP configured) reports ``(False, "SMTP not configured")`` so callers
    keep their existing "queued / open mail client" fallbacks instead of
    claiming a delivery that never happened.
    """
    cc_addr = (cc or "").strip()
    if cc_addr and (not is_valid_email(cc_addr) or normalize_email(cc_addr) == normalize_email(to)):
        cc_addr = ""
    msg = MailMessage(
        to=to,
        subject=subject,
        text=text,
        html=html,
        from_name=from_name,
        reply_to=reply_to,
        cc=cc_addr,
        headers=headers or {},
    )
    with Mailer(cfg=cfg) as mailer:
        result = mailer.send_batch([msg])[0]
    if result.status == "sent":
        return True, result.detail
    return False, result.detail or result.status


# -- HTML rendering ---------------------------------------------------------
def _escape(value: str) -> str:
    return (
        (value or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def letter_html(paragraphs: List[str]) -> str:
    """Plain professional letter. No card, heading, button or footer box."""
    body = "".join(
        '<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#222222;">'
        f'{_escape(p).replace(chr(10), "<br>")}</p>'
        for p in paragraphs
        if (p or "").strip()
    )
    return (
        "<!DOCTYPE html><html><body style=\"margin:0;padding:0;background:#ffffff;\">"
        "<div style=\"max-width:560px;padding:4px 2px;"
        "font-family:Georgia,'Times New Roman',Times,serif;color:#222222;\">"
        f"{body}</div></body></html>"
    )


def wrap_html(
    *,
    title: str,
    paragraphs: List[str],
    brand_name: str = "EduVault",
    brand_color: str = DEFAULT_BRAND_COLOR,
    cta_label: str = "",
    cta_url: str = "",
    footer_note: str = "",
    unsubscribe_url: str = "",
) -> str:
    """Small responsive email shell. Paragraphs already contain plain text."""
    colour = brand_color if re.match(r"^#[0-9a-fA-F]{6}$", brand_color or "") else DEFAULT_BRAND_COLOR
    body = "".join(
        f'<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#334155;">{_escape(p).replace(chr(10), "<br/>")}</p>'
        for p in paragraphs
        if (p or "").strip()
    )
    button = ""
    if cta_label and cta_url:
        button = (
            f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0;">'
            f'<tr><td style="border-radius:10px;background:{colour};">'
            f'<a href="{_escape(cta_url)}" style="display:inline-block;padding:13px 24px;font-size:14px;'
            f'font-weight:700;color:#ffffff;text-decoration:none;">{_escape(cta_label)}</a>'
            f"</td></tr></table>"
        )
    footer_bits = []
    if footer_note:
        footer_bits.append(_escape(footer_note))
    if unsubscribe_url:
        footer_bits.append(
            f'<a href="{_escape(unsubscribe_url)}" style="color:#94a3b8;text-decoration:underline;">Unsubscribe</a>'
        )
    footer = (
        '<div style="margin-top:26px;padding-top:16px;border-top:1px solid #e2e8f0;'
        'font-size:11px;line-height:1.7;color:#94a3b8;">' + "<br/>".join(footer_bits) + "</div>"
        if footer_bits
        else ""
    )
    return (
        '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f1f5f9;">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px;">'
        '<tr><td align="center">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="max-width:560px;background:#ffffff;border-radius:14px;padding:30px;'
        "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;\">"
        f'<div style="font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;'
        f'color:{colour};margin-bottom:14px;">{_escape(brand_name)}</div>'
        f'<h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;color:#0f172a;">{_escape(title)}</h1>'
        f"{body}{button}{footer}"
        "</table></td></tr></table></body></html>"
    )


# -- unsubscribe tokens -----------------------------------------------------
def _sign(payload: str, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:40]


def unsubscribe_token(email: str, owner_key: str = "platform", cfg=None) -> str:
    """Signed token encoding the address + tenant. Stable for the same input."""
    cfg = _as_settings(cfg or current_settings())
    secret = cfg.SECRET_KEY or "eduvault-dev-secret"
    payload = json.dumps({"e": normalize_email(email), "o": owner_key}, separators=(",", ":"))
    encoded = base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii").rstrip("=")
    return f"{encoded}.{_sign(encoded, secret)}"


def verify_unsubscribe_token(token: str, cfg=None) -> Optional[Dict[str, str]]:
    """Return ``{"email": ..., "owner_key": ...}`` when the signature is valid."""
    cfg = _as_settings(cfg or current_settings())
    secret = cfg.SECRET_KEY or "eduvault-dev-secret"
    try:
        encoded, signature = (token or "").split(".", 1)
    except ValueError:
        return None
    if not hmac.compare_digest(signature, _sign(encoded, secret)):
        return None
    try:
        padded = encoded + "=" * (-len(encoded) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:  # noqa: BLE001 - malformed token is simply invalid
        return None
    email = normalize_email(data.get("e"))
    if not email:
        return None
    return {"email": email, "owner_key": data.get("o") or "platform"}
