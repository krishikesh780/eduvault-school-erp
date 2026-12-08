"""Public notice board — announcements for any business vertical.

Notices are their own Communication module (`notices`) so Super Admin can
enable/disable them per client, and always tenant-scoped by school_id. The
wording, the type list and the seeded starter notice come from the client's
business category (`core/notice_copy.py`), so a tax firm never gets an
"Admissions Open" notice.
"""
from __future__ import annotations

from typing import Optional

from app.api.v1.features import require_feature
from app.core.auth import get_current_school, require_school_perm_school
from app.core.notice_copy import notice_copy_for
from app.db.database import get_db
from app.models.models import School, SchoolNotice, SchoolWebsite, current_session
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(
    tags=["Notices"],
    dependencies=[Depends(require_feature("notices"))],
)


class NoticeIn(BaseModel):
    title: str
    category: Optional[str] = "General"
    body: Optional[str] = ""
    is_public: bool = True
    event_date: Optional[str] = ""
    image_url: Optional[str] = ""
    attachment_url: Optional[str] = ""
    attachment_name: Optional[str] = ""
    is_pinned: bool = False


def _notice_out(n: SchoolNotice) -> dict:
    return {
        "id": n.id,
        "title": n.title,
        "category": n.category or "General",
        "body": n.body or "",
        "is_public": n.is_public,
        "event_date": n.event_date or "",
        "image_url": n.image_url or "",
        "attachment_url": n.attachment_url or "",
        "attachment_name": n.attachment_name or "",
        "is_pinned": bool(n.is_pinned),
        "is_default": bool(getattr(n, "is_default", False)),
        "created_at": n.created_at.isoformat() if n.created_at else None,
        "updated_at": n.updated_at.isoformat() if getattr(n, "updated_at", None) else None,
    }


def _default_notice_body(site: Optional[SchoolWebsite], category: str, school: Optional[School] = None) -> tuple[str, str, str]:
    """Session + contact lines of the seeded starter notice (owner-editable).

    The title/points are the category's own (a tax firm gets a filing-season
    notice, not "Admissions Open"); the contact lines are always the client's.
    """
    copy = notice_copy_for(category)
    default = copy["default_notice"]
    session = (site.admission_session if site else "") or current_session()
    brand = (site.brand_name if site else "") or (school.school_name if school else "") or ""
    title = str(default.get("title") or "Latest update").replace("{session}", session)
    if brand and "{brand}" in title:
        title = title.replace("{brand}", brand)
    points = [
        str(p).replace("{session}", session).replace("{brand}", brand)
        for p in (default.get("points") or [])
        if str(p).strip()
    ]
    phone = (site.phone if site else "") or (school.phone if school else "") or ""
    email = (site.email if site else "") or (school.email if school else "") or ""
    place = ((site.address if site else "") or (site.city if site else "") or "") or ""
    if phone:
        points.append(f"• Enquiry: {phone}")
    if email:
        points.append(f"• Email: {email}")
    if place:
        points.append(f"• Visit: {place}")
    notice_category = str(default.get("category") or (copy["types"] or ["General"])[0])
    return title, "\n".join(points), notice_category


def _client_category(current: School, site: Optional[SchoolWebsite] = None) -> str:
    return str((current.business_category if current else "") or "school").strip().lower() or "school"


def _ensure_default_notice(db: Session, current: School) -> Optional[SchoolNotice]:
    """Every client gets one editable starter notice, worded for its vertical."""
    existing = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == current.id, SchoolNotice.is_default.is_(True))
        .first()
    )
    if existing:
        return existing
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        return None
    title, body, category = _default_notice_body(site, _client_category(current, site), current)
    row = SchoolNotice(
        school_id=current.id,
        title=title,
        body=body,
        category=category,
        is_public=True,
        is_pinned=True,
        is_default=True,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _apply(n: SchoolNotice, body: NoticeIn) -> None:
    n.title = body.title.strip()
    n.category = (body.category or "General").strip()
    n.body = (body.body or "").strip()
    n.is_public = body.is_public
    n.event_date = (body.event_date or "").strip()
    n.image_url = (body.image_url or "").strip()
    n.attachment_url = (body.attachment_url or "").strip()
    n.attachment_name = (body.attachment_name or "").strip()
    n.is_pinned = bool(body.is_pinned)


@router.get("/notices")
def list_notices(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    _ensure_default_notice(db, current)
    rows = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == current.id)
        .order_by(
            SchoolNotice.is_default.desc(),
            SchoolNotice.is_pinned.desc(),
            SchoolNotice.created_at.desc(),
        )
        .all()
    )
    items = [_notice_out(n) for n in rows]
    copy = notice_copy_for(_client_category(current))
    return {
        "items": items,
        "total": len(items),
        "visible": sum(1 for n in items if n["is_public"]),
        "pinned": sum(1 for n in items if n["is_pinned"]),
        # Category-native wording + type list, so the dashboard never hardcodes
        # "Exam / Result / Holiday" for a gym or a tax firm.
        "meta": {
            "types": copy["types"],
            "copy": {k: copy[k] for k in ("board_label", "heading", "intro", "search_placeholder", "empty")},
        },
    }


@router.post("/notices")
def create_notice(
    body: NoticeIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_notices")),
):
    if not body.title.strip():
        raise HTTPException(status_code=400, detail="Notice title is required.")
    n = SchoolNotice(school_id=current.id)
    _apply(n, body)
    db.add(n)
    db.commit()
    db.refresh(n)
    return _notice_out(n)


@router.put("/notices/{notice_id}")
def update_notice(
    notice_id: int,
    body: NoticeIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_notices")),
):
    n = db.query(SchoolNotice).filter(SchoolNotice.id == notice_id, SchoolNotice.school_id == current.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notice not found.")
    if not body.title.strip():
        raise HTTPException(status_code=400, detail="Notice title is required.")
    _apply(n, body)
    db.commit()
    db.refresh(n)
    return _notice_out(n)


@router.delete("/notices/{notice_id}")
def delete_notice(
    notice_id: int,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_notices")),
):
    n = db.query(SchoolNotice).filter(SchoolNotice.id == notice_id, SchoolNotice.school_id == current.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notice not found.")
    if getattr(n, "is_default", False):
        raise HTTPException(status_code=400, detail="Default admission notice cannot be deleted — edit it instead.")
    db.delete(n)
    db.commit()
    return {"deleted": True}
