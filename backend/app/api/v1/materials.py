from __future__ import annotations

import json
import smtplib
import uuid
from datetime import date, datetime, timezone
from email.mime.text import MIMEText
from typing import List, Optional
from urllib.parse import quote

from app.core.auth import get_school_actor, require_school_perm
from app.core.config import get_settings, uploads_root
from app.db.database import get_db
from app.models.models import DailyDiaryEntry, School, SchoolStaffMember, SchoolWebsite, Student, StudyMaterial
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(tags=["Study Material & Daily Diary"])

MATERIAL_TYPES = ("notes", "study_material", "homework", "assignment")
CHANNEL_ORDER = ("email", "whatsapp")


def _actor_name(actor: dict) -> str:
    if actor["kind"] == "staff" and actor.get("staff"):
        return actor["staff"].name
    school = actor["school"]
    return school.principal_name or school.school_name


def _channels(raw: Optional[List[str]]) -> List[str]:
    picked = [c for c in (raw or []) if c in CHANNEL_ORDER]
    return picked or ["email", "whatsapp"]


def _school_name(db: Session, school: School) -> str:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    return site.brand_name if site and site.brand_name else school.school_name


def _recipients(db: Session, school_id: int, class_name: str, section: str = "ALL") -> List[Student]:
    q = db.query(Student).filter(Student.school_id == school_id, Student.status == "active")
    if class_name and class_name != "ALL":
        q = q.filter(Student.class_name == class_name)
    if section and section != "ALL":
        q = q.filter(Student.section == section)
    return q.order_by(Student.student_name.asc()).all()


def _send_email(cfg, to_email: str, subject: str, body: str) -> bool:
    if not (cfg.SMTP_HOST and cfg.SMTP_USER and cfg.SMTP_PASS):
        return False
    try:
        msg = MIMEText(body, "plain", "utf-8")
        msg["Subject"] = subject
        msg["From"] = cfg.SMTP_FROM or cfg.SMTP_USER
        msg["To"] = to_email
        with smtplib.SMTP(cfg.SMTP_HOST, cfg.SMTP_PORT, timeout=15) as server:
            server.starttls()
            server.login(cfg.SMTP_USER, cfg.SMTP_PASS)
            server.sendmail(msg["From"], [to_email], msg.as_string())
        return True
    except Exception:
        return False


def _notify(
    db: Session,
    school: School,
    students: List[Student],
    subject: str,
    body: str,
    channels: List[str],
) -> dict:
    cfg = get_settings()
    live_email = bool(cfg.SMTP_HOST and cfg.SMTP_USER and cfg.SMTP_PASS)
    counts = {"sent": 0, "queued": 0, "skipped": 0}
    mailto = []
    for st in students:
        for ch in channels:
            if ch == "email":
                if not st.email:
                    counts["skipped"] += 1
                    continue
                ok = _send_email(cfg, st.email, subject, body)
                counts["sent" if ok else "queued"] += 1
                if not ok:
                    mailto.append(f"mailto:{st.email}?subject={quote(subject)}&body={quote(body)}")
            else:
                if not st.phone:
                    counts["skipped"] += 1
                    continue
                counts["queued"] += 1
    return {
        "test_mode": not live_email,
        "students": len(students),
        "counts": counts,
        "mailto_links": mailto[:10],
        "note": "Email live once SMTP is configured. WhatsApp delivery uses the gateway being connected from Super Admin.",
    }


# ── Study material ─────────────────────────────────────────────────────────
class MaterialIn(BaseModel):
    class_name: str = "ALL"
    section: str = "ALL"
    subject: str = ""
    title: str
    description: str = ""
    material_type: str = "notes"
    file_url: str = ""
    due_date: str = ""
    notify_channels: Optional[List[str]] = None


