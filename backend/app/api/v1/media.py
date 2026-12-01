from __future__ import annotations

import io
import uuid

from app.core.auth import get_current_school
from app.core.storage import save_bytes
from app.models.models import School
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image

router = APIRouter(prefix="/media", tags=["Media"])


@router.post("/school-logo")
async def upload_school_logo(
    file: UploadFile = File(...),
    _: School = Depends(get_current_school),
):
    data = await file.read()
    if not data or len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Logo must be under 5 MB.")

    ct = (file.content_type or "").lower()

    if "svg" in ct or (file.filename or "").lower().endswith(".svg"):
        fname = f"logo_{uuid.uuid4().hex[:14]}.svg"
        return {"url": save_bytes(f"school_logos/{fname}", data, "image/svg+xml")}

    try:
        im = Image.open(io.BytesIO(data)).convert("RGBA")
    except Exception:
        raise HTTPException(status_code=400, detail="Unsupported logo image format.")

    im.thumbnail((512, 512))
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=90)
    fname = f"logo_{uuid.uuid4().hex[:14]}.webp"
    return {"url": save_bytes(f"school_logos/{fname}", buf.getvalue(), "image/webp")}


@router.post("/gallery-photo")
async def upload_gallery_photo(
    file: UploadFile = File(...),
    _: School = Depends(get_current_school),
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
    _: School = Depends(get_current_school),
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
