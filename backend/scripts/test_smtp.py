"""Brevo / SMTP delivery diagnostic.

Runs the whole outbound email path the way the app does, one step at a time, so a
failure points at the exact layer instead of a generic "SMTP failed".

Usage (from backend/):
    python scripts/test_smtp.py you@example.com
    python scripts/test_smtp.py you@example.com --port 465

Notes for Brevo specifically:
- SMTP_USER is NOT your Brevo account email. Brevo shows it on
  "SMTP & API -> SMTP" as something like 9xxxxxx@smtp-brevo.com
- SMTP_PASS is the SMTP **key** generated on that same screen. The API v3 key
  (xkeysib-...) does not work for SMTP login.
- SMTP_FROM must be an address on a sender domain verified in Brevo, otherwise
  Brevo accepts the message and then drops it, or rejects the sender.
"""

from __future__ import annotations

import argparse
import smtplib
import socket
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.core.mailer import is_configured, normalize_email  # noqa: E402

OK = "PASS"
BAD = "FAIL"
WARN = "WARN"


def line(mark: str, label: str, detail: str = "") -> None:
    print(f"[{mark}] {label}" + (f" - {detail}" if detail else ""))


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Brevo SMTP delivery end to end.")
    parser.add_argument("to", nargs="?", default="", help="Recipient address for the test email")
    parser.add_argument("--port", type=int, default=0, help="Override SMTP_PORT (587 or 465)")
    args = parser.parse_args()

    cfg = get_settings()
    port = args.port or int(cfg.SMTP_PORT or 587)

    print("Brevo / SMTP diagnostic")
    print("-" * 58)
    line(OK if cfg.SMTP_HOST else BAD, "SMTP_HOST", cfg.SMTP_HOST or "empty")
    line(OK, "SMTP_PORT", str(port))
    line(OK if cfg.SMTP_USER else BAD, "SMTP_USER", cfg.SMTP_USER or "empty")
    line(OK if cfg.SMTP_PASS else BAD, "SMTP_PASS", f"set ({len(cfg.SMTP_PASS)} chars)" if cfg.SMTP_PASS else "empty")
    line(
        OK if cfg.SMTP_FROM else WARN,
        "SMTP_FROM",
        cfg.SMTP_FROM or f"empty -> falling back to SMTP_USER ({cfg.SMTP_USER or 'none'})",
    )

    hints: list[str] = []
    if cfg.SMTP_USER and "@smtp-brevo.com" not in cfg.SMTP_USER.lower():
        hints.append(
            "SMTP_USER does not look like a Brevo SMTP login (<id>@smtp-brevo.com). "
            "Your account email will be rejected with 535."
        )
    if cfg.SMTP_PASS.lower().startswith("xkeysib-"):
        hints.append("SMTP_PASS looks like an API v3 key. SMTP needs the SMTP key from 'SMTP & API -> SMTP'.")

    if not is_configured(cfg):
        print()
        line(BAD, "Config incomplete", "the app would run in test mode and send nothing")
        for hint in hints:
            line(WARN, "Hint", hint)
        print("\nAdd SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM to backend/.env, then re-run.")
        return 2

    to_email = normalize_email(args.to)
    if not to_email:
        line(WARN, "Recipient", "not provided - connection and login will be tested, no email sent")
    print()

    # 1. DNS + TCP
    try:
        ip = socket.gethostbyname(cfg.SMTP_HOST)
        line(OK, "DNS resolve", f"{cfg.SMTP_HOST} -> {ip}")
    except Exception as exc:  # noqa: BLE001
        line(BAD, "DNS resolve", str(exc))
        line(WARN, "Hint", "Cloud Run blocks port 25 but allows 587/465. Check the host name.")
        return 1

    # 2. Connect + auth
    server = None
    try:
        if port == 465:
            server = smtplib.SMTP_SSL(cfg.SMTP_HOST, port, timeout=20)
        else:
            server = smtplib.SMTP(cfg.SMTP_HOST, port, timeout=20)
            code, resp = server.ehlo()
            line(OK if code < 400 else BAD, "EHLO", f"{code} {resp.decode(errors='replace')[:80]}")
            server.starttls()
            code, resp = server.ehlo()
            line(OK if code < 400 else BAD, "STARTTLS", f"{code} {resp.decode(errors='replace')[:60]}")
        line(OK, "Connected", f"{cfg.SMTP_HOST}:{port}")
    except smtplib.SMTPAuthenticationError as exc:
        line(BAD, "TLS", str(exc))
        return 1
    except Exception as exc:  # noqa: BLE001
        line(BAD, "Connect", f"{type(exc).__name__}: {exc}")
        line(WARN, "Hint", "Outbound 587 blocked, wrong host, or a wrong port for SSL.")
        return 1

    try:
        server.login(cfg.SMTP_USER, cfg.SMTP_PASS)
        line(OK, "Auth login", "credentials accepted")
    except smtplib.SMTPAuthenticationError as exc:
        line(BAD, "Auth login", f"{exc.smtp_code} {exc.smtp_error.decode(errors='replace')[:90]}")
        line(WARN, "Hint", "535 = wrong SMTP_USER (needs @smtp-brevo.com) or wrong SMTP key, not your password.")
        for hint in hints:
            line(WARN, "Hint", hint)
        server.close()
        return 1
    except Exception as exc:  # noqa: BLE001
        line(BAD, "Auth login", f"{type(exc).__name__}: {exc}")
        server.close()
        return 1

    if not to_email:
        server.close()
        line(OK, "Done", "connection + login verified; no message sent")
        return 0

    # 3. Real send through the shared mailer (same code path as the app)
    from app.core.mailer import MailMessage, Mailer, wrap_html

    sender = cfg.SMTP_FROM or cfg.SMTP_USER
    line(OK, "Sender", sender)
    subject = "EduVault SMTP test - delivery check"
    text = (
        "This is a delivery test from the EduVault platform.\n\n"
        "If you can read this, transactional email is working and lead automation "
        "can be switched on.\n\n- EduVault"
    )
    html = wrap_html(
        title="Email delivery confirmed",
        paragraphs=[
            "This is a delivery test from the EduVault platform.",
            "If you can read this, transactional email is working and lead automation can be switched on.",
        ],
        brand_name="EduVault",
        footer_note="Sent by scripts/test_smtp.py",
    )
    try:
        server.send_message(
            Mailer(cfg=cfg)._build_message(  # noqa: SLF001 - reuse the exact same builder
                MailMessage(to=to_email, subject=subject, text=text, html=html), cfg
            )
        )
        line(OK, "Send", f"accepted by Brevo for {to_email}")
    except Exception as exc:  # noqa: BLE001
        line(BAD, "Send", f"{type(exc).__name__}: {exc}")
        line(WARN, "Hint", "If the sender was refused, verify the SMTP_FROM domain under Brevo -> Senders.")
        server.close()
        return 1

    server.close()
    print()
    line(OK, "Done", "check the inbox and the Brevo 'Transactional -> Logs' page")
    print("Brevo still drops mail after accepting it in a few cases: unverified sender domain, or a hard bounce.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
