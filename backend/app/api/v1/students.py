from __future__ import annotations

import csv
import io
import math
from typing import Optional

from app.core.auth import get_current_school
from app.db.database import get_db
from app.api.v1.features import require_feature
from app.models.models import School, SchoolNotice, Student
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(tags=["Students & Notices"], dependencies=[Depends(require_feature("students"))])


class StudentIn(BaseModel):
    student_name: str
    class_name: str
    section: Optional[str] = "A"
    roll_no: Optional[str] = ""
    gender: Optional[str] = "Male"
    dob: Optional[str] = ""
    parent_name: Optional[str] = ""
    phone: Optional[str] = ""
    email: Optional[str] = ""
    address: Optional[str] = ""
    fee_status: Optional[str] = "paid"
    attendance_pct: Optional[int] = 95
    status: Optional[str] = "active"


class NoticeIn(BaseModel):
    title: str
    category: Optional[str] = "General"
    body: Optional[str] = ""
    is_public: bool = True


def _student_out(s: Student) -> dict:
    return {
        "id": s.id,
        "admission_no": s.admission_no,
        "student_name": s.student_name,
        "class_name": s.class_name,
        "section": s.section or "A",
        "roll_no": s.roll_no or "",
        "gender": s.gender or "Male",
        "dob": s.dob or "",
        "parent_name": s.parent_name or "",
        "phone": s.phone or "",
        "email": s.email or "",
        "address": s.address or "",
        "fee_status": s.fee_status or "paid",
        "attendance_pct": s.attendance_pct or 0,
        "status": s.status or "active",
    }


def _notice_out(n: SchoolNotice) -> dict:
    return {
        "id": n.id,
        "title": n.title,
        "category": n.category or "General",
        "body": n.body or "",
        "is_public": n.is_public,
        "created_at": n.created_at.isoformat() if n.created_at else None,
    }


@router.get("/students")
def list_students(
    q: Optional[str] = Query(None),
    fee_status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=5, le=100),
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    rows = (
        db.query(Student)
        .filter(Student.school_id == current.id)
        .order_by(Student.created_at.desc())
        .all()
    )
    summary = {
        "total_students": len(rows),
        "classes_count": len({r.class_name for r in rows}),
        "fee_paid": sum(1 for r in rows if r.fee_status == "paid"),
        "fee_pending": sum(1 for r in rows if r.fee_status in ("pending", "partial")),
        "avg_attendance": round(sum((r.attendance_pct or 0) for r in rows) / len(rows)) if rows else 0,
    }

    filtered = rows
    if fee_status and fee_status != "all":
        filtered = [r for r in filtered if r.fee_status == fee_status]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = [
            r for r in filtered
            if needle in r.student_name.lower()
            or needle in r.admission_no.lower()
            or needle in r.class_name.lower()
            or needle in (r.parent_name or "").lower()
            or needle in (r.phone or "").lower()
        ]

    total = len(filtered)
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size
    return {
        "summary": summary,
        "items": [_student_out(r) for r in filtered[start : start + page_size]],
        "pagination": {"page": safe_page, "page_size": page_size, "total": total, "total_pages": total_pages},
    }


@router.post("/students")
def create_student(
    body: StudentIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    if not body.student_name.strip() or not body.class_name.strip():
        raise HTTPException(status_code=400, detail="Student name and class are required.")
    count = db.query(Student).filter(Student.school_id == current.id).count()
    prefix = "".join(ch for ch in current.school_name.upper() if ch.isalpha())[:4] or "SCH"
    s = Student(
        school_id=current.id,
        admission_no=f"{prefix}-2026-{count + 1:03d}",
        student_name=body.student_name.strip(),
        class_name=body.class_name.strip(),
        section=(body.section or "A").strip(),
        roll_no=(body.roll_no or str(count + 1)).strip(),
        gender=(body.gender or "Male").strip(),
        dob=(body.dob or "").strip(),
        parent_name=(body.parent_name or "").strip(),
        phone=(body.phone or "").strip(),
        email=(body.email or "").strip(),
        address=(body.address or "").strip(),
        fee_status=(body.fee_status or "paid").strip(),
        attendance_pct=max(0, min(100, int(body.attendance_pct or 95))),
        status=(body.status or "active").strip(),
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return _student_out(s)


@router.put("/students/{student_id}")
def update_student(
    student_id: int,
    body: StudentIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    s = db.query(Student).filter(Student.id == student_id, Student.school_id == current.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Student not found.")
    s.student_name = body.student_name.strip()
    s.class_name = body.class_name.strip()
    s.section = (body.section or "A").strip()
    s.roll_no = (body.roll_no or "").strip()
    s.gender = (body.gender or "Male").strip()
    s.dob = (body.dob or "").strip()
    s.parent_name = (body.parent_name or "").strip()
    s.phone = (body.phone or "").strip()
    s.email = (body.email or "").strip()
    s.address = (body.address or "").strip()
    s.fee_status = (body.fee_status or "paid").strip()
    s.attendance_pct = max(0, min(100, int(body.attendance_pct or 95)))
    s.status = (body.status or "active").strip()
    db.commit()
    db.refresh(s)
    return _student_out(s)


@router.delete("/students/{student_id}")
def delete_student(
    student_id: int,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    s = db.query(Student).filter(Student.id == student_id, Student.school_id == current.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Student not found.")
    db.delete(s)
    db.commit()
    return {"deleted": True}


@router.get("/students/export/csv")
def export_students_csv(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    rows = db.query(Student).filter(Student.school_id == current.id).order_by(Student.class_name, Student.student_name).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Admission No", "Student Name", "Class", "Section", "Roll No", "Parent", "Phone", "Fee Status", "Attendance %"])
    for r in rows:
        w.writerow([r.admission_no, r.student_name, r.class_name, r.section, r.roll_no, r.parent_name, r.phone, r.fee_status, r.attendance_pct])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=students_directory.csv"},
    )


# ================= LIVE SCHOOL NOTICES (AUTO-SYNCED TO PUBLIC WEBSITE) =================

@router.get("/notices")
def list_notices(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    rows = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == current.id)
        .order_by(SchoolNotice.created_at.desc())
        .all()
    )
    return {"items": [_notice_out(n) for n in rows]}


@router.post("/notices")
def create_notice(
    body: NoticeIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    if not body.title.strip():
        raise HTTPException(status_code=400, detail="Notice title is required.")
    n = SchoolNotice(
        school_id=current.id,
        title=body.title.strip(),
        category=(body.category or "General").strip(),
        body=(body.body or "").strip(),
        is_public=body.is_public,
    )
    db.add(n)
    db.commit()
    db.refresh(n)
    return _notice_out(n)


@router.delete("/notices/{notice_id}")
def delete_notice(
    notice_id: int,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    n = db.query(SchoolNotice).filter(SchoolNotice.id == notice_id, SchoolNotice.school_id == current.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notice not found.")
    db.delete(n)
    db.commit()
    return {"deleted": True}
