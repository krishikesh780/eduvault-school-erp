from __future__ import annotations

import io
import uuid

from app.core.auth import get_current_actor, school_is_approved, tenant_status
from app.core.brand_color import brand_from_image
from app.core.storage import save_bytes
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image

router = APIRouter(prefix="/media", tags=["Media"])


def get_media_actor(actor: dict = Depends(get_current_actor)) -> dict:
    """School/staff accounts, plus Super Admin (school owner or team member) for client management."""
    if actor.get("kind") in ("school", "staff") and actor.get("school"):
        if not school_is_approved(actor["school"]):
            raise HTTPException(
                status_code=403,
                detail=f"Your school account is {tenant_status(actor['school'])} and cannot upload media until it is approved.",
            )
        return actor
    if actor.get("kind") == "team" and (actor.get("permissions") or {}).get("manage_schools"):
        return actor
    raise HTTPException(status_code=403, detail="School account required.")


@router.post("/school-logo")
async def upload_school_logo(
    file: UploadFile = File(...),
    _: dict = Depends(get_media_actor),
):
    data = await file.read()
    if not data or len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Logo must be under 5 MB.")

    ct = (file.content_type or "").lower()
    # Dominant brand colour → website theme (skipped for vector logos).
    brand = {} if "svg" in ct else brand_from_image(data)

    if "svg" in ct or (file.filename or "").lower().endswith(".svg"):
        fname = f"logo_{uuid.uuid4().hex[:14]}.svg"
        return {"url": save_bytes(f"school_logos/{fname}", data, "image/svg+xml"), **brand}

    try:
        im = Image.open(io.BytesIO(data)).convert("RGBA")
    except Exception:
        raise HTTPException(status_code=400, detail="Unsupported logo image format.")

    im.thumbnail((512, 512))
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=90)
    fname = f"logo_{uuid.uuid4().hex[:14]}.webp"
    return {"url": save_bytes(f"school_logos/{fname}", buf.getvalue(), "image/webp"), **brand}


@router.post("/gallery-photo")
async def upload_gallery_photo(
    file: UploadFile = File(...),
    _: dict = Depends(get_media_actor),
):
    data = await file.read()
    if not data or len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Photo must be under 5 MB.")

    try:
        im = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Unsupported photo format. Use JPG, PNG, or WEBP.")

    im.thumbnail((900, 900))
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=88)
    fname = f"student_{uuid.uuid4().hex[:14]}.webp"
    return {"url": save_bytes(f"gallery_photos/{fname}", buf.getvalue(), "image/webp")}


@router.post("/website-image")
async def upload_website_image(
    file: UploadFile = File(...),
    _: dict = Depends(get_media_actor),
):
    data = await file.read()
    if not data or len(data) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Website image must be under 8 MB.")

    try:
        im = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Unsupported image format. Use JPG, PNG, or WEBP.")

    im.thumbnail((1920, 1280))
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=88)
    fname = f"theme_{uuid.uuid4().hex[:14]}.webp"
    return {"url": save_bytes(f"website_images/{fname}", buf.getvalue(), "image/webp")}


NOTICE_FILE_TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


COMPLIANCE_CERT_TYPES = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


@router.post("/compliance-cert")
async def upload_compliance_cert(
    file: UploadFile = File(...),
    _: dict = Depends(get_media_actor),
):
    """Drug licence certificate or registered pharmacist certificate (PDF / image)."""
    data = await file.read()
    if not data or len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Certificate must be under 10 MB.")

    original = (file.filename or "certificate").strip()
    suffix = ("." + original.rsplit(".", 1)[-1].lower()) if "." in original else ""
    content_type = COMPLIANCE_CERT_TYPES.get(suffix)
    if not content_type:
        raise HTTPException(status_code=400, detail="Use PDF, JPG, PNG or WEBP.")

    fname = f"cert_{uuid.uuid4().hex[:14]}{suffix}"
    url = save_bytes(f"pharmacy_certs/{fname}", data, content_type)
    return {"url": url}


@router.post("/notice-attachment")
async def upload_notice_attachment(
    file: UploadFile = File(...),
    _: dict = Depends(get_media_actor),
):
    """Images, PDFs and office documents attached to a public notice."""
    data = await file.read()
    if not data or len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Attachment must be under 10 MB.")

    original = (file.filename or "notice").strip()
    suffix = ("." + original.rsplit(".", 1)[-1].lower()) if "." in original else ""
    content_type = NOTICE_FILE_TYPES.get(suffix)
    if not content_type:
        raise HTTPException(status_code=400, detail="Use PDF, DOC, DOCX, XLS(X), PPT(X), TXT or an image.")

    fname = f"notice_{uuid.uuid4().hex[:14]}{suffix}"
    url = save_bytes(f"notice_files/{fname}", data, content_type)
    safe_name = original.replace("\\", "/").split("/")[-1][:180] or fname
    return {"url": url, "name": safe_name}
