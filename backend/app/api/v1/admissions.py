from __future__ import annotations

import csv
import io
import json
import math
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from app.api.v1.features import require_feature
from app.core.auth import get_current_school, require_school_perm_school
from app.db.database import get_db
from app.models.models import AdmissionApplication, FeeConfiguration, FeePayment, School, SchoolWebsite, Student
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(prefix="/admissions", tags=["Admissions"], dependencies=[Depends(require_feature("admissions"))])

ALLOWED_STATUSES = {"new", "reviewed", "test_scheduled", "approved", "enrolled", "rejected"}

DEFAULT_INSTALMENT_SLABS = [
    ("1st Instalment (1 Apr–30 Jul)", "2026-07-30"),
    ("2nd Instalment (1 Aug–30 Nov)", "2026-11-30"),
    ("3rd Instalment (1 Dec–31 Mar)", "2027-03-31"),
]


class AdmissionCreateIn(BaseModel):
    student_name: str
    dob: Optional[str] = ""
    gender: Optional[str] = "Male"
    applying_class: str
    academic_session: Optional[str] = "2026–27"
    parent_name: str
    phone: str
    email: Optional[str] = ""
    address: Optional[str] = ""
    previous_school: Optional[str] = ""
    source: Optional[str] = "walk_in"
    notes: Optional[str] = ""


