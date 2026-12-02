"""Public school notice board — exam / result / activity updates.

Notices are published website content, so they are gated by the `website`
module (not the students register) and always tenant-scoped by school_id.
"""
from __future__ import annotations

from typing import Optional

from app.api.v1.features import require_feature
from app.core.auth import get_current_school
from app.db.database import get_db
from app.models.models import School, SchoolNotice
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

router = APIRouter(
    tags=["Notices"],
    dependencies=[Depends(require_feature("website"))],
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
        "created_at": n.created_at.isoformat() if n.created_at else None,
        "updated_at": n.updated_at.isoformat() if getattr(n, "updated_at", None) else None,
    }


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
    rows = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == current.id)
        .order_by(SchoolNotice.is_pinned.desc(), SchoolNotice.created_at.desc())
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
    current: School = Depends(get_current_school),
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
    current: School = Depends(get_current_school),
):
    n = db.query(SchoolNotice).filter(SchoolNotice.id == notice_id, SchoolNotice.school_id == current.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notice not found.")
    db.delete(n)
    db.commit()
    return {"deleted": True}
