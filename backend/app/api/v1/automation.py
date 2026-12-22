from __future__ import annotations

import json
from datetime import date, datetime, timezone
from typing import List, Optional
from urllib.parse import quote

from app.api.v1.features import require_feature
from app.core import plans as _P
from app.core.auth import get_current_school, require_school_perm_school
from app.core.mailer import current_settings
from app.core.mailer import send_email as send_mail
from app.db.database import get_db
from app.models.models import (
    FeePayment,
    FeeReminderLog,
    FeeReminderSchedule,
    FeeReminderSetting,
    School,
    SchoolWebsite,
    Student,
)
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

router = APIRouter(tags=["Fee Reminder Automation"], dependencies=[Depends(require_feature("automation"))])

CHANNEL_ORDER = ["email", "whatsapp", "sms"]
CHANNEL_LABELS = {"email": "Email", "whatsapp": "WhatsApp", "sms": "Text SMS"}
DEFAULT_TEMPLATE = (
    "Dear Parent, a fee of Rs.{balance} for {student_name} ({class_name}) is due on "
    "{due_date}. Kindly pay at the earliest to avoid a late fee. - {school_name}"
)
COMING_SOON_NOTE = (
    "Full auto-send (paid WhatsApp / SMS gateway, delivery reports, retry) will be "
    "enabled from the Super Admin panel. Right now reminders are sent in test mode."
)


