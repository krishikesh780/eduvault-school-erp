"""Background automation runner for the whole platform.

Two jobs run on a small in-process loop started from the FastAPI lifespan:

1. **Fee reminder schedules** — a tenant saves "Monthly Fee Reminder · 09:00 ·
   monthly" and this runner actually fires it. Before this module existed the
   schedule rows were only ever executed by the manual "Run now" button.
2. **Lead drip steps** — every website enquiry / admission form now sends the
   instant acknowledgement immediately (step 1) and enrolls the contact so this
   runner delivers step 2 (48h) and step 3 (7 days).

The loop is deliberately defensive: a mailer failure marks a row and moves on,
never crashes the worker, and every job opens its own short-lived DB session.
"""

from __future__ import annotations

import logging
import threading
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from app.core import lead_templates
from app.core.mailer import (
    current_settings,
    is_configured,
    is_valid_email,
    letter_html,
    normalize_email,
    send_email,
    sender_address,
    settings_for_school,
    wrap_html,
)

log = logging.getLogger("eduvault.jobs")

TZ = ZoneInfo("Asia/Kolkata")
TICK_SECONDS = 60

_STARTED = False
_LOCK = threading.Lock()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: Optional[datetime]) -> Optional[datetime]:
    """SQLite hands back naive datetimes; treat them as UTC."""
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _minutes_of(hhmm: str) -> int:
    try:
        hour, minute = (str(hhmm or "09:00").split(":") + ["0", "0"])[:2]
        return max(0, min(23, int(hour))) * 60 + max(0, min(59, int(minute)))
    except (TypeError, ValueError):
        return 9 * 60


def _date_of(raw: str) -> Optional[date]:
    try:
        return date.fromisoformat((raw or "").strip()[:10])
    except (TypeError, ValueError):
        return None


# ── Job 1: fee reminder schedules ───────────────────────────────────────────


def _fee_schedule_due(schedule, now_local: datetime) -> bool:
    """Is this schedule due on the current local minute?"""
    send_minutes = _minutes_of(getattr(schedule, "send_time", "09:00"))
    now_minutes = now_local.hour * 60 + now_local.minute
    if now_minutes < send_minutes:
        return False
    last = _aware(getattr(schedule, "last_run_at", None))
    last_local = last.astimezone(TZ) if last else None
    mode = (getattr(schedule, "repeat_mode", "") or "once").lower()
    run_day = _date_of(getattr(schedule, "run_date", ""))

    if mode == "once":
        if run_day and run_day != now_local.date():
            return False
        if run_day is None and last_local and last_local.date() == now_local.date():
            return False
        return last is None
    if mode == "daily":
        return last_local is None or last_local.date() < now_local.date()
    if mode == "weekly":
        if run_day and run_day.weekday() != now_local.weekday():
            return False
        return last is None or (now_local - last_local) >= timedelta(days=6)
    if mode == "monthly":
        anchor = run_day.day if run_day else 1
        if now_local.day != anchor:
            return False
        return last_local is None or (last_local.year, last_local.month) != (
            now_local.year,
            now_local.month,
        )
    return False


