"""Super Admin campaign centre: email clients, their customers, or a follow-up
triggered by data arriving (new enquiry / admission / demo request).

Everything here is platform-scoped and gated by `manage_automation`; tenant
routes stay in `automation.py`. Delivery uses the one platform mailer so the
dashboard SMTP row wins over `.env`.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.auth import require_admin_perm
from app.core.mailer import Mailer, MailMessage, current_settings, is_configured, wrap_html
from app.db.database import get_db
from app.models.models import (
    AdmissionApplication,
    AutomationCampaign,
    AutomationCampaignSend,
    PlatformAlertSetting,
    SaasDemoEnquiry,
    School,
    SchoolStaffMember,
    SchoolWebsite,
    Student,
    WebsiteInquiry,
)
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter()

AUDIENCES = {
    "platform": "Platform team",
    "clients": "Client owners",
    "customers": "Client customers",
}
CUSTOMER_SOURCES = {
    "all": "All customer records",
    "inquiries": "Website enquiries",
    "applicants": "Admission applicants",
    "students": "Enrolled students / parents",
    "prospects": "Platform demo requests",
}
ALERT_EVENTS = {
    "new_enquiry": "New website enquiry",
    "new_admission": "New admission application",
    "new_demo_request": "New platform demo request",
    "new_client": "New client signup",
}
MERGE_TAGS = ("{name}", "{brand}", "{email}", "{category}", "{school}")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class CampaignIn(BaseModel):
    audience: str = "clients"
    school_id: Optional[int] = None
    source: str = "all"
    trigger: str = "manual"
    name: str = ""
    subject: str = ""
    body: str = ""
    scheduled_at: Optional[str] = None  # ISO timestamp; blank + send_now = immediate
    send_now: bool = False


class AlertIn(BaseModel):
    event: str
    is_enabled: Optional[bool] = None
    to_emails: Optional[str] = None
    subject: Optional[str] = None
    body: Optional[str] = None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _actor_label(actor: dict) -> str:
    school = actor.get("school")
    member = actor.get("member")
    if school is not None:
        return (getattr(school, "school_name", "") or getattr(school, "email", "") or "Super Admin")[:160]
    if member is not None:
        return (getattr(member, "name", "") or getattr(member, "email", "") or "Platform Team")[:160]
    return "Super Admin"


def _add(rows: List[dict], email: str, name: str = "", school_id: Optional[int] = None, brand: str = ""):
    norm = (email or "").strip().lower()
    if not norm or not EMAIL_RE.match(norm):
        return
    if any(r["email_norm"] == norm for r in rows):
        return
    rows.append(
        {
            "email": (email or "").strip()[:160],
            "email_norm": norm,
            "name": (name or "")[:140],
            "school_id": school_id,
            "brand": (brand or "")[:140],
        }
    )


def resolve_recipients(
    db: Session,
    audience: str,
    school_id: Optional[int] = None,
    source: str = "all",
) -> List[dict]:
    """Every address a campaign can reach, de-duplicated by lower-cased email."""
    rows: List[dict] = []
    audience = (audience or "clients").strip().lower()
    source = (source or "all").strip().lower()

    if audience == "platform":
        for s in db.query(School).filter(School.role == "super_admin").all():
            _add(rows, s.email, s.school_name)
        for m in db.query(SchoolStaffMember).filter(SchoolStaffMember.is_active.is_(True)).all():
            if getattr(m, "created_by", "") == "super_admin":
                _add(rows, m.email, m.name)
        return rows

    if audience == "clients":
        q = db.query(School).filter(School.role != "super_admin")
        if school_id:
            q = q.filter(School.id == school_id)
        for s in q.order_by(School.school_name.asc()).all():
            _add(rows, s.email, s.school_name, s.id, s.school_name)
        return rows

    # customers
    brands: Dict[int, str] = {}
    for row, school in (
        db.query(SchoolWebsite, School).join(School, School.id == SchoolWebsite.school_id).all()
    ):
        brands[school.id] = row.brand_name or school.school_name or ""

    def scoped(q, column):
        return q.filter(column == school_id) if school_id else q

    if source in ("all", "inquiries"):
        for r in scoped(db.query(WebsiteInquiry), WebsiteInquiry.school_id).all():
            _add(rows, r.email, r.name, r.school_id, brands.get(r.school_id, ""))
    if source in ("all", "applicants"):
        for r in scoped(db.query(AdmissionApplication), AdmissionApplication.school_id).all():
            _add(rows, r.email, r.parent_name or r.student_name, r.school_id, brands.get(r.school_id, ""))
    if source in ("all", "students"):
        for r in scoped(db.query(Student), Student.school_id).all():
            _add(rows, r.email, r.parent_name or r.student_name, r.school_id, brands.get(r.school_id, ""))
    if source in ("all", "prospects") and not school_id:
        for r in db.query(SaasDemoEnquiry).all():
            _add(rows, r.email, r.name, None, r.school_name or "")
    return rows


def _render(text: str, row: dict, fallback_brand: str = "SmartWeb") -> str:
    brand = row.get("brand") or fallback_brand
    values = {
        "{name}": row.get("name") or "there",
        "{brand}": brand,
        "{email}": row.get("email") or "",
        "{school}": row.get("brand") or row.get("name") or "",
        "{category}": "",
    }
    out = text or ""
    for key, value in values.items():
        out = out.replace(key, str(value))
    return out


def send_campaign(db: Session, campaign: AutomationCampaign) -> Dict[str, Any]:
    """Deliver one campaign to its resolved audience. Idempotent per address."""
    recipients = resolve_recipients(db, campaign.audience, campaign.school_id)
    campaign.status = "sending"
    campaign.recipients = len(recipients)
    db.commit()

    cfg = current_settings()
    live = is_configured(cfg)
    already = {
        row.email_norm
        for row in db.query(AutomationCampaignSend)
        .filter(AutomationCampaignSend.campaign_id == campaign.id)
        .all()
    }
    pending = [r for r in recipients if r["email_norm"] not in already]
    messages = []
    for row in pending:
        subject = _render(campaign.subject or campaign.name, row)
        text = _render(campaign.body, row)
        messages.append(
            MailMessage(
                to=row["email_norm"],
                subject=subject[:200],
                text=text,
                html=wrap_html(
                    title=subject,
                    paragraphs=[p for p in (text or "").split("\n\n") if p.strip()],
                    brand_name="SmartWeb",
                    footer_note="Sent by the SmartWeb platform team",
                ),
                from_name="SmartWeb",
                reply_to=(getattr(cfg, "SMTP_FROM", "") or ""),
            )
        )

    results = Mailer(cfg=cfg).send_batch(messages) if messages else []
    by_email = {r.to: r for r in results}
    delivered = failed = 0
    for row in pending:
        res = by_email.get(row["email_norm"])
        status = "skipped" if res is None else res.status
        if status == "sent":
            delivered += 1
        elif status in ("failed", "skipped"):
            failed += 1
        db.add(
            AutomationCampaignSend(
                campaign_id=campaign.id,
                school_id=row.get("school_id"),
                name=row.get("name") or "",
                email=row["email"],
                email_norm=row["email_norm"],
                status=status,
                detail=(getattr(res, "detail", "") or "")[:300],
            )
        )
    campaign.delivered = (campaign.delivered or 0) + delivered
    campaign.failed = (campaign.failed or 0) + failed
    campaign.status = "sent" if delivered else ("failed" if failed else "sent")
    campaign.sent_at = _now()
    db.commit()
    return {
        "ok": True,
        "campaign_id": campaign.id,
        "recipients": len(pending),
        "delivered": delivered,
        "failed": failed,
        "test_mode": not live,
        "status": campaign.status,
    }


def _campaign_out(row: AutomationCampaign) -> dict:
    return {
        "id": row.id,
        "audience": row.audience,
        "school_id": row.school_id,
        "trigger": row.trigger,
        "name": row.name or "",
        "subject": row.subject or "",
        "body": row.body or "",
        "status": row.status or "draft",
        "scheduled_at": row.scheduled_at.isoformat() if row.scheduled_at else None,
        "sent_at": row.sent_at.isoformat() if row.sent_at else None,
        "recipients": int(row.recipients or 0),
        "delivered": int(row.delivered or 0),
        "failed": int(row.failed or 0),
        "created_by": row.created_by or "",
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


# ── Audience ────────────────────────────────────────────────────────────────


@router.get("/admin/automation/audience")
def automation_audience(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    platform = resolve_recipients(db, "platform")
    clients = resolve_recipients(db, "clients")
    customers = resolve_recipients(db, "customers", None, "all")
    inquiries = resolve_recipients(db, "customers", None, "inquiries")
    applicants = resolve_recipients(db, "customers", None, "applicants")
    students = resolve_recipients(db, "customers", None, "students")
    prospects = resolve_recipients(db, "customers", None, "prospects")
    return {
        "audiences": [
            {"id": "clients", "label": AUDIENCES["clients"], "count": len(clients)},
            {"id": "customers", "label": AUDIENCES["customers"], "count": len(customers)},
            {"id": "platform", "label": AUDIENCES["platform"], "count": len(platform)},
        ],
        "customer_sources": [
            {"id": "all", "label": CUSTOMER_SOURCES["all"], "count": len(customers)},
            {"id": "inquiries", "label": CUSTOMER_SOURCES["inquiries"], "count": len(inquiries)},
            {"id": "applicants", "label": CUSTOMER_SOURCES["applicants"], "count": len(applicants)},
            {"id": "students", "label": CUSTOMER_SOURCES["students"], "count": len(students)},
            {"id": "prospects", "label": CUSTOMER_SOURCES["prospects"], "count": len(prospects)},
        ],
        "clients": [
            {"school_id": r["school_id"], "school_name": r["name"] or r["email"], "email": r["email"]}
            for r in clients
        ],
        "merge_tags": list(MERGE_TAGS),
        "email_ready": is_configured(),
    }


# ── Campaigns ───────────────────────────────────────────────────────────────


@router.get("/admin/automation/campaigns")
def list_campaigns(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    rows = db.query(AutomationCampaign).order_by(AutomationCampaign.id.desc()).limit(100).all()
    items = [_campaign_out(r) for r in rows]
    return {
        "items": items,
        "stats": {
            "total": len(items),
            "sent": sum(1 for i in items if i["status"] == "sent"),
            "scheduled": sum(1 for i in items if i["status"] == "scheduled"),
            "delivered": sum(i["delivered"] for i in items),
        },
    }


@router.get("/admin/automation/campaigns/{campaign_id}")
def get_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    row = db.query(AutomationCampaign).filter(AutomationCampaign.id == campaign_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    sends = (
        db.query(AutomationCampaignSend)
        .filter(AutomationCampaignSend.campaign_id == row.id)
        .order_by(AutomationCampaignSend.id.desc())
        .limit(200)
        .all()
    )
    return {
        "campaign": _campaign_out(row),
        "sends": [
            {
                "id": s.id,
                "name": s.name or "",
                "email": s.email or "",
                "status": s.status or "",
                "detail": s.detail or "",
                "sent_at": s.sent_at.isoformat() if s.sent_at else None,
            }
            for s in sends
        ],
    }


@router.post("/admin/automation/campaigns")
def create_campaign(
    body: CampaignIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_automation")),
):
    audience = (body.audience or "clients").strip().lower()
    if audience not in AUDIENCES:
        raise HTTPException(status_code=400, detail="Unknown audience.")
    if not (body.subject or "").strip() or not (body.body or "").strip():
        raise HTTPException(status_code=400, detail="Subject and message are required.")
    if audience == "customers" and body.source not in CUSTOMER_SOURCES:
        raise HTTPException(status_code=400, detail="Unknown customer source.")

    scheduled = None
    if (body.scheduled_at or "").strip():
        try:
            scheduled = datetime.fromisoformat(body.scheduled_at.replace("Z", "+00:00"))
        except ValueError:
            raise HTTPException(status_code=400, detail="Scheduled time must be an ISO timestamp.")
        if scheduled.tzinfo is None:
            scheduled = scheduled.replace(tzinfo=timezone.utc)

    row = AutomationCampaign(
        audience=audience,
        school_id=body.school_id or None,
        trigger=(body.trigger or "manual")[:40],
        name=(body.name or body.subject or "Campaign")[:140],
        subject=body.subject.strip()[:200],
        body=body.body,
        status="scheduled" if scheduled else "draft",
        scheduled_at=scheduled,
        created_by=_actor_label(actor),
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    if body.send_now and not scheduled:
        result = send_campaign(db, row)
        return {**result, "campaign": _campaign_out(row)}
    return {"ok": True, "campaign": _campaign_out(row)}


@router.post("/admin/automation/campaigns/{campaign_id}/send")
def send_campaign_now(
    campaign_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    row = db.query(AutomationCampaign).filter(AutomationCampaign.id == campaign_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if row.status in ("sent", "sending"):
        raise HTTPException(status_code=400, detail="This campaign was already sent.")
    return send_campaign(db, row)


@router.post("/admin/automation/campaigns/{campaign_id}/cancel")
def cancel_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    row = db.query(AutomationCampaign).filter(AutomationCampaign.id == campaign_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    if row.status == "sent":
        raise HTTPException(status_code=400, detail="Sent campaigns cannot be cancelled.")
    row.status = "cancelled"
    db.commit()
    return {"ok": True, "campaign": _campaign_out(row)}


# ── Data-receipt alerts ─────────────────────────────────────────────────────


@router.get("/admin/automation/alerts")
def list_alerts(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    rows = {r.event: r for r in db.query(PlatformAlertSetting).all()}
    platform_emails = ", ".join(r["email"] for r in resolve_recipients(db, "platform"))
    return {
        "events": [
            {
                "event": key,
                "label": label,
                "is_enabled": bool(rows[key].is_enabled) if key in rows else True,
                "to_emails": (rows[key].to_emails if key in rows else "") or "",
                "subject": (rows[key].subject if key in rows else "") or "",
                "body": (rows[key].body if key in rows else "") or "",
            }
            for key, label in ALERT_EVENTS.items()
        ],
        "default_recipients": platform_emails,
    }


@router.put("/admin/automation/alerts")
def save_alert(
    body: AlertIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_automation")),
):
    if body.event not in ALERT_EVENTS:
        raise HTTPException(status_code=400, detail="Unknown alert event.")
    row = db.query(PlatformAlertSetting).filter(PlatformAlertSetting.event == body.event).first()
    if row is None:
        row = PlatformAlertSetting(event=body.event, is_enabled=True)
        db.add(row)
    if body.is_enabled is not None:
        row.is_enabled = bool(body.is_enabled)
    if body.to_emails is not None:
        row.to_emails = (body.to_emails or "").strip()[:400]
    if body.subject is not None:
        row.subject = (body.subject or "").strip()[:200]
    if body.body is not None:
        row.body = body.body or ""
    db.commit()
    return {"ok": True, "event": row.event, "is_enabled": bool(row.is_enabled)}
