from __future__ import annotations

import csv
import io
import json
import secrets
from datetime import date, datetime, timezone
from typing import List, Optional

from app.api.v1.features import module_enabled_for_school, plan_module_keys, require_feature
from app.core.auth import get_current_school, get_school_actor, require_school_codes_school, require_school_perm_school
from app.core.config import get_settings
from app.db.database import get_db
from app.models.models import (
    AdmissionApplication,
    AttendanceRecord,
    FeeConfiguration,
    FeePayment,
    School,
    SchoolNotice,
    SchoolWebsite,
    Student,
)
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(tags=["School ERP - Dashboard, Attendance & Fees"])

CLASS_ORDER = {
    "playgroup": 0, "nursery": 1, "lkg": 2, "ukg": 3, "kg": 3,
    "class i": 4, "class 1": 4, "grade 1": 4,
    "class ii": 5, "class 2": 5, "grade 2": 5,
    "class iii": 6, "class 3": 6, "grade 3": 6,
    "class iv": 7, "class 4": 7, "grade 4": 7,
    "class v": 8, "class 5": 8, "grade 5": 8,
    "class vi": 9, "class 6": 9, "grade 6": 9,
    "class vii": 10, "class 7": 10, "grade 7": 10,
    "class viii": 11, "class 8": 11, "grade 8": 11,
    "class ix": 12, "class 9": 12, "grade 9": 12,
    "class x": 13, "class 10": 13, "grade 10": 13,
    "class xi": 14, "class 11": 14, "grade 11": 14,
    "class xii": 15, "class 12": 15, "grade 12": 15,
}


def _class_sort_key(name: str) -> tuple[int, str]:
    low = (name or "").strip().lower()
    for prefix, rank in CLASS_ORDER.items():
        if low == prefix or low.startswith(prefix + " "):
            return (rank, low)
    return (99, low)


def _sync_student_fee_status(db: Session, school_id: int, student_id: int) -> str:
    fees = (
        db.query(FeePayment)
        .filter(FeePayment.school_id == school_id, FeePayment.student_id == student_id)
        .all()
    )
    due = sum(f.amount_due for f in fees)
    paid = sum(f.amount_paid for f in fees)
    if due <= 0:
        status = "pending"
    elif paid >= due:
        status = "paid"
    elif paid > 0:
        status = "partial"
    else:
        status = "pending"
    st = db.query(Student).filter(Student.id == student_id, Student.school_id == school_id).first()
    if st:
        st.fee_status = status
    return status


def _build_class_fee_analytics(students: list[Student], fees: list[FeePayment]) -> tuple[list[dict], dict[int, dict]]:
    stu_by_id = {s.id: s for s in students}
    fees_by_student: dict[int, list[FeePayment]] = {}
    for f in fees:
        fees_by_student.setdefault(f.student_id, []).append(f)

    stu_summary: dict[int, dict] = {}
    class_buckets: dict[str, dict] = {}

    for s in students:
        s_fees = fees_by_student.get(s.id, [])
        billed = sum(f.amount_due for f in s_fees)
        paid = sum(f.amount_paid for f in s_fees)
        pending = max(0, billed - paid)
        if billed <= 0:
            st_status = "no_fee"
        elif pending == 0:
            st_status = "paid"
        elif paid > 0:
            st_status = "partial"
        else:
            st_status = "pending"

        stu_summary[s.id] = {
            "student_id": s.id,
            "admission_no": s.admission_no,
            "student_name": s.student_name,
            "class_name": s.class_name,
            "section": s.section,
            "parent_name": s.parent_name,
            "phone": s.phone,
            "total_billed": billed,
            "total_paid": paid,
            "total_pending": pending,
            "status": st_status,
            "invoice_count": len(s_fees),
            "invoices": [
                {
                    "id": f.id,
                    "term_name": f.term_name,
                    "amount_due": f.amount_due,
                    "amount_paid": f.amount_paid,
                    "balance": max(0, f.amount_due - f.amount_paid),
                    "status": f.status,
                    "receipt_no": f.receipt_no or "",
                    "payment_mode": f.payment_mode or "",
                    "due_date": f.due_date or "",
                    "paid_at": f.paid_at.isoformat() if f.paid_at else None,
                }
                for f in s_fees
            ],
        }

        b = class_buckets.setdefault(
            s.class_name,
            {
                "class_name": s.class_name,
                "student_count": 0,
                "invoice_count": 0,
                "total_billed": 0,
                "total_collected": 0,
                "total_pending": 0,
                "paid_students": 0,
                "partial_students": 0,
                "pending_students": 0,
            },
        )
        b["student_count"] += 1
        b["invoice_count"] += len(s_fees)
        b["total_billed"] += billed
        b["total_collected"] += paid
        b["total_pending"] += pending
        if st_status == "paid":
            b["paid_students"] += 1
        elif st_status == "partial":
            b["partial_students"] += 1
        elif st_status == "pending":
            b["pending_students"] += 1

    # Also include any fees linked to inactive students if present
    for f in fees:
        if f.student_id not in stu_by_id:
            continue

    class_summary = []
    for cname in sorted(class_buckets.keys(), key=_class_sort_key):
        b = class_buckets[cname]
        b["collection_pct"] = (
            round((b["total_collected"] / b["total_billed"]) * 100)
            if b["total_billed"] > 0
            else 0
        )
        class_summary.append(b)

    return class_summary, stu_summary