def run_due_fee_schedules(now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Fire every fee reminder schedule that is due right now."""
    from app.api.v1 import automation as A
    from app.core import plans as _plans
    from app.db.database import SessionLocal
    from app.models.models import FeeReminderSchedule, School

    ran: List[Dict[str, Any]] = []
    now_local = (now or _now()).astimezone(TZ)
    db = SessionLocal()
    try:
        rows = (
            db.query(FeeReminderSchedule)
            .filter(FeeReminderSchedule.is_active.is_(True))
            .all()
        )
        for schedule in rows:
            if not _fee_schedule_due(schedule, now_local):
                continue
            school = db.query(School).filter(School.id == schedule.school_id).first()
            if not school:
                continue
            outcome: Dict[str, Any] = {"id": schedule.id, "school_id": school.id}
            try:
                limits, _meta = _plans.resolve_limits(db, school.id)
                if not (limits.get("email_automation") and limits.get("email_scheduler")):
                    outcome["status"] = "not_in_plan"
                    ran.append(outcome)
                    continue
                setting = A._setting(db, school.id)
                targets = A._due_targets(db, school.id, schedule.audience_class or "ALL")
                if not targets:
                    schedule.last_status = "auto:no_due_students"
                    outcome["status"] = "no_due_students"
                else:
                    result = A._dispatch(
                        db,
                        school,
                        targets,
                        A._parse_channels(schedule.channels_json),
                        schedule.template or setting.template,
                        mode="scheduled",
                        schedule_id=schedule.id,
                    )
                    counts = result.get("counts") or {}
                    schedule.last_status = (
                        f"auto sent:{counts.get('sent', 0)} queued:{counts.get('queued', 0)}"
                    )
                    outcome.update({"status": "sent", "counts": counts})
                schedule.last_run_at = _now()
            except Exception as exc:  # noqa: BLE001 - one schedule must not kill the loop
                log.warning("fee schedule %s failed: %s", schedule.id, exc)
                schedule.last_run_at = _now()
                schedule.last_status = f"auto:error {str(exc)[:160]}"
                outcome["status"] = "error"
            db.commit()
            ran.append(outcome)
    except Exception as exc:  # noqa: BLE001 - job must never crash the loop
        log.warning("fee schedule runner failed: %s", exc)
    finally:
        db.close()
    return ran


# ── Job 2: lead drip steps ──────────────────────────────────────────────────


def _brand_for(db, school) -> tuple[str, str]:
    """(brand name, reply-to) for a tenant or the platform pool."""
    from app.models.models import SchoolWebsite

    if school is None:
        return "SmartWeb", ""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    brand = (getattr(site, "brand_name", "") or "").strip() or school.school_name or "our team"
    reply_to = (getattr(site, "email", "") or "").strip() or (school.email or "").strip()
    return brand, reply_to


def _suppressed(db, owner_key: str, email_norm: str) -> bool:
    from app.models.models import LeadSuppression

    return (
        db.query(LeadSuppression)
        .filter(LeadSuppression.owner_key == owner_key, LeadSuppression.email_norm == email_norm)
        .first()
        is not None
    )


def _cap_reached(db, owner_key: str) -> bool:
    from app.models.models import LeadAutomationSetting, LeadEmailLog

    setting = (
        db.query(LeadAutomationSetting)
        .filter(LeadAutomationSetting.owner_key == owner_key)
        .first()
    )
    cap = int(getattr(setting, "daily_cap", 100) or 100)
    today = _now().astimezone(TZ).date()
    sent = 0
    for row in (
        db.query(LeadEmailLog)
        .filter(LeadEmailLog.owner_key == owner_key, LeadEmailLog.status == "sent")
        .all()
    ):
        at = _aware(row.sent_at)
        if at and at.astimezone(TZ).date() == today:
            sent += 1
    return sent >= cap


def _ensure_setting(db, school_id: Optional[int], brand: str, reply_to: str):
    from app.models.models import LeadAutomationSetting, owner_key_for

    owner_key = owner_key_for(school_id)
    setting = (
        db.query(LeadAutomationSetting)
        .filter(LeadAutomationSetting.owner_key == owner_key)
        .first()
    )
    if setting is None:
        setting = LeadAutomationSetting(
            school_id=school_id,
            owner_key=owner_key,
            is_enabled=True,
            from_name=brand[:120],
            reply_to=(reply_to or "")[:160],
        )
        db.add(setting)
        db.flush()
    return setting


def _contact_for(db, school_id: Optional[int], name: str, email: str, phone: str, source: str, source_id):
    from app.models.models import LeadContact, owner_key_for

    owner_key = owner_key_for(school_id)
    email_norm = (email or "").strip().lower()[:160]
    contact = (
        db.query(LeadContact)
        .filter(LeadContact.owner_key == owner_key, LeadContact.email_norm == email_norm)
        .first()
    )
    if contact is None:
        contact = LeadContact(
            school_id=school_id,
            owner_key=owner_key,
            source=source[:40],
            source_id=source_id,
            name=(name or "")[:140],
            email=(email or "")[:160],
            email_norm=email_norm,
            phone=(phone or "")[:40],
        )
        db.add(contact)
        db.flush()
    else:
        if name and not (contact.name or "").strip():
            contact.name = name[:140]
        if phone and not (contact.phone or "").strip():
            contact.phone = phone[:40]
    return contact


def _render(text: str, ctx: Dict[str, Any]) -> str:
    return lead_templates.merge(text or "", ctx)


def send_instant_ack(
    school_id: Optional[int],
    *,
    name: str,
    email: str,
    phone: str = "",
    source: str = "website_inquiry",
    source_id: Optional[int] = None,
    summary: str = "",
) -> Dict[str, Any]:
    """Send the step-1 acknowledgement right away and enroll the drip.

    Called from a daemon thread by the public enquiry / admission endpoints, so
    a slow SMTP handshake never delays the visitor's success screen.
    """
    from app.db.database import SessionLocal
    from app.models.models import (
        LeadEmailLog,
        LeadEnrollment,
        LeadSequenceStep,
        School,
        SchoolWebsite,
    )

    email = (email or "").strip()
    email_norm = email.lower()
    if not email_norm or "@" not in email_norm:
        return {"status": "skipped", "reason": "no_email"}

    db = SessionLocal()
    try:
        school = db.query(School).filter(School.id == school_id).first() if school_id else None
        # Plan entitlement: the free tier has no email sending, so nothing goes
        # out — no acknowledgement, no owner alert and no drip enrollment.
        # The platform's own lead capture (`school_id is None`) is never gated.
        from app.core import plans as _plans

        plan_limits = _plans.resolve_limits(db, school_id)[0] if school_id else {}
        is_platform = school_id is None
        if not is_platform and not (plan_limits.get("email_send") or plan_limits.get("email_automation")):
            return {"status": "skipped", "reason": "email_not_in_plan"}
        # Only the marketing tier enrolls the multi-step drip.
        drip_enabled = bool(plan_limits.get("email_automation")) if school_id else True
        brand, reply_to = _brand_for(db, school)
        site_row = (
            db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school_id).first()
            if school_id
            else None
        )
        category = str(
            (getattr(school, "business_category", "") if school else "")
            or getattr(site_row, "theme_color", "")
            or ""
        ).strip().lower() or "school"
        from app.models.models import owner_key_for

        owner_key = owner_key_for(school_id)
        _ensure_setting(db, school_id, brand, reply_to)
        if _suppressed(db, owner_key, email_norm):
            db.commit()
            return {"status": "suppressed"}

        sequence = lead_templates.sequence_for_category(db, category)
        steps: List[Any] = []
        if sequence is not None:
            steps = (
                db.query(LeadSequenceStep)
                .filter(LeadSequenceStep.sequence_id == sequence.id)
                .order_by(LeadSequenceStep.step_no.asc())
                .all()
            )

        ctx = {
            "name": (name or "").strip() or "there",
            "brand": brand,
            "phone": (phone or "").strip(),
            "category": lead_templates.category_title(category),
            "message": (summary or "").strip(),
        }
        step_one = steps[0] if steps else None
        subject, text = lead_templates.instant_ack_message(category, ctx)
        cfg, transport = settings_for_school(db, school_id)
        live = is_configured(cfg)
        from_email = sender_address(cfg)
        customer_cc = _cc_address(email, reply_to)
        ok, detail = send_email(
            email,
            subject,
            text,
            html=letter_html(text.split("\n\n")),
            from_name=brand,
            reply_to=reply_to,
            cc=customer_cc,
            cfg=cfg,
        )
        status = "sent" if ok else ("test_mode" if not live else "failed")
        _log_enquiry_mail(
            db,
            school_id=school_id,
            inquiry_id=source_id if source == "website_inquiry" else None,
            role="customer",
            to_email=email,
            transport=transport,
            from_email=from_email,
            cc_email=customer_cc,
            status=status,
            detail=detail,
        )

        contact = _contact_for(db, school_id, name, email, phone, source, source_id)

        enrollment = None
        if sequence is not None and drip_enabled:
            enrollment = (
                db.query(LeadEnrollment)
                .filter(
                    LeadEnrollment.contact_id == contact.id,
                    LeadEnrollment.sequence_id == sequence.id,
                )
                .first()
            )
            if enrollment is None:
                created = _now()
                enrollment = LeadEnrollment(
                    school_id=school_id,
                    owner_key=owner_key,
                    contact_id=contact.id,
                    sequence_id=sequence.id,
                    status="pending",
                    next_run_at=created,
                    created_at=created,
                )
                db.add(enrollment)
                db.flush()

        if step_one is not None and enrollment is not None:
            db.add(
                LeadEmailLog(
                    school_id=school_id,
                    owner_key=owner_key,
                    enrollment_id=enrollment.id,
                    step_id=step_one.id,
                    to_email=email[:160],
                    subject=subject[:200],
                    status=status,
                    provider_response=(detail or "")[:300],
                )
            )
            # SessionLocal runs with autoflush=False, so the step-1 log must be
            # flushed before planning or the next step would be step 1 again.
            db.flush()
            _plan_next_run(db, enrollment, steps)
        db.commit()

        # Tell the client's own desk immediately — that is the "same time reply"
        # they expect when the enquiry appears in their inbox.
        if site_email := (reply_to or "").strip():
            owner_cc = _cc_address(site_email, email)
            owner_ok, owner_detail = _notify_owner(
                site_email,
                brand,
                name,
                phone,
                summary,
                lead_email=email,
                cfg=cfg,
                reply_to=email,
                cc=owner_cc,
                category=category,
            )
            owner_status = "sent" if owner_ok else ("test_mode" if not live else "failed")
            _log_enquiry_mail(
                db,
                school_id=school_id,
                inquiry_id=source_id if source == "website_inquiry" else None,
                role="owner",
                to_email=site_email,
                transport=transport,
                from_email=from_email,
                cc_email=owner_cc,
                status=owner_status,
                detail=owner_detail,
            )
            db.commit()

        # Data-receipt alert for the platform team (Super Admin → Automation).
        event = {
            "website_inquiry": "new_enquiry",
            "admission": "new_admission",
            "saas_demo": "new_demo_request",
            "upgrade_request": "new_demo_request",
        }.get(str(source or ""), "")
        if event:
            send_platform_alert(
                event,
                {
                    "name": name,
                    "brand": brand,
                    "phone": phone,
                    "summary": summary,
                    "school_id": school_id,
                },
            )

        return {"status": status, "email": email, "brand": brand, "sequence_id": getattr(sequence, "id", None)}
    except Exception as exc:  # noqa: BLE001 - acknowledgement must never break a submit
        log.warning("instant acknowledgement failed for school %s: %s", school_id, exc)
        db.rollback()
        return {"status": "error", "detail": str(exc)[:200]}
    finally:
        db.close()


def _cc_address(to_email: str, cc_email: str) -> str:
    cc = (cc_email or "").strip()
    if not is_valid_email(cc):
        return ""
    if normalize_email(cc) == normalize_email(to_email):
        return ""
    return cc


def _log_enquiry_mail(
    db,
    *,
    school_id: Optional[int],
    inquiry_id: Optional[int],
    role: str,
    to_email: str,
    transport: str,
    status: str,
    detail: str = "",
    from_email: str = "",
    cc_email: str = "",
) -> None:
    from app.models.models import EnquiryMailLog

    db.add(
        EnquiryMailLog(
            school_id=school_id,
            inquiry_id=inquiry_id,
            role=role,
            to_email=(to_email or "")[:160],
            transport=(transport or "platform")[:20],
            from_email=(from_email or "")[:160],
            cc_email=(cc_email or "")[:160],
            status=(status or "")[:20],
            detail=(detail or "")[:300],
        )
    )


def _notify_owner(
    to_email: str,
    brand: str,
    lead_name: str,
    phone: str,
    summary: str,
    lead_email: str = "",
    cfg=None,
    reply_to: str = "",
    cc: str = "",
    category: str = "",
) -> tuple[bool, str]:
    subject, text = lead_templates.owner_alert_message(
        category=category,
        brand=brand,
        lead_name=lead_name,
        phone=phone,
        lead_email=lead_email,
        summary=summary,
    )
    try:
        return send_email(
            to_email,
            subject,
            text,
            html=letter_html([p for p in text.split("\n\n") if p.strip()]),
            from_name=brand,
            reply_to=reply_to or lead_email,
            cc=cc,
            cfg=cfg,
        )
    except Exception as exc:  # noqa: BLE001
        log.debug("owner notification skipped: %s", exc)
        return False, str(exc)[:180]


def notify_async(school_id: Optional[int], **kwargs) -> None:
    """Fire-and-forget the acknowledgement so the HTTP response stays instant.

    `event` (optional) also triggers the Super Admin data-receipt alert, e.g.
    `new_enquiry`, so the platform learns about incoming business immediately.
    """
    thread = threading.Thread(
        target=send_instant_ack,
        kwargs={"school_id": school_id, **kwargs},
        daemon=True,
        name="lead-ack",
    )
    thread.start()


def _next_step(steps: List[Any], sent_ids: set) -> Optional[Any]:
    for step in steps:
        if step.id in sent_ids:
            continue
        return step
    return None


def _plan_next_run(db, enrollment, steps: List[Any]) -> None:
    from app.models.models import LeadEmailLog

    sent_ids = {
        row.step_id
        for row in db.query(LeadEmailLog)
        .filter(LeadEmailLog.enrollment_id == enrollment.id)
        .all()
    }
    upcoming = _next_step(steps, sent_ids)
    if upcoming is None:
        enrollment.status = "done"
        enrollment.completed_at = _now()
        enrollment.next_run_at = None
        return
    base = _aware(enrollment.created_at) or _now()
    enrollment.next_run_at = base + timedelta(hours=int(upcoming.delay_hours or 0))
    enrollment.status = "pending"


def run_due_lead_steps(now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Deliver the next due drip step for every pending enrollment."""
    from app.db.database import SessionLocal
    from app.models.models import LeadContact, LeadEmailLog, LeadEnrollment, LeadSequence, LeadSequenceStep, School

    ran: List[Dict[str, Any]] = []
    at = now or _now()
    db = SessionLocal()
    try:
        rows = (
            db.query(LeadEnrollment)
            .filter(LeadEnrollment.status == "pending")
            .all()
        )
        for enrollment in rows:
            next_at = _aware(enrollment.next_run_at)
            if next_at is not None and next_at > at:
                continue
            outcome: Dict[str, Any] = {"enrollment_id": enrollment.id}
            try:
                sequence = db.query(LeadSequence).filter(LeadSequence.id == enrollment.sequence_id).first()
                contact = db.query(LeadContact).filter(LeadContact.id == enrollment.contact_id).first()
                if sequence is None or contact is None or not sequence.is_active:
                    enrollment.status = "paused"
                    db.commit()
                    continue
                if (contact.contact_status or "ready") != "ready" or not (contact.email_norm or ""):
                    enrollment.status = "paused"
                    db.commit()
                    continue
                if _suppressed(db, enrollment.owner_key, contact.email_norm):
                    enrollment.status = "paused"
                    db.commit()
                    continue
                if _cap_reached(db, enrollment.owner_key):
                    outcome["status"] = "capped"
                    db.commit()
                    ran.append(outcome)
                    continue

                steps = (
                    db.query(LeadSequenceStep)
                    .filter(LeadSequenceStep.sequence_id == sequence.id)
                    .order_by(LeadSequenceStep.step_no.asc())
                    .all()
                )
                sent_ids = {
                    row.step_id
                    for row in db.query(LeadEmailLog)
                    .filter(LeadEmailLog.enrollment_id == enrollment.id)
                    .all()
                }
                step = _next_step(steps, sent_ids)
                if step is None:
                    enrollment.status = "done"
                    enrollment.completed_at = _now()
                    enrollment.next_run_at = None
                    db.commit()
                    continue

                school = db.query(School).filter(School.id == enrollment.school_id).first()
                brand, reply_to = _brand_for(db, school)
                ctx = {
                    "name": (contact.name or "").strip() or "there",
                    "brand": brand,
                    "phone": (contact.phone or "").strip(),
                    "category": lead_templates.category_title(contact.category or "school"),
                }
                subject = _render(step.subject, ctx)
                text = _render(step.body, ctx)
                cfg = current_settings()
                live = is_configured(cfg)
                ok, detail = send_email(
                    contact.email_norm,
                    subject,
                    text,
                    html=wrap_html(
                        title=subject,
                        paragraphs=text.split("\n\n"),
                        brand_name=brand,
                        footer_note=f"Sent by {brand}",
                    ),
                    from_name=brand,
                    reply_to=reply_to,
                    cfg=cfg,
                )
                status = "sent" if ok else ("test_mode" if not live else "failed")
                db.add(
                    LeadEmailLog(
                        school_id=enrollment.school_id,
                        owner_key=enrollment.owner_key,
                        enrollment_id=enrollment.id,
                        step_id=step.id,
                        to_email=(contact.email_norm or "")[:160],
                        subject=subject[:200],
                        status=status,
                        provider_response=(detail or "")[:300],
                    )
                )
                enrollment.attempts = int(enrollment.attempts or 0) + 1
                enrollment.last_error = "" if ok else (detail or "send failed")[:300]
                db.flush()
                _plan_next_run(db, enrollment, steps)
                db.commit()
                outcome.update({"status": status, "step": step.step_no})
            except Exception as exc:  # noqa: BLE001 - one lead must not stop the batch
                log.warning("lead step %s failed: %s", enrollment.id, exc)
                enrollment.last_error = str(exc)[:300]
                enrollment.attempts = int(enrollment.attempts or 0) + 1
                db.commit()
                outcome["status"] = "error"
            ran.append(outcome)
    except Exception as exc:  # noqa: BLE001
        log.warning("lead drip runner failed: %s", exc)
    finally:
        db.close()
    return ran


# ── Job 3: platform alerts on new data ──────────────────────────────────────


def send_platform_alert(event: str, context: Dict[str, Any]) -> int:
    """Email the Super Admin when new business data arrives (enquiry/admission).

    Recipients come from `platform_alert_settings.to_emails`; blank means every
    super-admin account. Returns the number of messages handed to the mailer.
    """
    from app.core.mailer import is_configured as _ready
    from app.db.database import SessionLocal
    from app.models.models import PlatformAlertSetting, School

    cfg = current_settings()
    if not _ready(cfg):
        return 0

    db = SessionLocal()
    try:
        setting = (
            db.query(PlatformAlertSetting)
            .filter(PlatformAlertSetting.event == event)
            .first()
        )
        if setting is not None and not setting.is_enabled:
            return 0
        raw = (getattr(setting, "to_emails", "") or "").strip()
        if raw:
            targets = [part.strip() for part in raw.replace(";", ",").split(",") if part.strip()]
        else:
            targets = [
                s.email
                for s in db.query(School).filter(School.role == "super_admin").all()
                if (s.email or "").strip()
            ]
        if not targets:
            return 0

        subject_tpl = (getattr(setting, "subject", "") or "").strip() or (
            f"New {event.replace('_', ' ')} — {{brand}}"
        )
        body_tpl = (getattr(setting, "body", "") or "").strip() or (
            "A new record just arrived on the platform.\n\n"
            "Source: {brand}\nName: {name}\nPhone: {phone}\n\n{summary}\n\n"
            "Open Super Admin → Automation to follow up."
        )
        ctx = {
            "{brand}": context.get("brand") or "SmartWeb",
            "{name}": context.get("name") or "—",
            "{phone}": context.get("phone") or "—",
            "{summary}": context.get("summary") or "",
            "{event}": event.replace("_", " "),
        }
        subject = subject_tpl
        body = body_tpl
        for key, value in ctx.items():
            subject = subject.replace(key, str(value))
            body = body.replace(key, str(value))

        sent = 0
        for to in targets:
            ok, _detail = send_email(
                to,
                subject[:200],
                body,
                html=wrap_html(
                    title=subject[:200],
                    paragraphs=[p for p in body.split("\n\n") if p.strip()],
                    brand_name="SmartWeb",
                    footer_note="Platform alert · Super Admin → Automation",
                ),
                from_name="SmartWeb Alerts",
                cfg=cfg,
            )
            sent += 1 if ok else 0
        return sent
    except Exception as exc:  # noqa: BLE001 - an alert must never break a submit
        log.warning("platform alert %s failed: %s", event, exc)
        return 0
    finally:
        db.close()


# ── Job 4: scheduled Super Admin campaigns ──────────────────────────────────


def run_due_campaigns(now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Send every campaign whose scheduled time has arrived."""
    from app.api.v1.campaigns import send_campaign
    from app.db.database import SessionLocal
    from app.models.models import AutomationCampaign

    at = now or _now()
    ran: List[Dict[str, Any]] = []
    db = SessionLocal()
    try:
        rows = (
            db.query(AutomationCampaign)
            .filter(AutomationCampaign.status == "scheduled")
            .all()
        )
        for row in rows:
            due = _aware(row.scheduled_at)
            if due is not None and due > at:
                continue
            try:
                result = send_campaign(db, row)
                ran.append(result)
            except Exception as exc:  # noqa: BLE001 - one campaign must not stop the tick
                log.warning("campaign %s failed: %s", row.id, exc)
                row.status = "failed"
                db.commit()
                ran.append({"campaign_id": row.id, "status": "failed"})
    except Exception as exc:  # noqa: BLE001
        log.warning("campaign runner failed: %s", exc)
    finally:
        db.close()
    return ran


# ── Loop ────────────────────────────────────────────────────────────────────


def run_once() -> Dict[str, Any]:
    """Run every job once (used by the loop and the Super Admin trigger)."""
    with _LOCK:
        return {
            "fee_schedules": run_due_fee_schedules(),
            "lead_steps": run_due_lead_steps(),
            "campaigns": run_due_campaigns(),
            "plan_expiry": run_plan_expiry(),
            "plan_changes": run_due_plan_changes(),
            "at": _now().isoformat(),
        }


def run_due_plan_changes() -> Dict[str, Any]:
    """Land scheduled downgrades / deferred upgrades whose date has arrived.

    Runs before the expiry sweep in the same tick so a scheduled change wins over
    the free-tier fallback: the client asked to move, not to lapse.
    """
    from app.core.plan_changes import apply_due_changes
    from app.db.database import SessionLocal

    db = SessionLocal()
    try:
        return apply_due_changes(db)
    except Exception as exc:  # noqa: BLE001 - a scheduler tick must not die
        db.rollback()
        log.warning("due plan-change sweep failed: %s", exc)
        return {"error": str(exc)[:200], "applied": 0}
    finally:
        db.close()


def run_plan_expiry(force: bool = False) -> Dict[str, Any]:
    """Expire lapsed paid plans and move them to the free tier.

    Isolated from the other jobs: a schema hiccup in the ledger must never stop
    fee reminders or lead drips from running.
    """
    from app.core.subscriptions import sweep_expired
    from app.db.database import SessionLocal

    db = SessionLocal()
    try:
        return sweep_expired(db, force=force)
    except Exception as exc:  # noqa: BLE001 - a scheduler tick must not die
        db.rollback()
        log.warning("plan expiry sweep failed: %s", exc)
        return {"error": str(exc)[:200], "downgraded": 0}
    finally:
        db.close()


def _loop_forever() -> None:
    while True:
        try:
            run_once()
        except Exception as exc:  # noqa: BLE001
            log.warning("automation loop tick failed: %s", exc)
        threading.Event().wait(TICK_SECONDS)


def start_scheduler() -> bool:
    """Start the loop once per process. Returns True when it was started."""
    global _STARTED
    with _LOCK:
        if _STARTED:
            return False
        _STARTED = True
    thread = threading.Thread(target=_loop_forever, daemon=True, name="automation-scheduler")
    thread.start()
    log.info("Automation scheduler started (%ss tick)", TICK_SECONDS)
    return True