def _setting(db: Session, school_id: int) -> FeeReminderSetting:
    row = db.query(FeeReminderSetting).filter(FeeReminderSetting.school_id == school_id).first()
    if not row:
        row = FeeReminderSetting(
            school_id=school_id,
            channel_order_json=json.dumps(CHANNEL_ORDER),
            template=DEFAULT_TEMPLATE,
            auto_enabled=False,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _parse_channels(raw: Optional[str]) -> List[str]:
    try:
        data = json.loads(raw or "[]")
    except Exception:
        data = []
    picked = [c for c in data if c in CHANNEL_ORDER]
    for c in CHANNEL_ORDER:
        if c not in picked:
            picked.append(c)
    return picked


def _due_targets(
    db: Session,
    school_id: int,
    class_name: str = "ALL",
    student_ids: Optional[List[int]] = None,
    include_all: bool = False,
) -> List[dict]:
    students = (
        db.query(Student)
        .filter(Student.school_id == school_id, Student.status == "active")
        .all()
    )
    allowed = {s.id for s in students}
    if class_name and class_name != "ALL":
        allowed = {s.id for s in students if s.class_name == class_name}
    if student_ids:
        allowed = allowed & set(student_ids)

    fees = (
        db.query(FeePayment)
        .filter(FeePayment.school_id == school_id, FeePayment.student_id.in_(allowed or {-1}))
        .all()
    )
    by_student: dict[int, list[FeePayment]] = {}
    for f in fees:
        by_student.setdefault(f.student_id, []).append(f)

    out = []
    for s in sorted(students, key=lambda x: (x.class_name or "", x.student_name or "")):
        if s.id not in allowed:
            continue
        rows = by_student.get(s.id, [])
        billed = sum(f.amount_due for f in rows)
        paid = sum(f.amount_paid for f in rows)
        balance = max(0, billed - paid)
        if balance <= 0 and not include_all:
            continue
        pending_rows = [f for f in rows if f.amount_due > f.amount_paid]
        due_date = min(
            (f.due_date for f in (pending_rows or rows) if f.due_date),
            default="",
        )
        out.append(
            {
                "student_id": s.id,
                "admission_no": s.admission_no,
                "student_name": s.student_name,
                "class_name": s.class_name,
                "section": s.section,
                "parent_name": s.parent_name,
                "phone": s.phone or "",
                "email": s.email or "",
                "balance": balance,
                "due_date": due_date,
                "term_name": pending_rows[0].term_name if pending_rows else "",
            }
        )
    return out


def _render(template: str, school_name: str, t: dict) -> str:
    text = (template or DEFAULT_TEMPLATE)
    for key, val in {
        "{student_name}": t["student_name"],
        "{parent_name}": t["parent_name"],
        "{class_name}": t["class_name"],
        "{balance}": f"{t['balance']:,}",
        "{amount_due}": f"{t['balance']:,}",
        "{due_date}": t["due_date"] or "as scheduled",
        "{term_name}": t["term_name"],
        "{admission_no}": t["admission_no"],
        "{school_name}": school_name,
    }.items():
        text = text.replace(key, str(val))
    return text


def _send_email(cfg, to_email: str, subject: str, body: str) -> tuple[bool, str]:
    return send_mail(to_email, subject, body, cfg=cfg)


def _wa_digits(phone: str, default_cc: str = "91") -> str:
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if not digits:
        return ""
    if len(digits) == 10:
        return default_cc + digits
    if len(digits) == 11 and digits.startswith("0"):
        return default_cc + digits[1:]
    return digits


def _links(phone: str, email: str, subject: str, body: str) -> dict:
    wa = _wa_digits(phone)
    return {
        "mailto_url": f"mailto:{email}?subject={quote(subject)}&body={quote(body)}" if email else "",
        "whatsapp_url": f"https://wa.me/{wa}?text={quote(body)}" if wa else "",
        "sms_url": f"sms:{phone}?body={quote(body)}" if phone else "",
    }


def _dispatch(
    db: Session,
    school: School,
    targets: List[dict],
    channels: List[str],
    template: str,
    mode: str = "manual",
    schedule_id: Optional[int] = None,
) -> dict:
    # Super Admin → Automation credentials win over `.env`; `current_settings()`
    # resolves the dashboard row so a saved SMTP block actually sends mail.
    cfg = current_settings()
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    school_name = site.brand_name if site and site.brand_name else school.school_name
    subject = f"Fee Due Reminder - {school_name}"

    counts = {"sent": 0, "queued": 0, "skipped": 0, "failed": 0}
    per_student = []
    mailto_links = []

    for t in targets:
        body = _render(template, school_name, t)
        deliveries = []
        for ch in channels:
            if ch == "email":
                contact = t["email"]
                if not contact:
                    counts["skipped"] += 1
                    deliveries.append({"channel": ch, "contact": "", "status": "skipped"})
                    continue
                ok, note = _send_email(cfg, contact, subject, body)
                status = "sent" if ok else "queued"
                counts[status] += 1
                deliveries.append({"channel": ch, "contact": contact, "status": status, "note": note})
                if not ok:
                    mailto_links.append(
                        f"mailto:{contact}?subject={quote(subject)}&body={quote(body)}"
                    )
            elif ch == "whatsapp":
                contact = t["phone"]
                if not contact:
                    counts["skipped"] += 1
                    deliveries.append({"channel": ch, "contact": "", "status": "skipped"})
                    continue
                counts["queued"] += 1
                deliveries.append(
                    {
                        "channel": ch,
                        "contact": contact,
                        "status": "queued",
                        "note": "WhatsApp gateway API pending (Super Admin)",
                    }
                )
            else:
                contact = t["phone"]
                if not contact:
                    counts["skipped"] += 1
                    deliveries.append({"channel": ch, "contact": "", "status": "skipped"})
                    continue
                counts["queued"] += 1
                deliveries.append(
                    {
                        "channel": ch,
                        "contact": contact,
                        "status": "queued",
                        "note": "SMS gateway API pending (Super Admin)",
                    }
                )

            db.add(
                FeeReminderLog(
                    school_id=school.id,
                    student_id=t["student_id"],
                    student_name=t["student_name"],
                    class_name=t["class_name"],
                    channel=ch,
                    contact=deliveries[-1]["contact"],
                    message=body,
                    status=deliveries[-1]["status"],
                    mode=mode,
                    schedule_id=schedule_id,
                )
            )
        per_student.append(
            {
                "student_id": t["student_id"],
                "student_name": t["student_name"],
                "class_name": t["class_name"],
                "student_email": t["email"],
                "student_phone": t["phone"],
                "balance": t["balance"],
                "message": body,
                "deliveries": deliveries,
                **_links(t["phone"], t["email"], subject, body),
            }
        )

    db.commit()
    return {
        "ok": True,
        "mode": mode,
        "test_mode": not bool(cfg.SMTP_HOST and cfg.SMTP_USER and cfg.SMTP_PASS),
        "counts": counts,
        "students": len(targets),
        "per_student": per_student,
        "mailto_links": mailto_links,
        "note": COMING_SOON_NOTE,
    }


# ── Models (payloads) ───────────────────────────────────────────────────────
class ReminderSendIn(BaseModel):
    class_name: str = "ALL"
    student_ids: Optional[List[int]] = None
    channels: Optional[List[str]] = None
    template: Optional[str] = None
    include_all: bool = False


class ReminderSettingIn(BaseModel):
    channel_order: Optional[List[str]] = None
    template: Optional[str] = None


class ScheduleIn(BaseModel):
    name: str = "Fee Due Reminder"
    audience_class: str = "ALL"
    channels: Optional[List[str]] = None
    send_time: str = "09:00"
    repeat_mode: str = "once"
    run_date: str = ""
    template: Optional[str] = None
    is_active: bool = True


# ── Overview ────────────────────────────────────────────────────────────────
@router.get("/automation/fee-reminders")
def automation_overview(
    school: School = Depends(get_current_school),
    db: Session = Depends(get_db),
):
    cfg = current_settings()
    row = _setting(db, school.id)
    channels = _parse_channels(row.channel_order_json)
    targets = _due_targets(db, school.id)
    today = date.today().isoformat()

    logs = (
        db.query(FeeReminderLog)
        .filter(FeeReminderLog.school_id == school.id)
        .order_by(FeeReminderLog.id.desc())
        .limit(40)
        .all()
    )
    schedules = (
        db.query(FeeReminderSchedule)
        .filter(FeeReminderSchedule.school_id == school.id)
        .order_by(FeeReminderSchedule.id.desc())
        .all()
    )

    email_ready = bool(cfg.SMTP_HOST and cfg.SMTP_USER and cfg.SMTP_PASS)
    sent_today = sum(
        1 for l in logs if l.created_at and l.created_at.date().isoformat() == today and l.status == "sent"
    )

    def _sched(s: FeeReminderSchedule) -> dict:
        return {
            "id": s.id,
            "name": s.name,
            "audience_class": s.audience_class or "ALL",
            "channels": _parse_channels(s.channels_json),
            "send_time": s.send_time or "09:00",
            "repeat_mode": s.repeat_mode or "once",
            "run_date": s.run_date or "",
            "template": s.template or row.template or DEFAULT_TEMPLATE,
            "is_active": bool(s.is_active),
            "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
            "last_status": s.last_status or "",
        }

    return {
        "settings": {
            "channel_order": channels,
            "template": row.template or DEFAULT_TEMPLATE,
            "default_template": DEFAULT_TEMPLATE,
            "auto_enabled": bool(row.auto_enabled),
        },
        "providers": {
            "email": {
                "label": CHANNEL_LABELS["email"],
                "ready": email_ready,
                "note": "SMTP connected" if email_ready else "Test mode - configure SMTP for live email",
            },
            "whatsapp": {
                "label": CHANNEL_LABELS["whatsapp"],
                "ready": False,
                "note": "WhatsApp Business API - coming soon from Super Admin",
            },
            "sms": {
                "label": CHANNEL_LABELS["sms"],
                "ready": False,
                "note": "SMS gateway (DLT) - coming soon from Super Admin",
            },
        },
        "stats": {
            "due_students": len(targets),
            "due_amount": sum(t["balance"] for t in targets),
            "total_students": db.query(Student)
            .filter(Student.school_id == school.id, Student.status == "active")
            .count(),
            "sent_today": sent_today,
            "active_schedules": sum(1 for s in schedules if s.is_active),
        },
        "classes": [
            {"class_name": c, "students": n}
            for c, n in sorted(
                {
                    r[0]: r[1]
                    for r in db.query(Student.class_name, func.count(Student.id))
                    .filter(Student.school_id == school.id, Student.status == "active")
                    .group_by(Student.class_name)
                    .all()
                }.items()
            )
        ],
        "due_students": targets,
        "schedules": [_sched(s) for s in schedules],
        "logs": [
            {
                "id": l.id,
                "student_name": l.student_name,
                "class_name": l.class_name,
                "channel": l.channel,
                "contact": l.contact,
                "status": l.status,
                "mode": l.mode,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
        "automation": {
            "coming_soon": True,
            "note": COMING_SOON_NOTE,
            "pending_integrations": ["WhatsApp Cloud API", "SMS gateway (DLT)", "Delivery webhooks", "Auto-retry"],
        },
    }


@router.put("/automation/fee-reminders/settings")
def update_reminder_settings(
    payload: ReminderSettingIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    row = _setting(db, school.id)
    if payload.channel_order:
        row.channel_order_json = json.dumps(_parse_channels(json.dumps(payload.channel_order)))
    if payload.template is not None and payload.template.strip():
        row.template = payload.template.strip()
    db.commit()
    return {"ok": True, "channel_order": _parse_channels(row.channel_order_json), "template": row.template}


@router.post("/automation/fee-reminders/send", dependencies=[Depends(_P.require_entitlement("email_automation"))])
def send_fee_reminders(
    payload: ReminderSendIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    row = _setting(db, school.id)
    channels = _parse_channels(json.dumps(payload.channels)) if payload.channels else _parse_channels(row.channel_order_json)
    targets = _due_targets(db, school.id, payload.class_name, payload.student_ids)
    if not targets:
        raise HTTPException(status_code=400, detail="No students with pending fee for the selected filter.")
    return _dispatch(db, school, targets, channels, payload.template or row.template or DEFAULT_TEMPLATE)


@router.post("/automation/fee-reminders/preview")
def preview_fee_reminders(
    payload: ReminderSendIn,
    school: School = Depends(get_current_school),
    db: Session = Depends(get_db),
):
    """Free manual mode: rendered messages + one-tap copy / open links (no gateway needed)."""
    row = _setting(db, school.id)
    template = payload.template or row.template or DEFAULT_TEMPLATE
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    school_name = site.brand_name if site and site.brand_name else school.school_name
    subject = f"Fee Due Reminder - {school_name}"

    targets = _due_targets(
        db,
        school.id,
        payload.class_name,
        payload.student_ids,
        include_all=payload.include_all,
    )
    today = date.today()
    sent_today = {
        (l.student_id, l.channel)
        for l in db.query(FeeReminderLog)
        .filter(FeeReminderLog.school_id == school.id)
        .all()
        if l.created_at and l.created_at.date() == today
    }
    items = []
    for t in targets:
        if t["balance"] <= 0:
            body = (
                f"Dear Parent, this is a fee status update for {t['student_name']} "
                f"({t['class_name']}). No fee is pending. Thank you. - {school_name}"
            )
        else:
            body = _render(template, school_name, t)
        items.append(
            {
                "student_id": t["student_id"],
                "admission_no": t["admission_no"],
                "student_name": t["student_name"],
                "class_name": t["class_name"],
                "section": t["section"],
                "parent_name": t["parent_name"],
                "email": t["email"],
                "phone": t["phone"],
                "balance": t["balance"],
                "due_date": t["due_date"],
                "subject": subject,
                "message": body,
                "wa_sent": (t["student_id"], "whatsapp") in sent_today,
                "email_sent": (t["student_id"], "email") in sent_today,
                **_links(t["phone"], t["email"], subject, body),
            }
        )

    wa_block = "\n\n".join(f"{i['student_name']} ({i['phone'] or 'no phone'})\n{i['message']}" for i in items)
    email_list = ", ".join(i["email"] for i in items if i["email"])

    class_groups: dict[str, dict] = {}
    for i in items:
        g = class_groups.setdefault(
            i["class_name"],
            {"class_name": i["class_name"], "students": 0, "with_email": 0, "with_phone": 0, "due": 0},
        )
        g["students"] += 1
        g["with_email"] += 1 if i["email"] else 0
        g["with_phone"] += 1 if i["phone"] else 0
        g["due"] += i["balance"]

    return {
        "ok": True,
        "count": len(items),
        "subject": subject,
        "template": template,
        "school_name": school_name,
        "items": items,
        "classes": sorted(class_groups.values(), key=lambda x: x["class_name"]),
        "copy_all": {
            "whatsapp_text": wa_block,
            "email_recipients": email_list,
            "email_body": items[0]["message"] if items else "",
        },
        "total_due": sum(i["balance"] for i in items),
        "note": "Free manual mode — copy the message or use the one-tap WhatsApp / Email links. No paid gateway needed.",
    }


class ManualLogIn(BaseModel):
    student_ids: List[int]
    channel: str = "whatsapp"  # whatsapp | email | sms
    template: Optional[str] = None


@router.post("/automation/fee-reminders/log-manual")
def log_manual_send(
    payload: ManualLogIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    """Record a manually sent (copy-paste) reminder so the activity log stays accurate."""
    row = _setting(db, school.id)
    template = payload.template or row.template or DEFAULT_TEMPLATE
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    school_name = site.brand_name if site and site.brand_name else school.school_name
    channel = payload.channel if payload.channel in CHANNEL_ORDER else "whatsapp"

    targets = _due_targets(db, school.id, "ALL", payload.student_ids, include_all=True)
    today = date.today()
    already = {
        (l.student_id, l.channel)
        for l in db.query(FeeReminderLog)
        .filter(FeeReminderLog.school_id == school.id)
        .all()
        if l.created_at and l.created_at.date() == today
    }
    saved = 0
    for t in targets:
        if (t["student_id"], channel) in already:
            continue
        body = (
            f"Fee status update for {t['student_name']} ({t['class_name']}). No fee pending."
            if t["balance"] <= 0
            else _render(template, school_name, t)
        )
        db.add(
            FeeReminderLog(
                school_id=school.id,
                student_id=t["student_id"],
                student_name=t["student_name"],
                class_name=t["class_name"],
                channel=channel,
                contact=t["phone"] if channel != "email" else t["email"],
                message=body,
                status="sent",
                mode="manual",
            )
        )
        saved += 1
    db.commit()
    return {"ok": True, "logged": saved, "channel": channel}


# ── Scheduled reminders ─────────────────────────────────────────────────────
@router.get("/automation/schedules")
def list_schedules(
    school: School = Depends(get_current_school),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(FeeReminderSchedule)
        .filter(FeeReminderSchedule.school_id == school.id)
        .order_by(FeeReminderSchedule.id.desc())
        .all()
    )
    return {
        "items": [
            {
                "id": s.id,
                "name": s.name,
                "audience_class": s.audience_class,
                "channels": _parse_channels(s.channels_json),
                "send_time": s.send_time,
                "repeat_mode": s.repeat_mode,
                "run_date": s.run_date,
                "is_active": s.is_active,
                "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
                "last_status": s.last_status or "",
            }
            for s in rows
        ]
    }


@router.post("/automation/schedules", dependencies=[Depends(_P.require_entitlement("email_automation")), Depends(_P.require_entitlement("email_scheduler"))])
def create_schedule(
    payload: ScheduleIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    row = _setting(db, school.id)
    s = FeeReminderSchedule(
        school_id=school.id,
        name=(payload.name or "Fee Due Reminder").strip()[:120],
        audience_class=(payload.audience_class or "ALL").strip()[:50],
        channels_json=json.dumps(_parse_channels(json.dumps(payload.channels)) if payload.channels else _parse_channels(row.channel_order_json)),
        send_time=(payload.send_time or "09:00").strip()[:10],
        repeat_mode=payload.repeat_mode if payload.repeat_mode in ("once", "daily", "weekly", "monthly") else "once",
        run_date=(payload.run_date or "").strip()[:20],
        template=(payload.template or row.template or DEFAULT_TEMPLATE),
        is_active=bool(payload.is_active),
        last_status="scheduled",
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return {"ok": True, "id": s.id}


@router.put("/automation/schedules/{schedule_id}", dependencies=[Depends(_P.require_entitlement("email_automation")), Depends(_P.require_entitlement("email_scheduler"))])
def update_schedule(
    schedule_id: int,
    payload: ScheduleIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    s = (
        db.query(FeeReminderSchedule)
        .filter(FeeReminderSchedule.id == schedule_id, FeeReminderSchedule.school_id == school.id)
        .first()
    )
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")
    s.name = (payload.name or s.name).strip()[:120]
    s.audience_class = (payload.audience_class or "ALL").strip()[:50]
    if payload.channels:
        s.channels_json = json.dumps(_parse_channels(json.dumps(payload.channels)))
    s.send_time = (payload.send_time or s.send_time).strip()[:10]
    s.repeat_mode = payload.repeat_mode if payload.repeat_mode in ("once", "daily", "weekly", "monthly") else s.repeat_mode
    s.run_date = (payload.run_date or "").strip()[:20]
    if payload.template:
        s.template = payload.template
    s.is_active = bool(payload.is_active)
    db.commit()
    return {"ok": True, "id": s.id}


@router.delete("/automation/schedules/{schedule_id}")
def delete_schedule(
    schedule_id: int,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    s = (
        db.query(FeeReminderSchedule)
        .filter(FeeReminderSchedule.id == schedule_id, FeeReminderSchedule.school_id == school.id)
        .first()
    )
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")
    db.delete(s)
    db.commit()
    return {"deleted": True}


@router.post("/automation/schedules/{schedule_id}/run", dependencies=[Depends(_P.require_entitlement("email_automation")), Depends(_P.require_entitlement("email_scheduler"))])
def run_schedule_now(
    schedule_id: int,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    s = (
        db.query(FeeReminderSchedule)
        .filter(FeeReminderSchedule.id == schedule_id, FeeReminderSchedule.school_id == school.id)
        .first()
    )
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")
    targets = _due_targets(db, school.id, s.audience_class or "ALL")
    if not targets:
        s.last_status = "no_due_students"
        s.last_run_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(status_code=400, detail="No students with pending fee for this schedule.")

    result = _dispatch(
        db,
        school,
        targets,
        _parse_channels(s.channels_json),
        s.template or _setting(db, school.id).template,
        mode="scheduled",
        schedule_id=s.id,
    )
    s.last_run_at = datetime.now(timezone.utc)
    s.last_status = f"sent:{result['counts']['sent']} queued:{result['counts']['queued']}"
    db.commit()
    return result