# ── Dashboard Summary ────────────────────────────────────────────────────────
@router.get("/dashboard/summary", dependencies=[Depends(require_feature("overview"))])
def dashboard_summary(
    actor: dict = Depends(get_school_actor),
    db: Session = Depends(get_db),
):
    cfg = get_settings()
    school: School = actor["school"]
    today_str = date.today().isoformat()

    # Two independent gates:
    #   module  — is this module enabled for the tenant at all?
    #   access  — may THIS actor read it? (a Notice Board login must not see money)
    is_owner = actor.get("kind") == "school"
    granted = set(actor.get("perms") or ())

    def may(*codes: str) -> bool:
        return is_owner or any(c in granted for c in codes)

    access = {
        "students": may("students.read"),
        "admissions": may("admissions.read"),
        "attendance": may("attendance.read"),
        "fees": may("fees.read", "fees.collect"),
        "notices": may("notices.read", "notices.write"),
        "inquiries": may("inquiries.read", "inquiries.write"),
    }

    # Overview is dynamic: only enabled modules contribute data or KPIs.
    plan_keys = plan_module_keys(db, school)

    def on(key: str) -> bool:
        return module_enabled_for_school(db, school, key, plan_keys)

    show_students = on("students") and access["students"]
    show_admissions = on("admissions") and access["admissions"]
    show_attendance = on("attendance") and access["attendance"]
    show_fees = on("fees") and access["fees"]
    show_website = on("website")
    show_notices = on("notices") and access["notices"]
    show_inquiries = on("inquiries") and access["inquiries"]

    # Every enabled registry module is reported, so a module the Super Admin adds
    # later reaches the client dashboard without a frontend change. The registry
    # flag stays module-only; the actor gate travels separately as `access`.
    feature_flags: dict[str, bool] = {
        "students": on("students"),
        "admissions": on("admissions"),
        "attendance": on("attendance"),
        "fees": on("fees"),
        "website": show_website,
        "notices": on("notices"),
        "inquiries": on("inquiries"),
    }
    module_labels: dict[str, str] = {}
    try:
        from app.models.models import FeatureModule

        for m in db.query(FeatureModule).filter(FeatureModule.is_active.is_(True)).all():
            enabled = module_enabled_for_school(db, school, m.module_key, plan_keys)
            feature_flags.setdefault(m.module_key, enabled)
            if enabled and m.module_key not in module_labels:
                module_labels[m.module_key] = m.label or m.module_key
    except Exception:  # noqa: BLE001 — registry is optional for the dashboard
        pass

    students = (
        db.query(Student)
        .filter(Student.school_id == school.id, Student.status == "active")
        .all()
    ) if (show_students or show_fees or show_attendance) else []
    student_ids = [s.id for s in students]

    admissions = (
        db.query(AdmissionApplication)
        .filter(AdmissionApplication.school_id == school.id)
        .order_by(AdmissionApplication.created_at.desc())
        .all()
    ) if show_admissions else []
    pending_admissions = sum(
        1 for a in admissions if a.status in ("new", "reviewed", "test_scheduled", "approved")
    )

    today_att = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.school_id == school.id, AttendanceRecord.date == today_str)
        .all()
    ) if show_attendance else []
    present_today = sum(1 for r in today_att if r.status in ("present", "late"))
    marked_today = len(today_att)
    # Honest: nothing marked today means "not marked yet", never the lifetime
    # average dressed up as today's attendance.
    attendance_today_pct = (
        round((present_today / marked_today) * 100) if marked_today > 0 else 0
    )

    fees = (
        db.query(FeePayment).filter(FeePayment.school_id == school.id).all()
    ) if show_fees else []
    total_fee_due = sum(f.amount_due for f in fees)
    total_fee_collected = sum(f.amount_paid for f in fees)
    total_fee_pending = max(0, total_fee_due - total_fee_collected)
    fee_collection_pct = round((total_fee_collected / total_fee_due) * 100) if total_fee_due > 0 else 0

    class_fee_summary, _ = _build_class_fee_analytics(students, fees)

    class_counts: dict[str, int] = {}
    for s in students:
        class_counts[s.class_name] = class_counts.get(s.class_name, 0) + 1
    class_strength = [
        {"class_name": k, "count": v}
        for k, v in sorted(class_counts.items(), key=lambda x: _class_sort_key(x[0]))
    ]

    # Real counts across every notice (the card used to count a 4-row preview).
    all_notices = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == school.id)
        .order_by(SchoolNotice.created_at.desc())
        .all()
    ) if show_notices else []
    total_notices = len(all_notices)
    public_notices = sum(1 for n in all_notices if n.is_public)
    pinned_notices = sum(1 for n in all_notices if getattr(n, "is_pinned", False))
    notices = all_notices[:4]

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first() if show_website else None
    public_url = ""
    if site and site.slug:
        if site.custom_domain and site.domain_status == "verified_ssl":
            public_url = f"https://{site.custom_domain}"
        else:
            try:
                from app.api.v1.website import _hosting_base_url, _public_site_path

                public_url = _hosting_base_url() + _public_site_path(school.business_category, site.slug)
            except Exception:  # noqa: BLE001 — fall back to the configured app URL
                _prefix = ((school.business_category or "school").strip().lower().replace("_", "-").replace(" ", "-") or "school")
                public_url = f"{cfg.PUBLIC_APP_URL.rstrip('/')}/{_prefix}/{site.slug}"

    # Admission enquiries (Communication → Inquiries) — total, unread, latest 5.
    total_inquiries = 0
    new_inquiries = 0
    recent_inquiries: list[dict] = []
    if show_inquiries:
        try:
            from app.models.models import WebsiteInquiry

            q = db.query(WebsiteInquiry).filter(WebsiteInquiry.school_id == school.id)
            total_inquiries = q.count()
            new_inquiries = q.filter(WebsiteInquiry.status == "new").count()
            for i in q.order_by(WebsiteInquiry.created_at.desc()).limit(5).all():
                message = (getattr(i, "message", "") or "").strip()
                recent_inquiries.append({
                    "id": i.id,
                    "name": getattr(i, "name", "") or "",
                    "phone": getattr(i, "phone", "") or "",
                    "email": getattr(i, "email", "") or "",
                    "message": message[:140],
                    "status": getattr(i, "status", "new") or "new",
                    "created_at": i.created_at.isoformat() if i.created_at else None,
                })
        except Exception:  # noqa: BLE001 — inbox is optional
            total_inquiries = 0
            new_inquiries = 0
            recent_inquiries = []

    return {
        "category": (school.business_category or "school"),
        "module_labels": module_labels,
        "features": feature_flags,
        "access": access,
        "school": {
            "id": school.id,
            "school_name": school.school_name,
            "principal_name": school.principal_name,
            "board": school.board,
            "city": school.city,
            "affiliation_no": school.affiliation_no,
        },
        "kpis": {
            "total_students": len(student_ids) if access["students"] else 0,
            "total_admissions": len(admissions) if access["admissions"] else 0,
            "pending_admissions": pending_admissions if access["admissions"] else 0,
            "attendance_today_pct": attendance_today_pct if access["attendance"] else 0,
            "present_today": present_today if access["attendance"] else 0,
            "marked_today": marked_today if access["attendance"] else 0,
            "total_fee_due": total_fee_due if access["fees"] else 0,
            "total_fee_collected": total_fee_collected if access["fees"] else 0,
            "total_fee_pending": total_fee_pending if access["fees"] else 0,
            "fee_collection_pct": fee_collection_pct if access["fees"] else 0,
            "new_inquiries": new_inquiries,
            "total_inquiries": total_inquiries,
            "total_notices": total_notices,
            "public_notices": public_notices,
            "pinned_notices": pinned_notices,
        },
        "website": {
            "exists": bool(site),
            "is_published": bool(site and site.is_published),
            "request_status": site.request_status if site else "not_requested",
            "slug": site.slug if site else "",
            "theme_color": site.theme_color if site else "royal",
            "custom_domain": site.custom_domain if site else "",
            "domain_status": site.domain_status if site else "none",
            "public_url": public_url,
        },
        "class_strength": class_strength if access["students"] else [],
        "class_fee_summary": class_fee_summary if access["fees"] else [],
        "recent_admissions": [
            {
                "id": a.id,
                "application_no": a.application_no,
                "student_name": a.student_name,
                "applying_class": a.applying_class,
                "parent_name": a.parent_name,
                "phone": a.phone,
                "source": a.source,
                "status": a.status,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in admissions[:6]
        ] if access["admissions"] else [],
        "recent_notices": [
            {
                "id": n.id,
                "title": n.title,
                "category": n.category,
                "is_public": n.is_public,
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in notices
        ],
        "recent_inquiries": recent_inquiries,
    }


# ── Daily Attendance (retained for API compatibility) ────────────────────────
class AttendanceEntryIn(BaseModel):
    student_id: int
    status: str = "present"
    remark: str = ""


class AttendanceBulkIn(BaseModel):
    date: str
    entries: List[AttendanceEntryIn]


@router.get("/attendance", dependencies=[Depends(require_feature("attendance"))])
def get_attendance(
    att_date: Optional[str] = Query(default=None, alias="date"),
    class_name: Optional[str] = Query(default=None),
    school: School = Depends(require_school_perm_school("manage_attendance")),
    db: Session = Depends(get_db),
):
    target_date = (att_date or date.today().isoformat()).strip()
    q = db.query(Student).filter(Student.school_id == school.id, Student.status == "active")
    if class_name and class_name != "all":
        q = q.filter(Student.class_name == class_name)
    students = q.order_by(Student.class_name.asc(), Student.roll_no.asc(), Student.student_name.asc()).all()

    all_classes = sorted(
        {
            r[0]
            for r in db.query(Student.class_name)
            .filter(Student.school_id == school.id, Student.status == "active")
            .distinct()
            .all()
        },
        key=_class_sort_key,
    )

    existing = {
        r.student_id: r
        for r in db.query(AttendanceRecord)
        .filter(AttendanceRecord.school_id == school.id, AttendanceRecord.date == target_date)
        .all()
    }

    rows = []
    present = absent = late = unmarked = 0
    for s in students:
        rec = existing.get(s.id)
        status = rec.status if rec else "unmarked"
        if status == "present":
            present += 1
        elif status == "absent":
            absent += 1
        elif status == "late":
            late += 1
        else:
            unmarked += 1
        rows.append({
            "student_id": s.id,
            "admission_no": s.admission_no,
            "student_name": s.student_name,
            "class_name": s.class_name,
            "section": s.section,
            "roll_no": s.roll_no,
            "parent_name": s.parent_name,
            "phone": s.phone,
            "attendance_pct": s.attendance_pct,
            "status": status if status != "unmarked" else "present",
            "is_marked": rec is not None,
            "remark": rec.remark if rec else "",
        })

    return {
        "date": target_date,
        "classes": all_classes,
        "summary": {
            "total": len(students),
            "present": present,
            "absent": absent,
            "late": late,
            "unmarked": unmarked,
        },
        "items": rows,
    }


@router.post("/attendance/bulk", dependencies=[Depends(require_feature("attendance"))])
def save_attendance_bulk(
    payload: AttendanceBulkIn,
    school: School = Depends(require_school_perm_school("manage_attendance")),
    db: Session = Depends(get_db),
):
    target_date = payload.date.strip() or date.today().isoformat()
    valid_statuses = {"present", "absent", "late"}

    student_map = {
        s.id: s
        for s in db.query(Student).filter(Student.school_id == school.id).all()
    }
    existing = {
        r.student_id: r
        for r in db.query(AttendanceRecord)
        .filter(AttendanceRecord.school_id == school.id, AttendanceRecord.date == target_date)
        .all()
    }

    saved = 0
    for entry in payload.entries:
        if entry.student_id not in student_map:
            continue
        st_val = entry.status if entry.status in valid_statuses else "present"
        rec = existing.get(entry.student_id)
        if rec:
            rec.status = st_val
            rec.remark = (entry.remark or "").strip()[:200]
        else:
            db.add(
                AttendanceRecord(
                    school_id=school.id,
                    student_id=entry.student_id,
                    date=target_date,
                    status=st_val,
                    remark=(entry.remark or "").strip()[:200],
                )
            )
        saved += 1

    db.flush()

    for entry in payload.entries:
        st = student_map.get(entry.student_id)
        if not st:
            continue
        recs = (
            db.query(AttendanceRecord)
            .filter(AttendanceRecord.school_id == school.id, AttendanceRecord.student_id == st.id)
            .all()
        )
        if recs:
            att_ok = sum(1 for r in recs if r.status in ("present", "late"))
            st.attendance_pct = round((att_ok / len(recs)) * 100)

    db.commit()
    return {"ok": True, "date": target_date, "saved": saved}


# ── Class-Wise Fee Management, Bulk Billing, CRUD & Receipts ─────────────────
DEFAULT_BUS_SLABS = [
    {"label": "No Bus", "fee": 0},
    {"label": "Within 0km–5km", "fee": 3000},
    {"label": "Within 6km–10km", "fee": 4500},
    {"label": "Within 11km–15km", "fee": 6000},
    {"label": "Above 15km", "fee": 7500},
]

DEFAULT_INSTALMENTS = [
    {"label": "1st Instalment", "percentage": 40, "due_date": "2026-07-30"},
    {"label": "2nd Instalment", "percentage": 30, "due_date": "2026-11-30"},
    {"label": "3rd Instalment", "percentage": 30, "due_date": "2027-03-31"},
]


def _parse_bus_slabs(raw: Optional[str]) -> list[dict]:
    if not raw:
        return list(DEFAULT_BUS_SLABS)
    try:
        data = json.loads(raw)
        if isinstance(data, list) and data:
            cleaned = [
                {"label": str(x.get("label", "")).strip()[:60], "fee": max(0, int(x.get("fee", 0) or 0))}
                for x in data
                if isinstance(x, dict)
            ]
            if cleaned:
                return cleaned
    except Exception:
        pass
    return list(DEFAULT_BUS_SLABS)


def _parse_instalments(raw: Optional[str]) -> list[dict]:
    if not raw:
        return list(DEFAULT_INSTALMENTS)
    try:
        data = json.loads(raw)
        if isinstance(data, list) and data:
            cleaned = [
                {
                    "label": str(x.get("label", "")).strip()[:60] or f"Instalment {i + 1}",
                    "percentage": max(0, int(x.get("percentage", 0) or 0)),
                    "due_date": str(x.get("due_date", "")).strip()[:20],
                }
                for i, x in enumerate(data)
                if isinstance(x, dict)
            ]
            if cleaned:
                return cleaned
    except Exception:
        pass
    return list(DEFAULT_INSTALMENTS)


def _fee_config_out(c: FeeConfiguration) -> dict:
    return {
        "id": c.id,
        "class_name": c.class_name,
        "tuition_fee": c.tuition_fee,
        "practical_fee": c.practical_fee,
        "development_fee": c.development_fee,
        "bus_slabs": _parse_bus_slabs(c.bus_slabs_json),
        "instalments": _parse_instalments(c.instalments_json),
        "total_academic_fee": max(0, c.tuition_fee) + max(0, c.practical_fee) + max(0, c.development_fee),
    }


class FeeConfigInstalmentIn(BaseModel):
    label: str
    percentage: int = 0
    due_date: str = ""


class FeeConfigIn(BaseModel):
    class_name: str
    tuition_fee: int = 0
    practical_fee: int = 0
    development_fee: int = 0
    bus_slabs: Optional[List[dict]] = None
    instalments: Optional[List[FeeConfigInstalmentIn]] = None


class FeeCreateIn(BaseModel):
    student_id: int
    term_name: str = "Term 1 Tuition & Lab Fee (2026–27)"
    amount_due: int = 18500
    amount_paid: int = 0
    payment_mode: str = ""
    due_date: str = "2026-04-30"


class FeeBulkClassIn(BaseModel):
    class_name: str  # Specific class or "ALL"
    term_name: str
    amount_due: int
    due_date: str = "2026-07-30"


class FeeUpdateIn(BaseModel):
    term_name: Optional[str] = None
    amount_due: Optional[int] = None
    amount_paid: Optional[int] = None
    payment_mode: Optional[str] = None
    due_date: Optional[str] = None


class FeeCollectIn(BaseModel):
    amount: int
    payment_mode: str = "UPI"


# ── Fee Configuration (Class-Wise Fee Setup + Instalment Breakdown) ──────────
@router.get("/fees/config", dependencies=[Depends(require_feature("fees"))])
def get_fee_config(
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(FeeConfiguration)
        .filter(FeeConfiguration.school_id == school.id)
        .order_by(FeeConfiguration.class_name.asc())
        .all()
    )
    configs = [_fee_config_out(c) for c in rows]
    existing = {c["class_name"] for c in configs}
    # Active classes without a configured fee yet
    active_classes = sorted(
        {
            r[0]
            for r in db.query(Student.class_name)
            .filter(Student.school_id == school.id, Student.status == "active")
            .distinct()
            .all()
        },
        key=_class_sort_key,
    )
    return {
        "configs": configs,
        "defaults": {
            "bus_slabs": list(DEFAULT_BUS_SLABS),
            "instalments": list(DEFAULT_INSTALMENTS),
        },
        "unconfigured_classes": [c for c in active_classes if c not in existing],
    }


@router.put("/fees/config", dependencies=[Depends(require_feature("fees"))])
def upsert_fee_config(
    payload: FeeConfigIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    class_name = payload.class_name.strip()
    if not class_name:
        raise HTTPException(status_code=400, detail="Class name is required.")

    instalments = DEFAULT_INSTALMENTS
    if payload.instalments:
        cleaned = [
            {
                "label": x.label.strip()[:60] or f"Instalment {i + 1}",
                "percentage": max(0, int(x.percentage or 0)),
                "due_date": (x.due_date or "").strip()[:20],
            }
            for i, x in enumerate(payload.instalments)
        ]
        if cleaned:
            instalments = cleaned

    bus_slabs = DEFAULT_BUS_SLABS
    if payload.bus_slabs:
        cleaned_slabs = [
            {"label": str(x.get("label", "")).strip()[:60], "fee": max(0, int(x.get("fee", 0) or 0))}
            for x in payload.bus_slabs
            if isinstance(x, dict)
        ]
        if cleaned_slabs:
            bus_slabs = cleaned_slabs

    row = (
        db.query(FeeConfiguration)
        .filter(FeeConfiguration.school_id == school.id, FeeConfiguration.class_name == class_name)
        .first()
    )
    if not row:
        row = FeeConfiguration(school_id=school.id, class_name=class_name)
        db.add(row)

    row.tuition_fee = max(0, int(payload.tuition_fee or 0))
    row.practical_fee = max(0, int(payload.practical_fee or 0))
    row.development_fee = max(0, int(payload.development_fee or 0))
    row.bus_slabs_json = json.dumps(bus_slabs, ensure_ascii=False)
    row.instalments_json = json.dumps(instalments, ensure_ascii=False)

    db.commit()
    db.refresh(row)
    return _fee_config_out(row)


@router.delete("/fees/config/{class_name}", dependencies=[Depends(require_feature("fees"))])
def delete_fee_config(
    class_name: str,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    row = (
        db.query(FeeConfiguration)
        .filter(FeeConfiguration.school_id == school.id, FeeConfiguration.class_name == class_name.strip())
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Fee configuration not found.")
    db.delete(row)
    db.commit()
    return {"deleted": True, "class_name": class_name.strip()}


@router.get("/fees", dependencies=[Depends(require_feature("fees"))])
def list_fees(
    class_name: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    school: School = Depends(require_school_codes_school("fees.read")),
    db: Session = Depends(get_db),
):
    students = (
        db.query(Student)
        .filter(Student.school_id == school.id, Student.status == "active")
        .order_by(Student.class_name.asc(), Student.student_name.asc())
        .all()
    )
    all_fees = (
        db.query(FeePayment)
        .filter(FeePayment.school_id == school.id)
        .order_by(FeePayment.created_at.desc(), FeePayment.id.desc())
        .all()
    )
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()

    class_summary, stu_summary_map = _build_class_fee_analytics(students, all_fees)
    stu_by_id = {s.id: s for s in students}

    # Global totals across all classes (or scoped to selected class for KPI clarity)
    scoped_fees = [
        f for f in all_fees
        if (not class_name or class_name == "all" or (stu_by_id.get(f.student_id) and stu_by_id[f.student_id].class_name == class_name))
    ]
    total_due = sum(f.amount_due for f in scoped_fees)
    total_collected = sum(f.amount_paid for f in scoped_fees)
    total_pending = max(0, total_due - total_collected)
    paid_count = sum(1 for f in scoped_fees if f.status == "paid")
    partial_count = sum(1 for f in scoped_fees if f.status == "partial")
    pending_count = sum(1 for f in scoped_fees if f.status == "pending")

    # Filtered invoice list
    all_items = []
    needle = (q or "").strip().lower()
    for fee in all_fees:
        st = stu_by_id.get(fee.student_id)
        if not st:
            continue
        if class_name and class_name != "all" and st.class_name != class_name:
            continue
        if status and status != "all" and fee.status != status:
            continue
        if needle:
            hay = f"{st.student_name} {st.admission_no} {st.class_name} {st.parent_name} {st.phone} {fee.receipt_no} {fee.term_name}".lower()
            if needle not in hay:
                continue

        all_items.append({
            "id": fee.id,
            "student_id": st.id,
            "admission_no": st.admission_no,
            "student_name": st.student_name,
            "class_name": st.class_name,
            "section": st.section,
            "parent_name": st.parent_name,
            "phone": st.phone,
            "term_name": fee.term_name,
            "amount_due": fee.amount_due,
            "amount_paid": fee.amount_paid,
            "balance": max(0, fee.amount_due - fee.amount_paid),
            "status": fee.status,
            "receipt_no": fee.receipt_no or "",
            "payment_mode": fee.payment_mode or "",
            "due_date": fee.due_date or "",
            "paid_at": fee.paid_at.isoformat() if fee.paid_at else None,
        })

    # Filtered student-wise ledger
    student_ledger = []
    for s in sorted(students, key=lambda x: (_class_sort_key(x.class_name), x.student_name.lower())):
        item = stu_summary_map[s.id]
        if class_name and class_name != "all" and item["class_name"] != class_name:
            continue
        if status and status != "all":
            if status == "pending" and item["status"] not in ("pending", "no_fee"):
                continue
            elif status != "pending" and item["status"] != status:
                continue
        if needle:
            hay = f"{item['student_name']} {item['admission_no']} {item['class_name']} {item['parent_name']} {item['phone']}".lower()
            if needle not in hay:
                continue
        student_ledger.append(item)

    due_students_count = sum(1 for x in stu_summary_map.values() if x["total_pending"] > 0)

    return {
        "school_info": {
            "school_name": site.brand_name if site and site.brand_name else school.school_name,
            "address": site.address if site and site.address else school.city or "",
            "city": site.city if site and site.city else school.city or "",
            "phone": site.phone if site and site.phone else school.phone or "",
        },
        "summary": {
            "total_due": total_due,
            "total_collected": total_collected,
            "total_pending": total_pending,
            "collection_pct": round((total_collected / total_due) * 100) if total_due > 0 else 0,
            "paid_count": paid_count,
            "partial_count": partial_count,
            "pending_count": pending_count,
            "total_classes": len(class_summary),
            "due_students_count": due_students_count,
        },
        "class_summary": class_summary,
        "student_ledger": student_ledger,
        "students": [
            {
                "id": s.id,
                "student_name": s.student_name,
                "class_name": s.class_name,
                "section": s.section,
                "admission_no": s.admission_no,
            }
            for s in sorted(students, key=lambda x: (_class_sort_key(x.class_name), x.student_name.lower()))
        ],
        "items": all_items,
    }


@router.get("/fees/export/csv", dependencies=[Depends(require_feature("fees"))])
def export_fees_csv(
    class_name: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(FeePayment, Student)
        .join(Student, FeePayment.student_id == Student.id)
        .filter(FeePayment.school_id == school.id)
        .order_by(Student.class_name.asc(), Student.student_name.asc(), FeePayment.id.asc())
        .all()
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Class", "Section", "Admission No", "Student Name", "Parent Name", "Phone",
        "Fee Term", "Total Fee", "Paid Fee", "Pending Due", "Status", "Receipt No", "Payment Mode", "Due Date",
    ])
    for fee, st in rows:
        if class_name and class_name != "all" and st.class_name != class_name:
            continue
        if status and status != "all" and fee.status != status:
            continue
        writer.writerow([
            st.class_name, st.section, st.admission_no, st.student_name, st.parent_name, st.phone,
            fee.term_name, fee.amount_due, fee.amount_paid, max(0, fee.amount_due - fee.amount_paid),
            fee.status, fee.receipt_no or "", fee.payment_mode or "", fee.due_date or "",
        ])
    buf.seek(0)
    fname = f"fees-{(class_name or 'all-classes').lower().replace(' ', '-')}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/fees", dependencies=[Depends(require_feature("fees"))])
def create_fee_invoice(
    payload: FeeCreateIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    st = (
        db.query(Student)
        .filter(Student.id == payload.student_id, Student.school_id == school.id)
        .first()
    )
    if not st:
        raise HTTPException(status_code=404, detail="Student not found")

    due_amt = max(1, int(payload.amount_due))
    paid_amt = min(due_amt, max(0, int(payload.amount_paid or 0)))
    status_val = "paid" if paid_amt >= due_amt else ("partial" if paid_amt > 0 else "pending")

    fee = FeePayment(
        school_id=school.id,
        student_id=st.id,
        term_name=payload.term_name.strip() or "Term Tuition Fee",
        amount_due=due_amt,
        amount_paid=paid_amt,
        status=status_val,
        receipt_no=f"RCP-2026-{secrets.token_hex(2).upper()}" if paid_amt > 0 else "",
        payment_mode=(payload.payment_mode or "Cash").strip() if paid_amt > 0 else "",
        due_date=payload.due_date.strip() or "2026-07-30",
        paid_at=datetime.now(timezone.utc) if paid_amt > 0 else None,
    )
    db.add(fee)
    db.flush()
    _sync_student_fee_status(db, school.id, st.id)
    db.commit()
    db.refresh(fee)
    return {"id": fee.id, "status": fee.status, "receipt_no": fee.receipt_no}


@router.post("/fees/bulk-class", dependencies=[Depends(require_feature("fees"))])
def bulk_assign_class_fee(
    payload: FeeBulkClassIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    term = payload.term_name.strip()
    if not term:
        raise HTTPException(status_code=400, detail="Fee term description is required.")
    due_amt = max(1, int(payload.amount_due))

    q = db.query(Student).filter(Student.school_id == school.id, Student.status == "active")
    if payload.class_name and payload.class_name != "ALL":
        q = q.filter(Student.class_name == payload.class_name)
    targets = q.all()
    if not targets:
        raise HTTPException(status_code=404, detail="No active students found in selected class.")

    existing_pairs = {
        (f.student_id, f.term_name.strip().lower())
        for f in db.query(FeePayment).filter(FeePayment.school_id == school.id).all()
    }
    created = 0
    skipped = 0
    for st in targets:
        if (st.id, term.lower()) in existing_pairs:
            skipped += 1
            continue
        db.add(
            FeePayment(
                school_id=school.id,
                student_id=st.id,
                term_name=term,
                amount_due=due_amt,
                amount_paid=0,
                status="pending",
                due_date=payload.due_date.strip() or "2026-07-30",
            )
        )
        created += 1

    db.flush()
    for st in targets:
        _sync_student_fee_status(db, school.id, st.id)
    db.commit()
    return {"created": created, "skipped": skipped, "class_name": payload.class_name}


@router.put("/fees/{fee_id}", dependencies=[Depends(require_feature("fees"))])
def update_fee_invoice(
    fee_id: int,
    payload: FeeUpdateIn,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    fee = (
        db.query(FeePayment)
        .filter(FeePayment.id == fee_id, FeePayment.school_id == school.id)
        .first()
    )
    if not fee:
        raise HTTPException(status_code=404, detail="Fee record not found")

    if payload.term_name is not None and payload.term_name.strip():
        fee.term_name = payload.term_name.strip()
    if payload.amount_due is not None:
        fee.amount_due = max(1, int(payload.amount_due))
    if payload.amount_paid is not None:
        fee.amount_paid = min(fee.amount_due, max(0, int(payload.amount_paid)))
    else:
        fee.amount_paid = min(fee.amount_due, fee.amount_paid)
    if payload.due_date is not None:
        fee.due_date = payload.due_date.strip()
    if payload.payment_mode is not None:
        fee.payment_mode = payload.payment_mode.strip()

    if fee.amount_paid >= fee.amount_due:
        fee.status = "paid"
    elif fee.amount_paid > 0:
        fee.status = "partial"
    else:
        fee.status = "pending"

    if fee.amount_paid > 0 and not fee.receipt_no:
        fee.receipt_no = f"RCP-2026-{secrets.token_hex(2).upper()}"
        fee.paid_at = datetime.now(timezone.utc)

    db.flush()
    _sync_student_fee_status(db, school.id, fee.student_id)
    db.commit()
    db.refresh(fee)
    return {
        "id": fee.id,
        "status": fee.status,
        "amount_due": fee.amount_due,
        "amount_paid": fee.amount_paid,
        "balance": max(0, fee.amount_due - fee.amount_paid),
        "receipt_no": fee.receipt_no or "",
    }


@router.delete("/fees/{fee_id}", dependencies=[Depends(require_feature("fees"))])
def delete_fee_invoice(
    fee_id: int,
    school: School = Depends(require_school_perm_school("manage_fees")),
    db: Session = Depends(get_db),
):
    fee = (
        db.query(FeePayment)
        .filter(FeePayment.id == fee_id, FeePayment.school_id == school.id)
        .first()
    )
    if not fee:
        raise HTTPException(status_code=404, detail="Fee record not found")
    sid = fee.student_id
    db.delete(fee)
    db.flush()
    _sync_student_fee_status(db, school.id, sid)
    db.commit()
    return {"deleted": True, "id": fee_id}


@router.post("/fees/{fee_id}/collect", dependencies=[Depends(require_feature("fees"))])
def collect_fee_payment(
    fee_id: int,
    payload: FeeCollectIn,
    school: School = Depends(require_school_codes_school("fees.collect")),
    db: Session = Depends(get_db),
):
    fee = (
        db.query(FeePayment)
        .filter(FeePayment.id == fee_id, FeePayment.school_id == school.id)
        .first()
    )
    if not fee:
        raise HTTPException(status_code=404, detail="Fee record not found")

    add_amt = max(1, int(payload.amount))
    fee.amount_paid = min(fee.amount_due, fee.amount_paid + add_amt)
    fee.payment_mode = payload.payment_mode.strip() or "UPI"
    fee.paid_at = datetime.now(timezone.utc)
    if not fee.receipt_no:
        fee.receipt_no = f"RCP-2026-{secrets.token_hex(2).upper()}"

    if fee.amount_paid >= fee.amount_due:
        fee.status = "paid"
    elif fee.amount_paid > 0:
        fee.status = "partial"
    else:
        fee.status = "pending"

    db.flush()
    _sync_student_fee_status(db, school.id, fee.student_id)
    db.commit()
    db.refresh(fee)
    return {
        "id": fee.id,
        "status": fee.status,
        "amount_paid": fee.amount_paid,
        "balance": max(0, fee.amount_due - fee.amount_paid),
        "receipt_no": fee.receipt_no,
        "payment_mode": fee.payment_mode,
    }