def _material_out(m: StudyMaterial) -> dict:
    try:
        notify = json.loads(m.notify_result_json or "{}")
    except Exception:
        notify = {}
    return {
        "id": m.id,
        "class_name": m.class_name,
        "section": m.section,
        "subject": m.subject,
        "title": m.title,
        "description": m.description,
        "material_type": m.material_type,
        "file_url": m.file_url,
        "due_date": m.due_date,
        "created_by": m.created_by,
        "notify_channels": _channels(json.loads(m.notify_channels_json or "[]")),
        "notify_result": notify,
        "notified_at": m.notified_at.isoformat() if m.notified_at else None,
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


@router.post("/materials/upload")
async def upload_material_file(
    file: UploadFile = File(...),
    _: dict = Depends(require_school_perm("manage_materials")),
):
    data = await file.read()
    if not data or len(data) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File must be under 15 MB.")
    out_dir = uploads_root() / "study_materials"
    out_dir.mkdir(parents=True, exist_ok=True)
    suffix = ""
    if file.filename and "." in file.filename:
        suffix = "." + file.filename.rsplit(".", 1)[-1].lower()[:8]
    fname = f"material_{uuid.uuid4().hex[:14]}{suffix}"
    (out_dir / fname).write_bytes(data)
    return {"url": f"/uploads/study_materials/{fname}", "filename": file.filename or fname}


@router.get("/materials")
def list_materials(
    class_name: Optional[str] = Query(default=None),
    material_type: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    actor: dict = Depends(get_school_actor),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    qq = db.query(StudyMaterial).filter(StudyMaterial.school_id == school.id)
    if class_name and class_name != "ALL":
        qq = qq.filter(StudyMaterial.class_name == class_name)
    if material_type and material_type != "all":
        qq = qq.filter(StudyMaterial.material_type == material_type)
    rows = qq.order_by(StudyMaterial.id.desc()).all()
    needle = (q or "").strip().lower()
    items = [
        _material_out(m)
        for m in rows
        if not needle
        or needle in f"{m.title} {m.subject} {m.description} {m.class_name}".lower()
    ]
    classes = sorted(
        {r[0] for r in db.query(Student.class_name).filter(Student.school_id == school.id).distinct().all()}
    )
    return {
        "items": items,
        "classes": classes,
        "types": list(MATERIAL_TYPES),
        "stats": {
            "total": len(items),
            "notes": sum(1 for i in items if i["material_type"] == "notes"),
            "homework": sum(1 for i in items if i["material_type"] == "homework"),
            "study_material": sum(1 for i in items if i["material_type"] == "study_material"),
        },
    }


@router.post("/materials")
def create_material(
    body: MaterialIn,
    actor: dict = Depends(require_school_perm("manage_materials")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    title = (body.title or "").strip()[:200]
    if not title:
        raise HTTPException(status_code=400, detail="Title is required.")
    m = StudyMaterial(
        school_id=school.id,
        class_name=(body.class_name or "ALL").strip()[:50],
        section=(body.section or "ALL").strip()[:20],
        subject=(body.subject or "").strip()[:80],
        title=title,
        description=(body.description or "").strip(),
        material_type=body.material_type if body.material_type in MATERIAL_TYPES else "notes",
        file_url=(body.file_url or "").strip()[:300],
        due_date=(body.due_date or "").strip()[:20],
        created_by=_actor_name(actor),
        notify_channels_json=json.dumps(_channels(body.notify_channels)),
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return _material_out(m)


@router.put("/materials/{material_id}")
def update_material(
    material_id: int,
    body: MaterialIn,
    actor: dict = Depends(require_school_perm("manage_materials")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    m = (
        db.query(StudyMaterial)
        .filter(StudyMaterial.id == material_id, StudyMaterial.school_id == school.id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=404, detail="Material not found.")
    if body.title and body.title.strip():
        m.title = body.title.strip()[:200]
    m.class_name = (body.class_name or m.class_name).strip()[:50]
    m.section = (body.section or m.section).strip()[:20]
    m.subject = (body.subject or "").strip()[:80]
    m.description = (body.description or "").strip()
    if body.material_type in MATERIAL_TYPES:
        m.material_type = body.material_type
    m.file_url = (body.file_url or "").strip()[:300]
    m.due_date = (body.due_date or "").strip()[:20]
    if body.notify_channels is not None:
        m.notify_channels_json = json.dumps(_channels(body.notify_channels))
    db.commit()
    db.refresh(m)
    return _material_out(m)


@router.delete("/materials/{material_id}")
def delete_material(
    material_id: int,
    actor: dict = Depends(require_school_perm("manage_materials")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    m = (
        db.query(StudyMaterial)
        .filter(StudyMaterial.id == material_id, StudyMaterial.school_id == school.id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=404, detail="Material not found.")
    db.delete(m)
    db.commit()
    return {"deleted": True, "id": material_id}


@router.post("/materials/{material_id}/notify")
def notify_material(
    material_id: int,
    actor: dict = Depends(require_school_perm("manage_materials")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    m = (
        db.query(StudyMaterial)
        .filter(StudyMaterial.id == material_id, StudyMaterial.school_id == school.id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=404, detail="Material not found.")
    students = _recipients(db, school.id, m.class_name, m.section)
    if not students:
        raise HTTPException(status_code=400, detail="No active students in this class/section.")

    school_name = _school_name(db, school)
    type_label = (m.material_type or "notes").replace("_", " ").title()
    subject = f"{type_label}: {m.title} - {school_name}"
    body = (
        f"Dear Parent,\n\n"
        f"{type_label} for {m.class_name}{' - ' + m.section if m.section not in ('', 'ALL') else ''}"
        f"{(' (' + m.subject + ')') if m.subject else ''} has been uploaded.\n\n"
        f"Title: {m.title}\n"
        f"{('Details: ' + m.description + chr(10)) if m.description else ''}"
        f"{('Due date: ' + m.due_date + chr(10)) if m.due_date else ''}"
        f"{('Attachment: ' + m.file_url + chr(10)) if m.file_url else ''}"
        f"\nPlease check the school dashboard / student diary for details.\n\n"
        f"Regards,\n{school_name}"
    )
    result = _notify(db, school, students, subject, body, _channels(json.loads(m.notify_channels_json or "[]")))
    m.notify_result_json = json.dumps(result)
    m.notified_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, **result}


# ── Daily diary ────────────────────────────────────────────────────────────
class DiaryIn(BaseModel):
    date: str = ""
    class_name: str
    section: str = "ALL"
    subject: str = ""
    homework: str = ""
    class_notes: str = ""
    notify_channels: Optional[List[str]] = None


def _diary_out(d: DailyDiaryEntry) -> dict:
    try:
        result = json.loads(d.notify_result_json or "{}")
    except Exception:
        result = {}
    return {
        "id": d.id,
        "date": d.date,
        "class_name": d.class_name,
        "section": d.section,
        "subject": d.subject,
        "homework": d.homework,
        "class_notes": d.class_notes,
        "created_by": d.created_by,
        "notify_channels": _channels(json.loads(d.notify_channels_json or "[]")),
        "notify_result": result,
        "sent_at": d.sent_at.isoformat() if d.sent_at else None,
        "created_at": d.created_at.isoformat() if d.created_at else None,
    }


@router.get("/diary")
def list_diary(
    entry_date: Optional[str] = Query(default=None, alias="date"),
    class_name: Optional[str] = Query(default=None),
    actor: dict = Depends(get_school_actor),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    target = (entry_date or date.today().isoformat()).strip()
    q = db.query(DailyDiaryEntry).filter(DailyDiaryEntry.school_id == school.id, DailyDiaryEntry.date == target)
    if class_name and class_name != "ALL":
        q = q.filter(DailyDiaryEntry.class_name == class_name)
    rows = q.order_by(DailyDiaryEntry.id.desc()).all()
    classes = sorted(
        {r[0] for r in db.query(Student.class_name).filter(Student.school_id == school.id).distinct().all()}
    )
    today_all = (
        db.query(DailyDiaryEntry)
        .filter(DailyDiaryEntry.school_id == school.id, DailyDiaryEntry.date == target)
        .all()
    )
    return {
        "date": target,
        "items": [_diary_out(d) for d in rows],
        "classes": classes,
        "stats": {
            "entries": len(today_all),
            "sent": sum(1 for d in today_all if d.sent_at),
            "pending": sum(1 for d in today_all if not d.sent_at),
        },
    }


@router.post("/diary")
def create_diary(
    body: DiaryIn,
    actor: dict = Depends(require_school_perm("manage_diary")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    if not (body.homework or "").strip() and not (body.class_notes or "").strip():
        raise HTTPException(status_code=400, detail="Add homework or class notes.")
    d = DailyDiaryEntry(
        school_id=school.id,
        date=(body.date or date.today().isoformat()).strip()[:20],
        class_name=(body.class_name or "").strip()[:50],
        section=(body.section or "ALL").strip()[:20],
        subject=(body.subject or "").strip()[:80],
        homework=(body.homework or "").strip(),
        class_notes=(body.class_notes or "").strip(),
        created_by=_actor_name(actor),
        notify_channels_json=json.dumps(_channels(body.notify_channels)),
    )
    db.add(d)
    db.commit()
    db.refresh(d)
    return _diary_out(d)


@router.put("/diary/{entry_id}")
def update_diary(
    entry_id: int,
    body: DiaryIn,
    actor: dict = Depends(require_school_perm("manage_diary")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    d = (
        db.query(DailyDiaryEntry)
        .filter(DailyDiaryEntry.id == entry_id, DailyDiaryEntry.school_id == school.id)
        .first()
    )
    if not d:
        raise HTTPException(status_code=404, detail="Diary entry not found.")
    if body.date:
        d.date = body.date.strip()[:20]
    d.class_name = (body.class_name or d.class_name).strip()[:50]
    d.section = (body.section or d.section).strip()[:20]
    d.subject = (body.subject or "").strip()[:80]
    d.homework = (body.homework or "").strip()
    d.class_notes = (body.class_notes or "").strip()
    if body.notify_channels is not None:
        d.notify_channels_json = json.dumps(_channels(body.notify_channels))
    db.commit()
    db.refresh(d)
    return _diary_out(d)


@router.delete("/diary/{entry_id}")
def delete_diary(
    entry_id: int,
    actor: dict = Depends(require_school_perm("manage_diary")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    d = (
        db.query(DailyDiaryEntry)
        .filter(DailyDiaryEntry.id == entry_id, DailyDiaryEntry.school_id == school.id)
        .first()
    )
    if not d:
        raise HTTPException(status_code=404, detail="Diary entry not found.")
    db.delete(d)
    db.commit()
    return {"deleted": True, "id": entry_id}


def _diary_digest(school_name: str, entries: List[DailyDiaryEntry], target: str) -> str:
    lines = [f"Daily Diary - {target}", f"{school_name}", ""]
    for d in entries:
        lines.append(f"Class {d.class_name}{' - ' + d.section if d.section not in ('', 'ALL') else ''}"
                     f"{(' | ' + d.subject) if d.subject else ''}")
        if d.homework:
            lines.append(f"  Homework: {d.homework}")
        if d.class_notes:
            lines.append(f"  Class Notes: {d.class_notes}")
        lines.append("")
    lines.append("Regards,")
    lines.append(school_name)
    return "\n".join(lines)


@router.post("/diary/{entry_id}/send")
def send_diary_entry(
    entry_id: int,
    actor: dict = Depends(require_school_perm("manage_diary")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    d = (
        db.query(DailyDiaryEntry)
        .filter(DailyDiaryEntry.id == entry_id, DailyDiaryEntry.school_id == school.id)
        .first()
    )
    if not d:
        raise HTTPException(status_code=404, detail="Diary entry not found.")
    students = _recipients(db, school.id, d.class_name, d.section)
    if not students:
        raise HTTPException(status_code=400, detail="No active students in this class/section.")
    school_name = _school_name(db, school)
    body = _diary_digest(school_name, [d], d.date)
    result = _notify(db, school, students, f"Daily Diary {d.date} - {school_name}", body,
                     _channels(json.loads(d.notify_channels_json or "[]")))
    d.notify_result_json = json.dumps(result)
    d.sent_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, **result}


@router.post("/diary/send-daily")
def send_daily_digest(
    entry_date: Optional[str] = Query(default=None, alias="date"),
    actor: dict = Depends(require_school_perm("manage_diary")),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    target = (entry_date or date.today().isoformat()).strip()
    entries = (
        db.query(DailyDiaryEntry)
        .filter(DailyDiaryEntry.school_id == school.id, DailyDiaryEntry.date == target)
        .all()
    )
    if not entries:
        raise HTTPException(status_code=400, detail="No diary entries for this date.")
    school_name = _school_name(db, school)
    totals = {"sent": 0, "queued": 0, "skipped": 0, "students": 0}
    for class_name in sorted({e.class_name for e in entries}):
        class_entries = [e for e in entries if e.class_name == class_name]
        for section in sorted({e.section for e in class_entries}):
            sec_entries = [e for e in class_entries if e.section == section]
            students = _recipients(db, school.id, class_name, section)
            if not students:
                continue
            body = _diary_digest(school_name, sec_entries, target)
            result = _notify(db, school, students, f"Daily Diary {target} - {school_name}", body, ["email", "whatsapp"])
            totals["sent"] += result["counts"]["sent"]
            totals["queued"] += result["counts"]["queued"]
            totals["skipped"] += result["counts"]["skipped"]
            totals["students"] += result["students"]
            for e in sec_entries:
                e.notify_result_json = json.dumps(result)
                e.sent_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, "date": target, "entries": len(entries), "counts": totals, "students": totals["students"]}


@router.get("/diary/staff")
def diary_staff_directory(
    actor: dict = Depends(get_school_actor),
    db: Session = Depends(get_db),
):
    school = actor["school"]
    rows = (
        db.query(SchoolStaffMember)
        .filter(SchoolStaffMember.school_id == school.id, SchoolStaffMember.is_active.is_(True))
        .all()
    )
    return {"items": [{"id": r.id, "name": r.name, "role_label": r.role_label, "subject": r.subject} for r in rows]}