class AdmissionUpdateIn(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None
    applying_class: Optional[str] = None


class EnrollIn(BaseModel):
    section: Optional[str] = "A"
    roll_no: Optional[str] = ""
    fee_status: Optional[str] = "pending"


class InstalmentItemIn(BaseModel):
    duration: str
    due_date: Optional[str] = "2026-07-30"
    fee: int = 0
    paid: int = 0


class OfficialAdmissionFormIn(BaseModel):
    application_id: Optional[int] = None
    registration_no: Optional[str] = ""
    admission_date: Optional[str] = ""
    academic_session: Optional[str] = "2026–27"
    photo_url: Optional[str] = ""
    # Student Details
    student_name: str
    gender: Optional[str] = "Male"
    dob: Optional[str] = ""
    applying_class: str
    section: Optional[str] = "A"
    aadhar_no: Optional[str] = ""
    address: Optional[str] = ""
    previous_school: Optional[str] = ""
    # Parent Details
    father_name: str
    mother_name: Optional[str] = ""
    father_occupation: Optional[str] = ""
    phone: str
    email: Optional[str] = ""
    # Fee Details
    tuition_fee: int = 0
    practical_fee: int = 0
    development_fee: int = 0
    bus_distance: Optional[str] = "No Bus"
    bus_fee: int = 0
    instalments: Optional[List[InstalmentItemIn]] = None
    payment_mode: Optional[str] = "Cash"
    admission_mode: Optional[str] = "offline"  # offline | online
    status: Optional[str] = None
    notes: Optional[str] = ""
    enroll_now: bool = True


class BulkDeleteIn(BaseModel):
    ids: List[int]
    delete_students: bool = False


def _parse_form_data(raw: Optional[str]) -> dict:
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _adm_out(a: AdmissionApplication) -> dict:
    fd = _parse_form_data(getattr(a, "form_data_json", "{}"))
    total_fee = int(fd.get("total_fee") or 0)
    total_paid = int(fd.get("total_paid") or 0)
    total_due = max(0, int(fd.get("total_due") if "total_due" in fd else (total_fee - total_paid)))
    return {
        "id": a.id,
        "application_no": a.application_no,
        "registration_no": fd.get("registration_no") or "",
        "student_name": a.student_name,
        "dob": a.dob or "",
        "gender": a.gender or "Male",
        "applying_class": a.applying_class,
        "section": fd.get("section") or "A",
        "academic_session": a.academic_session or "2026–27",
        "parent_name": a.parent_name,
        "mother_name": fd.get("mother_name") or "",
        "father_occupation": fd.get("father_occupation") or "",
        "phone": a.phone,
        "email": a.email or "",
        "address": a.address or "",
        "aadhar_no": fd.get("aadhar_no") or "",
        "photo_url": fd.get("photo_url") or "",
        "previous_school": a.previous_school or "",
        "source": a.source or "school_website",
        "status": a.status or "new",
        "notes": a.notes or "",
        "total_fee": total_fee,
        "total_paid": total_paid,
        "total_due": total_due,
        "form_data": fd,
        "enrolled_student_id": a.enrolled_student_id,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def _save_official_form(
    body: OfficialAdmissionFormIn,
    db: Session,
    current: School,
    force_app_id: Optional[int] = None,
) -> dict:
    if not body.student_name.strip() or not body.father_name.strip() or not body.phone.strip():
        raise HTTPException(status_code=400, detail="Student name, Father's name, and Parent Mobile No. are required.")

    tuition = max(0, int(body.tuition_fee or 0))
    practical = max(0, int(body.practical_fee or 0))
    dev = max(0, int(body.development_fee or 0))
    bus = max(0, int(body.bus_fee or 0))
    total_fee = tuition + practical + dev + bus

    instalments_out = []
    if body.instalments and len(body.instalments) > 0:
        for idx, item in enumerate(body.instalments):
            fee_val = max(0, int(item.fee or 0))
            paid_val = min(fee_val, max(0, int(item.paid or 0)))
            instalments_out.append({
                "duration": item.duration,
                "due_date": item.due_date or DEFAULT_INSTALMENT_SLABS[min(idx, 2)][1],
                "fee": fee_val,
                "paid": paid_val,
                "due": max(0, fee_val - paid_val),
            })
        total_fee = sum(x["fee"] for x in instalments_out)
    else:
        base_inst = total_fee // 3
        rem = total_fee - base_inst * 3
        for idx, (dur, ddate) in enumerate(DEFAULT_INSTALMENT_SLABS):
            fee_val = base_inst + (rem if idx == 0 else 0)
            instalments_out.append({
                "duration": dur,
                "due_date": ddate,
                "fee": fee_val,
                "paid": 0,
                "due": fee_val,
            })

    total_paid = sum(x["paid"] for x in instalments_out)
    total_due = max(0, total_fee - total_paid)

    target_id = force_app_id or body.application_id
    row = None
    if target_id:
        row = (
            db.query(AdmissionApplication)
            .filter(AdmissionApplication.id == target_id, AdmissionApplication.school_id == current.id)
            .first()
        )
        if force_app_id and not row:
            raise HTTPException(status_code=404, detail="Admission record not found.")

    adm_count = db.query(AdmissionApplication).filter(AdmissionApplication.school_id == current.id).count()
    existing_fd = _parse_form_data(row.form_data_json) if row else {}
    reg_no = (body.registration_no or "").strip() or existing_fd.get("registration_no") or str(adm_count + 1)
    adm_date = (body.admission_date or "").strip() or existing_fd.get("admission_date") or datetime.now(timezone.utc).strftime("%d %b %Y")

    form_payload = {
        "registration_no": reg_no,
        "admission_date": adm_date,
        "academic_session": (body.academic_session or "2026–27").strip(),
        "photo_url": (body.photo_url or "").strip(),
        "student_name": body.student_name.strip(),
        "gender": (body.gender or "Male").strip(),
        "dob": (body.dob or "").strip(),
        "applying_class": body.applying_class.strip(),
        "section": (body.section or "A").strip()[:10],
        "aadhar_no": (body.aadhar_no or "").strip(),
        "address": (body.address or "").strip(),
        "previous_school": (body.previous_school or "").strip(),
        "father_name": body.father_name.strip(),
        "mother_name": (body.mother_name or "").strip(),
        "father_occupation": (body.father_occupation or "").strip(),
        "phone": body.phone.strip(),
        "email": (body.email or "").strip(),
        "tuition_fee": tuition,
        "practical_fee": practical,
        "development_fee": dev,
        "bus_distance": (body.bus_distance or "No Bus").strip(),
        "bus_fee": bus,
        "instalments": instalments_out,
        "total_fee": total_fee,
        "total_paid": total_paid,
        "total_due": total_due,
        "payment_mode": (body.payment_mode or "Cash").strip(),
        "notes": (body.notes or "").strip(),
    }

    computed_notes = (body.notes or "").strip() or f"Reg No. {reg_no} · Fee ₹{total_fee:,} (Paid ₹{total_paid:,})"

    if row:
        row.student_name = body.student_name.strip()
        row.dob = (body.dob or "").strip()
        row.gender = (body.gender or "Male").strip()
        row.applying_class = body.applying_class.strip()
        row.academic_session = (body.academic_session or "2026–27").strip()
        row.parent_name = body.father_name.strip()
        row.phone = body.phone.strip()
        row.email = (body.email or "").strip()
        row.address = (body.address or "").strip()
        row.previous_school = (body.previous_school or "").strip()
        row.notes = computed_notes
        if body.status and body.status in ALLOWED_STATUSES:
            row.status = body.status
        row.form_data_json = json.dumps(form_payload, ensure_ascii=False)
    else:
        initial_status = (
            body.status if (body.status in ALLOWED_STATUSES)
            else ("enrolled" if body.enroll_now else "approved")
        )
        app_no = f"REG-{reg_no}-{uuid.uuid4().hex[:4].upper()}"
        row = AdmissionApplication(
            school_id=current.id,
            application_no=app_no,
            student_name=body.student_name.strip(),
            dob=(body.dob or "").strip(),
            gender=(body.gender or "Male").strip(),
            applying_class=body.applying_class.strip(),
            academic_session=(body.academic_session or "2026–27").strip(),
            parent_name=body.father_name.strip(),
            phone=body.phone.strip(),
            email=(body.email or "").strip(),
            address=(body.address or "").strip(),
            previous_school=(body.previous_school or "").strip(),
            source="school_website" if body.admission_mode == "online" else "walk_in",
            status=initial_status,
            notes=computed_notes,
            form_data_json=json.dumps(form_payload, ensure_ascii=False),
        )
        db.add(row)
        db.flush()

    student_id = row.enrolled_student_id
    admission_no = ""
    should_sync_student = body.enroll_now or bool(student_id)

    if should_sync_student:
        fee_status = "paid" if (total_fee > 0 and total_due == 0) else ("partial" if total_paid > 0 else "pending")
        stu = None
        if student_id:
            stu = db.query(Student).filter(Student.id == student_id, Student.school_id == current.id).first()

        if stu:
            stu.student_name = body.student_name.strip()
            stu.class_name = body.applying_class.strip()
            stu.section = (body.section or "A").strip()[:10]
            stu.gender = (body.gender or "Male").strip()
            stu.dob = (body.dob or "").strip()
            stu.parent_name = body.father_name.strip()
            stu.phone = body.phone.strip()
            stu.email = (body.email or "").strip()
            stu.address = (body.address or "").strip()
            stu.fee_status = fee_status
            admission_no = stu.admission_no
        elif body.enroll_now:
            count = db.query(Student).filter(Student.school_id == current.id).count()
            prefix = "".join(ch for ch in current.school_name.upper() if ch.isalpha())[:4] or "SCH"
            admission_no = f"{prefix}-2026-{count + 1:03d}"
            stu = Student(
                school_id=current.id,
                admission_no=admission_no,
                student_name=body.student_name.strip(),
                class_name=body.applying_class.strip(),
                section=(body.section or "A").strip()[:10],
                roll_no=str(count + 1),
                gender=(body.gender or "Male").strip(),
                dob=(body.dob or "").strip(),
                parent_name=body.father_name.strip(),
                phone=body.phone.strip(),
                email=(body.email or "").strip(),
                address=(body.address or "").strip(),
                fee_status=fee_status,
                attendance_pct=100,
                status="active",
            )
            db.add(stu)
            db.flush()
            student_id = stu.id
            row.enrolled_student_id = stu.id
            row.status = "enrolled"

        # Sync Instalment rows in FeePayment ledger cleanly on both Create & Update
        if stu:
            existing_fees = (
                db.query(FeePayment)
                .filter(FeePayment.school_id == current.id, FeePayment.student_id == stu.id)
                .all()
            )
            fee_by_term = {f.term_name: f for f in existing_fees}
            for idx, inst in enumerate(instalments_out):
                if inst["fee"] <= 0:
                    continue
                inst_status = "paid" if inst["paid"] >= inst["fee"] else ("partial" if inst["paid"] > 0 else "pending")
                existing_fp = fee_by_term.get(inst["duration"])
                if existing_fp:
                    existing_fp.amount_due = inst["fee"]
                    existing_fp.amount_paid = inst["paid"]
                    existing_fp.status = inst_status
                    existing_fp.due_date = inst["due_date"]
                    if inst["paid"] > 0:
                        existing_fp.payment_mode = body.payment_mode or existing_fp.payment_mode or "Cash"
                        if not existing_fp.receipt_no:
                            existing_fp.receipt_no = f"RCP-{reg_no}-{idx + 1}"
                        if not existing_fp.paid_at:
                            existing_fp.paid_at = datetime.now(timezone.utc)
                else:
                    db.add(
                        FeePayment(
                            school_id=current.id,
                            student_id=stu.id,
                            term_name=inst["duration"],
                            amount_due=inst["fee"],
                            amount_paid=inst["paid"],
                            status=inst_status,
                            receipt_no=f"RCP-{reg_no}-{idx + 1}" if inst["paid"] > 0 else "",
                            payment_mode=(body.payment_mode or "Cash") if inst["paid"] > 0 else "",
                            due_date=inst["due_date"],
                            paid_at=datetime.now(timezone.utc) if inst["paid"] > 0 else None,
                        )
                    )

    db.commit()
    db.refresh(row)
    return {
        "admission": _adm_out(row),
        "student_id": student_id,
        "admission_no": admission_no,
    }


@router.get("/form-meta")
def get_admission_form_meta(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    adm_count = db.query(AdmissionApplication).filter(AdmissionApplication.school_id == current.id).count()
    stu_count = db.query(Student).filter(Student.school_id == current.id).count()
    next_reg = str(max(adm_count, stu_count) + 1)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()

    fee_configs = []
    for fc in db.query(FeeConfiguration).filter(FeeConfiguration.school_id == current.id).all():
        instalments = json.loads(fc.instalments_json or "[]")
        bus_slabs = json.loads(fc.bus_slabs_json or "[]")
        fee_configs.append({
            "class_name": fc.class_name,
            "tuition_fee": fc.tuition_fee,
            "practical_fee": fc.practical_fee,
            "development_fee": fc.development_fee,
            "bus_slabs": bus_slabs if isinstance(bus_slabs, list) and bus_slabs else None,
            "instalments": instalments if isinstance(instalments, list) and instalments else None,
        })

    return {
        "next_registration_no": next_reg,
        "school_name": (site.brand_name if site and site.brand_name else current.school_name),
        "address": (site.address if site and site.address else current.city or ""),
        "city": (site.city if site and site.city else current.city or ""),
        "phone": (site.phone if site and site.phone else current.phone or ""),
        "email": (site.email if site and site.email else current.email or ""),
        "academic_session": (site.admission_session if site and site.admission_session else "2026–27"),
        "classes_offered": (site.classes_offered if site and site.classes_offered else "Nursery to Class XII"),
        "fee_configs": fee_configs,
    }


@router.get("/export/csv")
def export_admissions_csv(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    rows = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.school_id == current.id)
        .order_by(AdmissionApplication.created_at.desc())
        .all()
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Reg No", "Application No", "Admission Date", "Student Name", "Gender", "DOB",
        "Class", "Section", "Aadhar No", "Father Name", "Mother Name", "Father Occupation",
        "Phone", "Address", "Source", "Status", "Total Fee", "Paid Fee", "Due Fee",
    ])
    for r in rows:
        item = _adm_out(r)
        fd = item["form_data"]
        writer.writerow([
            item["registration_no"],
            item["application_no"],
            fd.get("admission_date", ""),
            item["student_name"],
            item["gender"],
            item["dob"],
            item["applying_class"],
            item["section"],
            item["aadhar_no"],
            item["parent_name"],
            item["mother_name"],
            item["father_occupation"],
            item["phone"],
            item["address"],
            "Online Website" if item["source"] == "school_website" else "Offline Desk",
            item["status"],
            item["total_fee"],
            item["total_paid"],
            item["total_due"],
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="admissions-database.csv"'},
    )


@router.post("/official-form")
def submit_official_admission_form(
    body: OfficialAdmissionFormIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    return _save_official_form(body, db, current)


@router.put("/{app_id}/official-form")
def update_official_admission_form(
    app_id: int,
    body: OfficialAdmissionFormIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    return _save_official_form(body, db, current, force_app_id=app_id)


@router.post("/bulk-delete")
def bulk_delete_admissions(
    body: BulkDeleteIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    if not body.ids:
        return {"deleted_count": 0}
    rows = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.school_id == current.id, AdmissionApplication.id.in_(body.ids))
        .all()
    )
    deleted = 0
    for row in rows:
        if body.delete_students and row.enrolled_student_id:
            db.query(FeePayment).filter(
                FeePayment.school_id == current.id, FeePayment.student_id == row.enrolled_student_id
            ).delete(synchronize_session=False)
            db.query(Student).filter(
                Student.school_id == current.id, Student.id == row.enrolled_student_id
            ).delete(synchronize_session=False)
        db.delete(row)
        deleted += 1
    db.commit()
    return {"deleted_count": deleted}


@router.get("")
def list_admissions(
    q: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    class_name: Optional[str] = Query(None),
    source: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=5, le=100),
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    rows = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.school_id == current.id)
        .order_by(AdmissionApplication.created_at.desc())
        .all()
    )
    all_out = [_adm_out(r) for r in rows]
    classes = sorted({x["applying_class"] for x in all_out if x["applying_class"]})

    summary = {
        "total": len(all_out),
        "new": sum(1 for x in all_out if x["status"] == "new"),
        "in_review": sum(1 for x in all_out if x["status"] in ("reviewed", "test_scheduled", "approved")),
        "enrolled": sum(1 for x in all_out if x["status"] == "enrolled"),
        "total_fee_billed": sum(x["total_fee"] for x in all_out),
        "total_fee_collected": sum(x["total_paid"] for x in all_out),
        "total_fee_due": sum(x["total_due"] for x in all_out),
    }

    filtered = all_out
    if status and status != "all":
        filtered = [x for x in filtered if x["status"] == status]
    if class_name and class_name != "all":
        filtered = [x for x in filtered if x["applying_class"] == class_name]
    if source and source != "all":
        if source == "online":
            filtered = [x for x in filtered if x["source"] == "school_website"]
        else:
            filtered = [x for x in filtered if x["source"] != "school_website"]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = [
            x for x in filtered
            if needle in x["student_name"].lower()
            or needle in x["parent_name"].lower()
            or needle in x["mother_name"].lower()
            or needle in x["application_no"].lower()
            or needle in x["registration_no"].lower()
            or needle in x["phone"].lower()
            or needle in x["aadhar_no"].lower()
            or needle in x["applying_class"].lower()
        ]

    total = len(filtered)
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size
    return {
        "summary": summary,
        "classes": classes,
        "items": filtered[start : start + page_size],
        "pagination": {"page": safe_page, "page_size": page_size, "total": total, "total_pages": total_pages},
    }


@router.get("/{app_id}")
def get_admission_detail(
    app_id: int,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    row = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.id == app_id, AdmissionApplication.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Admission record not found.")
    return _adm_out(row)


@router.post("")
def create_walkin_admission(
    body: AdmissionCreateIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    if not body.student_name.strip() or not body.parent_name.strip() or not body.phone.strip():
        raise HTTPException(status_code=400, detail="Student name, parent name, and phone are required.")
    app_no = f"ADM-2026-{uuid.uuid4().hex[:5].upper()}"
    row = AdmissionApplication(
        school_id=current.id,
        application_no=app_no,
        student_name=body.student_name.strip(),
        dob=(body.dob or "").strip(),
        gender=(body.gender or "Male").strip(),
        applying_class=body.applying_class.strip(),
        academic_session=(body.academic_session or "2026–27").strip(),
        parent_name=body.parent_name.strip(),
        phone=body.phone.strip(),
        email=(body.email or "").strip(),
        address=(body.address or "").strip(),
        previous_school=(body.previous_school or "").strip(),
        source=(body.source or "walk_in").strip(),
        status="new",
        notes=(body.notes or "").strip(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _adm_out(row)


@router.put("/{app_id}")
def update_admission(
    app_id: int,
    body: AdmissionUpdateIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    row = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.id == app_id, AdmissionApplication.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Admission application not found.")
    if body.status is not None:
        if body.status not in ALLOWED_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid admission status.")
        row.status = body.status
    if body.notes is not None:
        row.notes = body.notes.strip()
    if body.applying_class is not None and body.applying_class.strip():
        row.applying_class = body.applying_class.strip()
    db.commit()
    db.refresh(row)
    return _adm_out(row)


@router.post("/{app_id}/enroll")
def enroll_applicant_as_student(
    app_id: int,
    body: EnrollIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    row = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.id == app_id, AdmissionApplication.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Admission application not found.")
    if row.status == "enrolled" and row.enrolled_student_id:
        raise HTTPException(status_code=400, detail="Applicant is already enrolled as a student.")

    count = db.query(Student).filter(Student.school_id == current.id).count()
    prefix = "".join(ch for ch in current.school_name.upper() if ch.isalpha())[:4] or "SCH"
    adm_no = f"{prefix}-2026-{count + 1:03d}"

    student = Student(
        school_id=current.id,
        admission_no=adm_no,
        student_name=row.student_name,
        class_name=row.applying_class,
        section=(body.section or "A").strip()[:10],
        roll_no=(body.roll_no or str(count + 1)).strip(),
        gender=row.gender or "Male",
        dob=row.dob or "",
        parent_name=row.parent_name,
        phone=row.phone,
        email=row.email or "",
        address=row.address or "",
        fee_status=(body.fee_status or "pending").strip(),
        attendance_pct=100,
        status="active",
    )
    db.add(student)
    db.flush()

    row.status = "enrolled"
    row.enrolled_student_id = student.id
    db.commit()
    db.refresh(row)
    return {"admission": _adm_out(row), "student_id": student.id, "admission_no": student.admission_no}


@router.delete("/{app_id}")
def delete_admission(
    app_id: int,
    delete_student: bool = Query(False),
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_students")),
):
    row = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.id == app_id, AdmissionApplication.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Application not found.")
    if delete_student and row.enrolled_student_id:
        db.query(FeePayment).filter(
            FeePayment.school_id == current.id, FeePayment.student_id == row.enrolled_student_id
        ).delete(synchronize_session=False)
        db.query(Student).filter(
            Student.school_id == current.id, Student.id == row.enrolled_student_id
        ).delete(synchronize_session=False)
    db.delete(row)
    db.commit()
    return {"deleted": True, "deleted_student": bool(delete_student and row.enrolled_student_id)}
