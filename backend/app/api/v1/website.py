from __future__ import annotations

import copy
import base64
import hashlib
import hmac
import json
import os
import re
import smtplib
import time
import uuid
from datetime import datetime, timedelta, timezone
from email.mime.text import MIMEText
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from app.core.ai_site import (
    PRESETS,
    PROVIDER_DEFAULTS,
    PROVIDER_LABELS,
    build_quick_prompt,
    default_endpoint,
    generate_site_content,
    rewrite_section,
)
from app.core.auth import (
    ALL_ADMIN_PERMS,
    ROLE_PERM_PRESETS,
    get_current_school,
    hash_password,
    parse_permissions,
    require_admin_perm,
    require_super_admin,
)
from app.core.config import get_settings
from app.db.database import DEFAULT_GALLERY, DEFAULT_PROGRAMS, engine, get_db
from app.api.v1.features import require_feature
from app.models.models import (
    AdminTeamMember,
    AdmissionApplication,
    AiProviderConfig,
    AiWebsiteBuild,
    AttendanceRecord,
    FeePayment,
    SaasDemoEnquiry,
    SaasSiteContent,
    School,
    SchoolNotice,
    SchoolStaffMember,
    SchoolWebsite,
    Student,
)
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, text
from sqlalchemy.orm import Session

router = APIRouter(tags=["School Website Builder"])

ALLOWED_THEMES = {"royal", "emerald", "crimson", "indigo"}
ALLOWED_REQ_STATUS = {"not_requested", "requested", "in_progress", "published"}
ALLOWED_DOMAIN_STATUS = {"none", "pending_dns", "verified_ssl"}
THEME_IMAGE_KEYS = (
    "hero_campus",
    "classroom",
    "admissions",
    "campus_life",
    "stats_banner",
    "enquiry_banner",
)
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _parse_theme_images(raw: Optional[str]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not raw:
        return out
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            for k in THEME_IMAGE_KEYS:
                val = str(data.get(k, "") or "").strip()[:400]
                if val:
                    out[k] = val
    except Exception:
        pass
    return out


def _clean_theme_images(incoming: Optional[Dict[str, str]]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not isinstance(incoming, dict):
        return out
    for k in THEME_IMAGE_KEYS:
        val = str(incoming.get(k, "") or "").strip()[:400]
        if val:
            out[k] = val
    return out


def _normalize_theme(value: Optional[str]) -> str:
    raw = (value or "").strip()
    if raw.lower() in ALLOWED_THEMES:
        return raw.lower()
    if _HEX_COLOR_RE.match(raw):
        return raw.lower()
    return "royal"


def _slugify(value: str, fallback: str = "school") -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (value or "").strip().lower()).strip("-")
    return s[:80] or fallback


def _clean_domain(value: Optional[str]) -> str:
    d = (value or "").strip().lower()
    d = re.sub(r"^https?://", "", d)
    d = d.split("/")[0].strip()
    return d[:180]


def _parse_programs(raw: Optional[str]) -> list[dict]:
    if not raw:
        return list(DEFAULT_PROGRAMS)
    try:
        data = json.loads(raw)
        if isinstance(data, list) and data:
            cleaned = [
                {
                    "title": str(x.get("title", "")).strip()[:140],
                    "description": str(x.get("description", "")).strip()[:400],
                }
                for x in data
                if isinstance(x, dict) and str(x.get("title", "")).strip()
            ]
            if cleaned:
                return cleaned
    except Exception:
        pass
    return list(DEFAULT_PROGRAMS)


def _parse_gallery(raw: Optional[str]) -> list[dict]:
    if not raw:
        return list(DEFAULT_GALLERY)
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            cleaned = [
                {
                    "student_name": str(x.get("student_name", "")).strip()[:120],
                    "class_or_batch": str(x.get("class_or_batch", "")).strip()[:120],
                    "achievement": str(x.get("achievement", "")).strip()[:180],
                    "category": str(x.get("category", "Board Topper")).strip()[:60] or "Board Topper",
                    "quote": str(x.get("quote", "")).strip()[:500],
                    "photo_url": str(x.get("photo_url", "")).strip()[:300],
                }
                for x in data
                if isinstance(x, dict) and str(x.get("student_name", "")).strip()
            ]
            if cleaned:
                return cleaned
    except Exception:
        pass
    return list(DEFAULT_GALLERY)


def _unique_slug(db: Session, desired: str, school_id: int) -> str:
    base = _slugify(desired, f"school-{school_id}")
    if len(base) < 3:
        base = f"school-{school_id}"
    candidate = base
    suffix = 2
    while (
        db.query(SchoolWebsite)
        .filter(SchoolWebsite.slug == candidate, SchoolWebsite.school_id != school_id)
        .first()
    ):
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


def _default_payload(school: School) -> dict:
    city = school.city or "Your City"
    slug = _slugify(school.school_name, f"school-{school.id}")
    board = school.board or "CBSE"
    return {
        "exists": False,
        "school_id": school.id,
        "slug": slug,
        "is_published": False,
        "theme_color": "royal",
        "brand_name": school.school_name,
        "tagline": f"Inspiring Excellence in Education · {city}",
        "logo_url": "",
        "hero_title": f"Shaping Bright Futures at {school.school_name}",
        "hero_subtitle": f"{board}-affiliated campus in {city} offering smart classrooms, holistic academics, sports & online admissions for Session 2026–27.",
        "board": f"{board} Affiliated",
        "admissions_open": True,
        "admission_session": "2026–27",
        "admission_notice": "Online Registration & Admission Inquiries Open for Academic Session 2026–27.",
        "classes_offered": "Nursery to Class XII (Science, Commerce & Humanities)",
        "admission_fee_note": "Apply online in 2 minutes · Campus tour & scholarship test available",
        "programs": list(DEFAULT_PROGRAMS),
        "gallery": list(DEFAULT_GALLERY),
        "theme_images": {},
        "about_title": f"About {school.school_name}",
        "about_description": (
            f"Led by {school.principal_name}, {school.school_name} in {city} delivers strong academic foundations, "
            "modern STEM labs, dedicated mentorship, and all-round student development."
        ),
        "principal_message": "We nurture curiosity, discipline, and confidence in every learner so they thrive academically and personally.",
        "years_excellence": "15+ Years of Academic Excellence",
        "affiliation_no": school.affiliation_no or "",
        "school_code": school.school_code or "",
        "phone": school.phone or "",
        "whatsapp": school.phone or "",
        "email": school.email or "",
        "address": f"Knowledge Park Road, {city}",
        "city": school.city or "",
        "school_hours": "Mon – Sat · 8:00 AM – 2:30 PM",
        "transport_available": True,
        "transport_note": "GPS-enabled AC school buses covering major city routes",
        "google_maps_url": "",
        "principal_name": school.principal_name,
        "request_status": "not_requested",
        "requested_theme": "royal",
        "requested_domain": "",
        "client_notes": "",
        "custom_domain": "",
        "domain_status": "none",
        "dns_record_type": "CNAME",
        "dns_host": "www",
        "dns_target": DNS_DEFAULT_TARGET,
        "dns_verified_at": None,
        "dns_last_check": {},
        "link_sent_at": None,
        "link_sent_to": "",
        "public_path": f"/school/{slug}",
    }


def _json_safe(raw: Optional[str]) -> dict:
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _site_out(site: SchoolWebsite, school: Optional[School] = None) -> dict:
    return {
        "exists": True,
        "id": site.id,
        "school_id": site.school_id,
        "slug": site.slug,
        "is_published": site.is_published,
        "theme_color": _normalize_theme(site.theme_color),
        "brand_name": site.brand_name,
        "tagline": site.tagline or "",
        "logo_url": site.logo_url or "",
        "hero_title": site.hero_title or "",
        "hero_subtitle": site.hero_subtitle or "",
        "board": site.board or "",
        "admissions_open": site.admissions_open,
        "admission_session": site.admission_session or "2026–27",
        "admission_notice": site.admission_notice or "",
        "classes_offered": site.classes_offered or "",
        "admission_fee_note": site.admission_fee_note or "",
        "programs": _parse_programs(site.programs_json),
        "gallery": _parse_gallery(site.gallery_json),
        "faqs": _list_from_json(getattr(site, "faqs_json", "[]")),
        "theme_images": _parse_theme_images(getattr(site, "theme_images_json", "{}")),
        "about_title": site.about_title or "",
        "about_description": site.about_description or "",
        "principal_message": site.principal_message or "",
        "years_excellence": site.years_excellence or "",
        "affiliation_no": site.affiliation_no or "",
        "school_code": site.school_code or "",
        "phone": site.phone or "",
        "whatsapp": site.whatsapp or "",
        "email": site.email or "",
        "address": site.address or "",
        "city": site.city or (school.city if school else "") or "",
        "school_hours": site.school_hours or "",
        "transport_available": site.transport_available,
        "transport_note": site.transport_note or "",
        "google_maps_url": site.google_maps_url or "",
        "principal_name": school.principal_name if school else "",
        "request_status": site.request_status or ("published" if site.is_published else "not_requested"),
        "requested_theme": site.requested_theme or _normalize_theme(site.theme_color),
        "requested_domain": site.requested_domain or "",
        "client_notes": site.client_notes or "",
        "custom_domain": site.custom_domain or "",
        "domain_status": site.domain_status or "none",
        "dns_record_type": site.dns_record_type or "CNAME",
        "dns_host": site.dns_host or "www",
        "dns_target": site.dns_target or DNS_DEFAULT_TARGET,
        "dns_verified_at": site.dns_verified_at.isoformat() if site.dns_verified_at else None,
        "dns_last_check": _json_safe(site.dns_last_check_json),
        "link_sent_at": site.link_sent_at.isoformat() if site.link_sent_at else None,
        "link_sent_to": site.link_sent_to or "",
        "public_path": f"/school/{site.slug}",
        "updated_at": site.updated_at.isoformat() if site.updated_at else None,
    }


class ProgramItemIn(BaseModel):
    title: str
    description: str = ""


class GalleryItemIn(BaseModel):
    student_name: str
    class_or_batch: str = ""
    achievement: str = ""
    category: str = "Board Topper"
    quote: str = ""
    photo_url: str = ""


class SchoolWebsiteRequestIn(BaseModel):
    brand_name: str
    requested_theme: str = "royal"
    requested_domain: Optional[str] = ""
    client_notes: Optional[str] = ""
    tagline: Optional[str] = ""
    logo_url: Optional[str] = ""
    hero_title: Optional[str] = ""
    hero_subtitle: Optional[str] = ""
    board: Optional[str] = ""
    admissions_open: bool = True
    admission_session: Optional[str] = "2026–27"
    admission_notice: Optional[str] = ""
    classes_offered: Optional[str] = ""
    admission_fee_note: Optional[str] = ""
    programs: List[ProgramItemIn] = []
    gallery: List[GalleryItemIn] = []
    theme_images: Optional[Dict[str, str]] = None
    about_title: Optional[str] = ""
    about_description: Optional[str] = ""
    principal_message: Optional[str] = ""
    years_excellence: Optional[str] = ""
    affiliation_no: Optional[str] = ""
    school_code: Optional[str] = ""
    phone: Optional[str] = ""
    whatsapp: Optional[str] = ""
    email: Optional[str] = ""
    address: Optional[str] = ""
    city: Optional[str] = ""
    school_hours: Optional[str] = ""
    transport_available: bool = True
    transport_note: Optional[str] = ""
    google_maps_url: Optional[str] = ""


class AdminSchoolWebsiteIn(SchoolWebsiteRequestIn):
    slug: str
    is_published: bool = True
    request_status: str = "published"
    theme_color: str = "royal"
    custom_domain: Optional[str] = ""
    domain_status: str = "none"


class SendWebsiteEmailIn(BaseModel):
    to_email: Optional[str] = ""
    subject: Optional[str] = ""
    custom_message: Optional[str] = ""


class PublicAdmissionSubmitIn(BaseModel):
    student_name: str
    dob: Optional[str] = ""
    gender: Optional[str] = "Male"
    applying_class: str
    parent_name: str
    phone: str
    email: Optional[str] = ""
    address: Optional[str] = ""
    previous_school: Optional[str] = ""
    notes: Optional[str] = ""


class PublicContactIn(BaseModel):
    name: str
    phone: str
    message: str


# ================= CLIENT SCHOOL ENDPOINTS (REQUEST ONLY) =================

@router.get("/website/me", dependencies=[Depends(require_feature("website"))])
def get_my_school_website(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        return _default_payload(current)
    return _site_out(site, current)


@router.post("/website/request", dependencies=[Depends(require_feature("website"))])
def submit_school_website_request(
    body: SchoolWebsiteRequestIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    brand = (body.brand_name or current.school_name or "").strip()
    if not brand:
        raise HTTPException(status_code=400, detail="School Name is required.")

    req_theme = _normalize_theme(body.requested_theme)
    programs_clean = [
        {"title": p.title.strip()[:140], "description": (p.description or "").strip()[:400]}
        for p in body.programs
        if p.title and p.title.strip()
    ] or list(DEFAULT_PROGRAMS)
    gallery_clean = [
        {
            "student_name": g.student_name.strip()[:120],
            "class_or_batch": (g.class_or_batch or "").strip()[:120],
            "achievement": (g.achievement or "").strip()[:180],
            "category": (g.category or "Board Topper").strip()[:60] or "Board Topper",
            "quote": (g.quote or "").strip()[:500],
            "photo_url": (g.photo_url or "").strip()[:300],
        }
        for g in body.gallery
        if g.student_name and g.student_name.strip()
    ] or list(DEFAULT_GALLERY)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        slug = _unique_slug(db, brand, current.id)
        city = (body.city or current.city or "Your City").strip()
        site = SchoolWebsite(
            school_id=current.id,
            slug=slug,
            brand_name=brand,
            is_published=False,
            theme_color=req_theme,
            hero_title=f"Shaping Bright Futures at {brand}",
            hero_subtitle=f"Quality education in {city} with modern labs, holistic activities, and online admissions.",
            about_title=f"About {brand}",
            request_status="requested",
        )
        db.add(site)
    else:
        if not site.is_published:
            site.request_status = "requested"

    site.brand_name = brand
    site.theme_color = req_theme
    site.requested_theme = req_theme
    site.requested_domain = _clean_domain(body.requested_domain)
    site.client_notes = (body.client_notes or "").strip()
    site.tagline = (body.tagline or "").strip()
    site.logo_url = (body.logo_url or "").strip()
    if (body.hero_title or "").strip():
        site.hero_title = body.hero_title.strip()
    if (body.hero_subtitle or "").strip():
        site.hero_subtitle = body.hero_subtitle.strip()
    site.board = (body.board or "").strip()
    site.admissions_open = body.admissions_open
    site.admission_session = (body.admission_session or "2026–27").strip()
    site.admission_notice = (body.admission_notice or "").strip()
    site.classes_offered = (body.classes_offered or "").strip()
    site.admission_fee_note = (body.admission_fee_note or "").strip()
    site.programs_json = json.dumps(programs_clean, ensure_ascii=False)
    site.gallery_json = json.dumps(gallery_clean, ensure_ascii=False)
    if body.theme_images is not None:
        site.theme_images_json = json.dumps(_clean_theme_images(body.theme_images), ensure_ascii=False)
    if (body.about_title or "").strip():
        site.about_title = body.about_title.strip()
    site.about_description = (body.about_description or "").strip()
    site.principal_message = (body.principal_message or "").strip()
    site.years_excellence = (body.years_excellence or "").strip()
    site.affiliation_no = (body.affiliation_no or "").strip()
    site.school_code = (body.school_code or "").strip()
    site.phone = (body.phone or "").strip()
    site.whatsapp = (body.whatsapp or "").strip()
    site.email = (body.email or current.email or "").strip()
    site.address = (body.address or "").strip()
    site.city = (body.city or "").strip()
    site.school_hours = (body.school_hours or "").strip()
    site.transport_available = body.transport_available
    site.transport_note = (body.transport_note or "").strip()
    site.google_maps_url = (body.google_maps_url or "").strip()

    db.commit()
    db.refresh(site)
    return _site_out(site, current)


class MyWebsiteContentIn(BaseModel):
    brand_name: Optional[str] = None
    tagline: Optional[str] = None
    logo_url: Optional[str] = None
    board: Optional[str] = None
    hero_title: Optional[str] = None
    hero_subtitle: Optional[str] = None
    about_title: Optional[str] = None
    about_description: Optional[str] = None
    principal_message: Optional[str] = None
    admission_notice: Optional[str] = None
    classes_offered: Optional[str] = None
    admission_fee_note: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    school_hours: Optional[str] = None
    theme_color: Optional[str] = None


@router.put("/website/me/content", dependencies=[Depends(require_feature("website"))])
def update_my_school_website_content(
    body: MyWebsiteContentIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Manage tab: client edits their own website data (no AI, no quota)."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        brand = (body.brand_name or current.school_name or "").strip()
        if not brand:
            raise HTTPException(status_code=400, detail="School name is required.")
        site = SchoolWebsite(
            school_id=current.id,
            slug=_unique_slug(db, brand, current.id),
            brand_name=brand,
            theme_color=_normalize_theme(body.theme_color or "royal"),
            request_status="requested",
        )
        db.add(site)
        db.flush()

    if (body.brand_name or "").strip():
        site.brand_name = body.brand_name.strip()[:180]
    for field in (
        "tagline",
        "logo_url",
        "board",
        "hero_title",
        "hero_subtitle",
        "about_title",
        "about_description",
        "principal_message",
        "admission_notice",
        "classes_offered",
        "admission_fee_note",
        "phone",
        "email",
        "address",
        "city",
        "school_hours",
    ):
        val = getattr(body, field, None)
        if isinstance(val, str) and val.strip():
            setattr(site, field, val.strip()[:600])
    if (body.phone or "").strip():
        site.whatsapp = body.phone.strip()[:40]
    if (body.theme_color or "").strip().lower() in AI_THEME_IDS:
        site.theme_color = body.theme_color.strip().lower()
    if not site.is_published:
        site.request_status = "requested"

    db.commit()
    db.refresh(site)
    return {"message": "Website details updated.", "website": _site_out(site, current)}


class ThemeImagesUpdateIn(BaseModel):
    theme_images: Dict[str, str] = {}


@router.put("/website/me/images", dependencies=[Depends(require_feature("website"))])
def update_my_school_theme_images(
    body: ThemeImagesUpdateIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    cleaned = _clean_theme_images(body.theme_images)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        slug = _unique_slug(db, current.school_name or f"school-{current.id}", current.id)
        city = current.city or "Your City"
        site = SchoolWebsite(
            school_id=current.id,
            slug=slug,
            brand_name=current.school_name,
            is_published=False,
            theme_color="royal",
            hero_title=f"Shaping Bright Futures at {current.school_name}",
            hero_subtitle=f"Quality education in {city} with modern labs, holistic activities, and online admissions.",
            about_title=f"About {current.school_name}",
            request_status="not_requested",
        )
        db.add(site)
    site.theme_images_json = json.dumps(cleaned, ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return _site_out(site, current)


# ================= AI WEBSITE BUILDER (BYOK) =================

AI_THEME_IDS = {"royal", "emerald", "crimson", "indigo"}


class AiSettingsIn(BaseModel):
    provider: str = "openai"
    api_key: Optional[str] = None
    model: Optional[str] = ""
    base_url: Optional[str] = ""
    is_active: bool = True
    builder_enabled: Optional[bool] = None
    daily_limit: Optional[int] = None


class AiTestIn(BaseModel):
    """Optional overrides so an unsaved key / base URL can be tested."""
    provider: Optional[str] = None
    api_key: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
    prompt: Optional[str] = None


class AiBriefIn(BaseModel):
    school_name: Optional[str] = ""
    tagline: Optional[str] = ""
    logo_url: Optional[str] = ""
    address: Optional[str] = ""
    city: Optional[str] = ""
    board: Optional[str] = ""
    phone: Optional[str] = ""
    email: Optional[str] = ""
    principal_name: Optional[str] = ""
    classes: Optional[str] = ""
    subjects: Optional[str] = ""
    facilities: Optional[str] = ""
    theme: Optional[str] = ""
    language: Optional[str] = "English"
    extra_notes: Optional[str] = ""
    slug: Optional[str] = ""


def _get_ai_config(db: Session) -> Optional[AiProviderConfig]:
    return db.query(AiProviderConfig).order_by(AiProviderConfig.id.asc()).first()


def _mask_key(key: str) -> str:
    key = key or ""
    if len(key) <= 8:
        return "•" * len(key)
    return f"{key[:4]}{'•' * 8}{key[-4:]}"


def _ai_settings_out(conf: Optional[AiProviderConfig]) -> dict:
    fallback_base, fallback_model = default_endpoint(conf.provider if conf else "openai")
    return {
        "configured": bool(conf and conf.api_key),
        "provider": (conf.provider if conf else "openai") or "openai",
        "providers": [
            {"id": pid, "label": PROVIDER_LABELS[pid], "default_base_url": base, "default_model": model}
            for pid, (base, model) in PROVIDER_DEFAULTS.items()
        ],
        "model": (conf.model if conf and conf.model else fallback_model),
        "base_url": (conf.base_url if conf and conf.base_url else fallback_base),
        "is_active": bool(conf.is_active) if conf else False,
        "builder_enabled": bool(getattr(conf, "builder_enabled", True)) if conf else True,
        "daily_limit": _builder_limit(conf),
        "has_key": bool(conf and conf.api_key),
        "api_key_masked": _mask_key(conf.api_key) if conf and conf.api_key else "",
        "updated_at": conf.updated_at.isoformat() if conf and conf.updated_at else None,
    }


def _brief_from_school(school: School, site: Optional[SchoolWebsite]) -> Dict[str, Any]:
    return {
        "school_name": (site.brand_name if site and site.brand_name else school.school_name) or "",
        "tagline": (site.tagline if site else "") or "",
        "logo_url": (site.logo_url if site else "") or "",
        "address": (site.address if site else "") or "",
        "city": (site.city if site and site.city else school.city) or "",
        "board": (site.board if site and site.board else school.board) or "",
        "phone": (site.phone if site and site.phone else school.phone) or "",
        "email": (site.email if site and site.email else school.email) or "",
        "principal_name": school.principal_name or "",
        "classes": (site.classes_offered if site else "") or "",
        "subjects": "",
        "facilities": "",
        "theme": _normalize_theme(site.theme_color if site else "royal"),
        "language": "English",
        "extra_notes": "",
    }


def _account_prefill(school: School, site: Optional[SchoolWebsite]) -> Dict[str, str]:
    """Registration data a client already entered — reused to prefill the AI builder."""
    return {
        "school_name": ((site.brand_name if site and site.brand_name else school.school_name) or "").strip(),
        "principal_name": (school.principal_name or "").strip(),
        "email": ((site.email if site and site.email else school.email) or "").strip(),
        "phone": ((site.phone if site and site.phone else school.phone) or "").strip(),
        "city": ((site.city if site and site.city else school.city) or "").strip(),
        "board": ((site.board if site and site.board else school.board) or "CBSE").strip(),
        "logo_url": ((site.logo_url if site else "") or "").strip(),
        "tagline": ((site.tagline if site else "") or "").strip(),
        "address": ((site.address if site else "") or "").strip(),
        "classes": ((site.classes_offered if site else "") or "").strip(),
        "theme": _normalize_theme(site.theme_color if site else "royal"),
    }


def _clean_ai_list(items: Any, keys: List[str], limit: int) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    if not isinstance(items, list):
        return out
    for raw in items[:limit]:
        if not isinstance(raw, dict):
            continue
        row = {k: str(raw.get(k, "") or "").strip()[:400] for k in keys}
        if any(row.values()):
            out.append(row)
    return out


def _apply_ai_content(site: SchoolWebsite, data: Dict[str, Any], brief: Dict[str, Any]) -> None:
    def pick(key: str, current: str = "") -> str:
        val = str(data.get(key, "") or "").strip()
        return val[:600] if val else current

    school_name = str(brief.get("school_name") or site.brand_name or "").strip()
    site.tagline = pick("tagline", site.tagline or "Inspiring Excellence in Education")
    site.hero_title = pick("hero_title", site.hero_title or f"Shaping Bright Futures at {school_name}")
    site.hero_subtitle = pick("hero_subtitle", site.hero_subtitle or "")
    site.board = pick("board", site.board or "")
    site.admission_notice = pick("admission_notice", site.admission_notice or "")
    site.classes_offered = pick("classes_offered", site.classes_offered or "")
    site.admission_fee_note = pick("admission_fee_note", site.admission_fee_note or "")
    site.about_title = pick("about_title", site.about_title or f"About {school_name}")
    site.about_description = pick("about_description", site.about_description or "")
    site.principal_message = pick("principal_message", site.principal_message or "")
    site.years_excellence = pick("years_excellence", site.years_excellence or "")
    site.transport_note = pick("transport_note", site.transport_note or "")

    programs = _clean_ai_list(data.get("programs"), ["title", "description"], 8)
    if programs:
        site.programs_json = json.dumps(programs, ensure_ascii=False)

    gallery = _clean_ai_list(
        data.get("gallery"),
        ["student_name", "class_or_batch", "achievement", "category", "quote"],
        6,
    )
    if gallery:
        for row in gallery:
            row.setdefault("photo_url", "")
            row["photo_url"] = ""
        site.gallery_json = json.dumps(gallery, ensure_ascii=False)

    suggested_theme = str(data.get("theme", "") or "").strip().lower()
    if suggested_theme in AI_THEME_IDS and not str(brief.get("theme") or "").strip():
        site.theme_color = suggested_theme

    if (brief.get("logo_url") or "").strip():
        site.logo_url = str(brief["logo_url"]).strip()[:300]
    if (brief.get("address") or "").strip():
        site.address = str(brief["address"]).strip()[:300]
    if (brief.get("city") or "").strip():
        site.city = str(brief["city"]).strip()[:100]
    if (brief.get("phone") or "").strip():
        site.phone = str(brief["phone"]).strip()[:40]
        site.whatsapp = str(brief["phone"]).strip()[:40]
    if (brief.get("email") or "").strip():
        site.email = str(brief["email"]).strip()[:160]
    if (brief.get("school_hours") or "").strip():
        site.school_hours = str(brief["school_hours"]).strip()[:140]
    elif (data.get("school_hours") or "").strip():
        site.school_hours = str(data["school_hours"]).strip()[:140]

    faqs = _clean_ai_list(data.get("faqs"), ["question", "answer"], 8)
    if faqs:
        site.faqs_json = json.dumps(faqs, ensure_ascii=False)


def _resolve_ai_call(conf: Optional[AiProviderConfig]) -> tuple[str, str, str]:
    if not conf or not conf.api_key:
        raise HTTPException(status_code=400, detail="AI API key is not configured by the Super Admin yet.")
    if not conf.is_active:
        raise HTTPException(status_code=400, detail="AI website builder is currently disabled by the Super Admin.")
    base, fallback_model = default_endpoint(conf.provider)
    return conf.api_key, (conf.base_url or base), (conf.model or fallback_model)


@router.get("/website/ai/status")
def client_ai_status(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    return {
        "enabled": bool(conf and conf.api_key and conf.is_active),
        "provider": conf.provider if conf else "",
        "model": conf.model if conf else "",
    }


@router.post("/website/ai/generate")
async def client_ai_generate_website(
    body: AiBriefIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    created = False
    if not site:
        brand = (body.school_name or current.school_name or "").strip()
        if not brand:
            raise HTTPException(status_code=400, detail="School name is required.")
        site = SchoolWebsite(
            school_id=current.id,
            slug=_unique_slug(db, brand, current.id),
            brand_name=brand,
            theme_color=_normalize_theme(body.theme or "royal"),
            request_status="in_progress",
        )
        db.add(site)
        db.flush()
        created = True

    brief = _brief_from_school(current, site)
    incoming = body.model_dump()
    for key, val in incoming.items():
        if isinstance(val, str) and val.strip():
            brief[key] = val.strip()

    if (brief.get("school_name") or "").strip():
        site.brand_name = str(brief["school_name"]).strip()[:180]

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        if created:
            db.rollback()
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    _apply_ai_content(site, data, brief)
    if not site.is_published:
        site.request_status = "requested"
    db.commit()
    db.refresh(site)
    return {
        "message": "AI generated your website content. Review it and submit the request.",
        "site": _site_out(site, current),
        "generated": data,
    }


# ================= 1-CLICK AI WEBSITE BUILDER (QUOTA · REVIEW · LOCK) =================

AI_BUILDER_DEFAULT_LIMIT = 3


def _utc_day() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _dict_from_json(raw: Optional[str]) -> Dict[str, Any]:
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _list_from_json(raw: Optional[str]) -> List[Any]:
    try:
        data = json.loads(raw or "[]")
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _builder_limit(conf: Optional[AiProviderConfig]) -> int:
    limit = int(getattr(conf, "daily_limit", AI_BUILDER_DEFAULT_LIMIT) or AI_BUILDER_DEFAULT_LIMIT)
    return max(1, min(limit, 50))


def _builder_enabled(conf: Optional[AiProviderConfig]) -> bool:
    if not conf or not conf.api_key or not conf.is_active:
        return False
    return bool(getattr(conf, "builder_enabled", True))


def _get_build_row(db: Session, school_id: int, create: bool = True) -> Optional[AiWebsiteBuild]:
    build = db.query(AiWebsiteBuild).filter(AiWebsiteBuild.school_id == school_id).first()
    if not build and create:
        build = AiWebsiteBuild(
            school_id=school_id,
            status="idle",
            usage_date=_utc_day(),
            rewrite_date=_utc_day(),
            language="English",
            tone="warm",
        )
        db.add(build)
        db.flush()
    return build


def _roll_quota(build: AiWebsiteBuild) -> None:
    today = _utc_day()
    if (build.usage_date or "") != today:
        build.usage_date = today
        build.generations_used = 0
    if (build.rewrite_date or "") != today:
        build.rewrite_date = today
        build.rewrites_used = 0


AI_REWRITE_DAILY_LIMIT = 20
PREVIEW_TOKEN_TTL = 900


def _guard_generation(db: Session, current: School, conf: Optional[AiProviderConfig]) -> AiWebsiteBuild:
    """Shared lock + daily-quota guard for every AI generation route."""
    if not _builder_enabled(conf):
        raise HTTPException(
            status_code=400,
            detail="AI website builder is not available right now. Please contact your EduVault account manager.",
        )
    build = _get_build_row(db, current.id)
    _roll_quota(build)
    if build.is_locked:
        raise HTTPException(
            status_code=403,
            detail="Your AI website is locked after final submission. Request an unlock from EduVault support to rebuild it.",
        )
    limit = _builder_limit(conf)
    if int(build.generations_used or 0) >= limit:
        raise HTTPException(
            status_code=429,
            detail=f"Daily AI limit reached ({limit} generation(s) per day). Try again tomorrow or request a quota reset.",
        )
    return build


def _completeness(preview: Dict[str, Any], has_logo: bool = False) -> tuple[int, list[str]]:
    score = 0
    missing: list[str] = []
    about = preview.get("about") or {}
    academics = preview.get("academics") or {}
    admissions = preview.get("admissions") or {}
    contact = preview.get("contact") or {}
    theme = str(preview.get("theme") or "").strip().lower()

    if str(preview.get("brand_name") or "").strip() and str(preview.get("hero_title") or "").strip():
        score += 20
    else:
        missing.append("Add a school name and hero headline")

    if str(about.get("description") or "").strip():
        score += 15
    else:
        missing.append("Write an About Us description")

    programs = academics.get("programs") or []
    if isinstance(programs, list) and len(programs) >= 2:
        score += 15
    else:
        missing.append("Add at least 2 academic programmes")

    if str(admissions.get("admission_notice") or "").strip():
        score += 10
    else:
        missing.append("Add an admissions announcement")

    gallery = preview.get("gallery") or []
    if isinstance(gallery, list) and len(gallery) >= 2:
        score += 10
    else:
        missing.append("Add 2+ student gallery cards")

    faqs = preview.get("faqs") or []
    if isinstance(faqs, list) and len(faqs) >= 2:
        score += 10
    else:
        missing.append("Add 2+ parent FAQs")

    if str(contact.get("phone") or "").strip() and str(contact.get("email") or "").strip():
        score += 10
    else:
        missing.append("Add a phone number and email")

    if has_logo:
        score += 5
    else:
        missing.append("Upload your school logo")

    if theme in AI_THEME_IDS:
        score += 5
    else:
        missing.append("Pick a colour theme")

    return min(score, 100), missing


def _preview_secret() -> bytes:
    return (get_settings().SECRET_KEY or "eduvault-dev-preview-secret").encode()


def _make_preview_token(school_id: int) -> str:
    exp = int(time.time()) + PREVIEW_TOKEN_TTL
    body = f"{school_id}.{exp}"
    sig = hmac.new(_preview_secret(), body.encode(), hashlib.sha256).hexdigest()[:32]
    return base64.urlsafe_b64encode(f"{body}.{sig}".encode()).decode().rstrip("=")


def _verify_preview_token(token: str) -> Optional[int]:
    if not token:
        return None
    try:
        pad = "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(token + pad).decode()
        school_id_s, exp_s, sig = raw.split(".")
        body = f"{school_id_s}.{exp_s}"
        expected = hmac.new(_preview_secret(), body.encode(), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(sig, expected):
            return None
        if int(exp_s) < int(time.time()):
            return None
        return int(school_id_s)
    except Exception:
        return None


def _overlay_preview(site_payload: Dict[str, Any], preview: Dict[str, Any]) -> Dict[str, Any]:
    """Overlay a draft preview onto the public site payload (read-only)."""
    out = dict(site_payload)
    about = preview.get("about") or {}
    academics = preview.get("academics") or {}
    admissions = preview.get("admissions") or {}
    contact = preview.get("contact") or {}

    out["brand_name"] = preview.get("brand_name") or out.get("brand_name")
    out["tagline"] = preview.get("tagline") or out.get("tagline")
    out["hero_title"] = preview.get("hero_title") or out.get("hero_title")
    out["hero_subtitle"] = preview.get("hero_subtitle") or out.get("hero_subtitle")
    out["board"] = preview.get("board") or out.get("board")
    out["theme_color"] = preview.get("theme") or out.get("theme_color")
    out["about_title"] = about.get("title") or out.get("about_title")
    out["about_description"] = about.get("description") or out.get("about_description")
    out["principal_message"] = about.get("principal_message") or out.get("principal_message")
    out["years_excellence"] = about.get("years_excellence") or out.get("years_excellence")
    out["classes_offered"] = academics.get("classes_offered") or out.get("classes_offered")
    if academics.get("programs"):
        out["programs"] = academics["programs"]
    out["admission_notice"] = admissions.get("admission_notice") or out.get("admission_notice")
    out["admission_fee_note"] = admissions.get("admission_fee_note") or out.get("admission_fee_note")
    out["admission_session"] = admissions.get("session") or out.get("admission_session")
    if preview.get("gallery"):
        out["gallery"] = preview["gallery"]
    if preview.get("faqs"):
        out["faqs"] = preview["faqs"]
    out["phone"] = contact.get("phone") or out.get("phone")
    out["whatsapp"] = contact.get("phone") or out.get("whatsapp")
    out["email"] = contact.get("email") or out.get("email")
    out["address"] = contact.get("address") or out.get("address")
    out["city"] = contact.get("city") or out.get("city")
    out["school_hours"] = contact.get("school_hours") or out.get("school_hours")
    out["transport_note"] = contact.get("transport_note") or out.get("transport_note")
    out["is_draft_preview"] = True
    return out


def _builder_preview(
    build: Optional[AiWebsiteBuild],
    site: Optional[SchoolWebsite],
    school: Optional[School],
) -> Dict[str, Any]:
    draft = _dict_from_json(build.generated_json) if build else {}
    brief = _dict_from_json(build.brief_json) if build else {}

    def pick(key: str, fallback: Any = "") -> str:
        val = str(draft.get(key, "") or "").strip()
        return val or str(fallback or "")

    brand = str(
        brief.get("school_name") or (site.brand_name if site else "") or (school.school_name if school else "")
    ).strip()

    programs = draft.get("programs")
    if not isinstance(programs, list) or not programs:
        programs = _list_from_json(site.programs_json) if site and site.programs_json else []
    gallery = draft.get("gallery")
    if not isinstance(gallery, list) or not gallery:
        gallery = _list_from_json(site.gallery_json) if site and site.gallery_json else []
    faqs = draft.get("faqs")
    if not isinstance(faqs, list):
        faqs = _list_from_json(site.faqs_json) if site and site.faqs_json else []

    theme = str(draft.get("theme", "") or "").strip().lower()
    if theme not in AI_THEME_IDS:
        theme = _normalize_theme(site.theme_color if site else "royal")

    return {
        "brand_name": brand,
        "tagline": pick("tagline", site.tagline if site else ""),
        "hero_title": pick("hero_title", site.hero_title if site else ""),
        "hero_subtitle": pick("hero_subtitle", site.hero_subtitle if site else ""),
        "board": pick("board", (site.board if site else "") or name_board(school)),
        "theme": theme,
        "header": {
            "brand": brand,
            "nav": ["Home", "About Us", "Academics", "Admissions", "Gallery", "Contact Us"],
        },
        "about": {
            "title": pick("about_title", site.about_title if site else ""),
            "description": pick("about_description", site.about_description if site else ""),
            "principal_message": pick("principal_message", site.principal_message if site else ""),
            "years_excellence": pick("years_excellence", site.years_excellence if site else ""),
        },
        "academics": {
            "classes_offered": pick("classes_offered", site.classes_offered if site else ""),
            "programs": programs[:8],
        },
        "admissions": {
            "admission_notice": pick("admission_notice", site.admission_notice if site else ""),
            "admission_fee_note": pick("admission_fee_note", site.admission_fee_note if site else ""),
            "session": (site.admission_session if site else "") or "2026–27",
        },
        "gallery": gallery[:6],
        "faqs": faqs[:6],
        "contact": {
            "phone": brief.get("phone") or (site.phone if site else "") or (school.phone if school else ""),
            "email": brief.get("email") or (site.email if site else "") or (school.email if school else ""),
            "address": brief.get("address") or (site.address if site else ""),
            "city": brief.get("city") or (site.city if site else "") or (school.city if school else ""),
            "school_hours": pick(
                "school_hours", (site.school_hours if site else "") or "Mon – Sat · 8:00 AM – 2:30 PM"
            ),
            "transport_note": pick("transport_note", site.transport_note if site else ""),
        },
        "footer": {
            "brand": brand,
            "note": pick("footer_note", f"{brand} · Admissions open for the new session."),
            "links": ["Home", "Gallery", "Contact Us", "Admissions", "Academics", "About Us"],
        },
    }


def name_board(school: Optional[School]) -> str:
    board = (school.board if school else "") or "CBSE"
    return board if "affiliat" in board.lower() else f"{board} Affiliated"


def _builder_state(
    build: Optional[AiWebsiteBuild],
    conf: Optional[AiProviderConfig],
    site: Optional[SchoolWebsite],
    school: School,
) -> Dict[str, Any]:
    limit = _builder_limit(conf)
    used = int(build.generations_used or 0) if build else 0
    locked = bool(build.is_locked) if build else False
    enabled = _builder_enabled(conf)
    preview = _builder_preview(build, site, school)
    has_logo = bool((site.logo_url if site else "") or (build and _dict_from_json(build.brief_json).get("logo_url")))
    completeness, missing = _completeness(preview, has_logo=has_logo)
    rewrites_left = max(0, AI_REWRITE_DAILY_LIMIT - (int(build.rewrites_used or 0) if build else 0))
    has_draft = bool((build.status if build else "") == "draft" and (build.generated_json or "{}").strip() not in ("", "{}"))
    return {
        "enabled": enabled,
        "configured": bool(conf and conf.api_key),
        "provider_active": bool(conf.is_active) if conf else False,
        "daily_limit": limit,
        "used_today": used,
        "remaining": max(0, limit - used),
        "is_locked": locked,
        "locked_by": (build.locked_by if build else "") or "",
        "status": (build.status if build else "idle") or "idle",
        "can_generate": enabled and not locked and used < limit,
        "completeness": completeness,
        "missing": missing,
        "can_rewrite": enabled and not locked and has_draft,
        "rewrites_left": rewrites_left,
        "rewrite_limit": AI_REWRITE_DAILY_LIMIT,
        "language": (build.language if build else "") or "English",
        "tone": (build.tone if build else "") or "warm",
        "presets": [{"id": pid, "label": data["label"]} for pid, data in PRESETS.items()],
        "prefill": _account_prefill(school, site),
        "last_generated_at": build.last_generated_at.isoformat() if build and build.last_generated_at else None,
        "submitted_at": build.submitted_at.isoformat() if build and build.submitted_at else None,
        "brief": _dict_from_json(build.brief_json) if build else {},
        "preview": preview,
        "site_path": f"/school/{site.slug}" if site and site.slug else "",
        "is_published": bool(site.is_published) if site else False,
        "request_status": (site.request_status if site else "not_requested") or "not_requested",
    }


class AiBuilderSubmitIn(BaseModel):
    tagline: Optional[str] = None
    hero_title: Optional[str] = None
    hero_subtitle: Optional[str] = None
    about_description: Optional[str] = None
    principal_message: Optional[str] = None
    admission_notice: Optional[str] = None
    classes_offered: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    school_hours: Optional[str] = None
    theme: Optional[str] = None
    publish: bool = True


@router.get("/website/ai/builder", dependencies=[Depends(require_feature("website"))])
def client_ai_builder_state(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    build = _get_build_row(db, current.id)
    _roll_quota(build)
    db.commit()
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    return _builder_state(build, conf, site, current)


@router.post("/website/ai/builder/generate", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_generate(
    body: AiBriefIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    build = _guard_generation(db, current, conf)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    brief = _brief_from_school(current, site)
    for key, val in body.model_dump().items():
        if isinstance(val, str) and val.strip():
            brief[key] = val.strip()
    if not (brief.get("school_name") or "").strip():
        raise HTTPException(status_code=400, detail="School name is required to build the website.")

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    now = datetime.now(timezone.utc)
    build.brief_json = json.dumps(brief, ensure_ascii=False)
    build.generated_json = json.dumps(data, ensure_ascii=False)
    build.generations_used = int(build.generations_used or 0) + 1
    build.total_generations = int(build.total_generations or 0) + 1
    build.usage_date = _utc_day()
    build.status = "draft"
    build.last_generated_at = now
    build.submitted_at = None
    preview = _builder_preview(build, site, current)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    return {
        "message": "AI filled every page. Review the content, tweak anything, then submit to finish your website.",
        "state": _builder_state(build, conf, site, current),
        "generated": data,
    }


class AiBuilderQuickIn(BaseModel):
    one_liner: Optional[str] = ""
    preset: Optional[str] = ""
    logo_url: Optional[str] = ""
    theme: Optional[str] = ""
    language: Optional[str] = "English"
    tone: Optional[str] = "warm"
    school_name: Optional[str] = ""
    city: Optional[str] = ""
    phone: Optional[str] = ""
    email: Optional[str] = ""
    address: Optional[str] = ""
    board: Optional[str] = ""
    classes: Optional[str] = ""
    subjects: Optional[str] = ""
    principal_name: Optional[str] = ""


class AiBuilderRewriteIn(BaseModel):
    section: str
    text: str
    tone: Optional[str] = ""


class AiBuilderDraftIn(BaseModel):
    brief: Optional[Dict[str, Any]] = None
    generated: Optional[Dict[str, Any]] = None


@router.post("/website/ai/builder/quick-generate", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_quick_generate(
    body: AiBuilderQuickIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    build = _guard_generation(db, current, conf)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        brand = str(body.school_name or current.school_name or "").strip() or f"school-{current.id}"
        site = SchoolWebsite(
            school_id=current.id,
            slug=_unique_slug(db, brand, current.id),
            brand_name=brand,
            theme_color=_normalize_theme(body.theme or "royal"),
            request_status="in_progress",
        )
        db.add(site)
        db.flush()
    brief = _brief_from_school(current, site)
    incoming = body.model_dump()
    for key in (
        "school_name",
        "logo_url",
        "theme",
        "address",
        "city",
        "phone",
        "email",
        "board",
        "classes",
        "subjects",
        "principal_name",
    ):
        val = incoming.get(key)
        if isinstance(val, str) and val.strip():
            brief[key] = val.strip()

    brief = build_quick_prompt(body.one_liner or "", body.preset or "", brief)
    brief["language"] = (body.language or "English").strip() or "English"
    if not (brief.get("school_name") or "").strip():
        brief["school_name"] = current.school_name

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    now = datetime.now(timezone.utc)
    build.brief_json = json.dumps(brief, ensure_ascii=False)
    build.generated_json = json.dumps(data, ensure_ascii=False)
    build.generations_used = int(build.generations_used or 0) + 1
    build.total_generations = int(build.total_generations or 0) + 1
    build.usage_date = _utc_day()
    build.status = "draft"
    build.language = str(brief.get("language") or "English")[:20]
    build.tone = (body.tone or "warm").strip()[:20] or "warm"
    build.last_generated_at = now
    build.submitted_at = None
    preview = _builder_preview(build, site, current)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    return {
        "message": "Your website draft is ready. Review, tweak a section, then publish.",
        "state": _builder_state(build, _get_ai_config(db), site, current),
        "generated": data,
    }


@router.post("/website/ai/builder/rewrite-section", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_rewrite_section(
    body: AiBuilderRewriteIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    if not _builder_enabled(conf):
        raise HTTPException(status_code=400, detail="AI website builder is not available right now.")
    build = _get_build_row(db, current.id)
    _roll_quota(build)
    if build.is_locked:
        raise HTTPException(status_code=403, detail="This website is locked. Request an unlock to make changes.")
    draft = _dict_from_json(build.generated_json)
    if not draft:
        raise HTTPException(status_code=400, detail="Generate the website with AI before rewriting a section.")
    if int(build.rewrites_used or 0) >= AI_REWRITE_DAILY_LIMIT:
        raise HTTPException(
            status_code=429,
            detail=f"Daily rewrite limit reached ({AI_REWRITE_DAILY_LIMIT} per day). Try again tomorrow.",
        )

    section = (body.section or "").strip()
    allowed = {
        "tagline",
        "hero_title",
        "hero_subtitle",
        "about_title",
        "about_description",
        "principal_message",
        "admission_notice",
        "footer_note",
    }
    if section not in allowed:
        raise HTTPException(status_code=400, detail="This section cannot be rewritten.")

    current_text = (body.text or "").strip() or str(draft.get(section, "") or "").strip()
    if not current_text:
        raise HTTPException(status_code=400, detail="Nothing to rewrite in this section yet.")

    api_key, base_url, model = _resolve_ai_call(conf)
    brief = _dict_from_json(build.brief_json)
    try:
        rewritten = await rewrite_section(
            api_key, base_url, model, section, current_text, body.tone or build.tone or "warm", brief
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    if not rewritten:
        raise HTTPException(status_code=502, detail="AI returned an empty rewrite. Try again.")

    draft[section] = rewritten
    build.generated_json = json.dumps(draft, ensure_ascii=False)
    build.rewrites_used = int(build.rewrites_used or 0) + 1
    build.rewrite_date = _utc_day()

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    preview = _builder_preview(build, site, current)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    return {
        "message": "Section rewritten.",
        "section": section,
        "value": rewritten,
        "state": _builder_state(build, conf, site, current),
    }


@router.post("/website/ai/builder/draft", dependencies=[Depends(require_feature("website"))])
def client_ai_builder_autosave(
    body: AiBuilderDraftIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    build = _get_build_row(db, current.id)
    if build.is_locked:
        raise HTTPException(status_code=403, detail="This website is locked. Request an unlock to make changes.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()

    if isinstance(body.brief, dict):
        build.brief_json = json.dumps(body.brief, ensure_ascii=False)
    generated = body.generated
    if isinstance(generated, dict):
        # Accept the nested builder preview shape and flatten the editable keys back to draft.
        draft = _dict_from_json(build.generated_json)
        brief = _dict_from_json(build.brief_json)
        flat_map = {
            "tagline": generated.get("tagline"),
            "hero_title": generated.get("hero_title"),
            "hero_subtitle": generated.get("hero_subtitle"),
            "brand_name": generated.get("brand_name"),
            "theme": generated.get("theme"),
        }
        nested_map = {
            "about_title": (generated.get("about") or {}).get("title"),
            "about_description": (generated.get("about") or {}).get("description"),
            "principal_message": (generated.get("about") or {}).get("principal_message"),
            "years_excellence": (generated.get("about") or {}).get("years_excellence"),
            "classes_offered": (generated.get("academics") or {}).get("classes_offered"),
            "admission_notice": (generated.get("admissions") or {}).get("admission_notice"),
            "admission_fee_note": (generated.get("admissions") or {}).get("admission_fee_note"),
            "footer_note": (generated.get("footer") or {}).get("note"),
        }
        for key, val in {**flat_map, **nested_map}.items():
            if isinstance(val, str) and val.strip():
                draft[key] = val.strip()
        if (generated.get("about") or {}).get("title") and not brief.get("school_name"):
            brief["school_name"] = generated["about"]["title"].replace("About ", "").strip()
        build.generated_json = json.dumps(draft, ensure_ascii=False)
        build.brief_json = json.dumps(brief, ensure_ascii=False)
        build.status = "draft" if draft else build.status

    preview = _builder_preview(build, site, current)
    has_logo = bool((site.logo_url if site else "") or _dict_from_json(build.brief_json).get("logo_url"))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)
    return {
        "message": "Draft saved.",
        "state": _builder_state(build, _get_ai_config(db), site, current),
    }


@router.get("/website/ai/builder/preview-token", dependencies=[Depends(require_feature("website"))])
def client_ai_builder_preview_token(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site or not site.slug:
        raise HTTPException(status_code=400, detail="Generate a draft before opening the preview.")
    token = _make_preview_token(current.id)
    return {
        "token": token,
        "expires_in": PREVIEW_TOKEN_TTL,
        "preview_path": f"/school/{site.slug}",
        "preview_url": f"/school/{site.slug}?preview_token={token}",
    }


@router.post("/website/ai/builder/submit", dependencies=[Depends(require_feature("website"))])
def client_ai_builder_submit(
    body: Optional[AiBuilderSubmitIn] = None,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    build = _get_build_row(db, current.id)
    if build.is_locked:
        raise HTTPException(status_code=403, detail="This website was already submitted and is locked.")
    draft = _dict_from_json(build.generated_json)
    if not draft:
        raise HTTPException(status_code=400, detail="Generate the website with AI before submitting.")

    body = body or AiBuilderSubmitIn()
    brief = _dict_from_json(build.brief_json)
    for key, val in body.model_dump().items():
        if isinstance(val, str) and val.strip():
            if key in ("phone", "email", "address", "city"):
                brief[key] = val.strip()
            else:
                draft[key] = val.strip()

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        brand = str(brief.get("school_name") or current.school_name or "").strip()
        site = SchoolWebsite(
            school_id=current.id,
            slug=_unique_slug(db, brand or f"school-{current.id}", current.id),
            brand_name=brand or current.school_name,
            theme_color=_normalize_theme(str(draft.get("theme") or "royal")),
        )
        db.add(site)
        db.flush()

    _apply_ai_content(site, draft, brief)
    if str(body.theme or "").strip().lower() in AI_THEME_IDS:
        site.theme_color = str(body.theme).strip().lower()
    if brief.get("phone"):
        site.phone = str(brief["phone"])[:40]
        site.whatsapp = str(brief["phone"])[:40]
    if brief.get("email"):
        site.email = str(brief["email"])[:160]

    if body.publish:
        site.is_published = True
        site.request_status = "published"
    elif not site.is_published:
        site.request_status = "requested"

    now = datetime.now(timezone.utc)
    build.status = "submitted"
    build.submitted_at = now
    build.is_locked = True
    build.locked_by = "system"
    build.locked_at = now
    db.commit()
    db.refresh(site)
    db.refresh(build)

    message = (
        "Your website is published and locked. Request an unlock from EduVault support to make changes."
        if body.publish
        else "Website is ready. It is now locked — EduVault will review and publish it."
    )
    return {
        "message": message,
        "site": _site_out(site, current),
        "state": _builder_state(build, conf, site, current),
    }


# ================= SUPER ADMIN: AI BUILDER CONTROL =================

class AiBuilderSettingsIn(BaseModel):
    daily_limit: Optional[int] = None
    builder_enabled: Optional[bool] = None


@router.get("/website/admin/ai-builder")
def admin_ai_builder_overview(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    conf = _get_ai_config(db)
    limit = _builder_limit(conf)
    rows = []
    schools = (
        db.query(School)
        .filter(School.role != "super_admin")
        .order_by(School.school_name.asc())
        .all()
    )
    for school in schools:
        build = _get_build_row(db, school.id)
        _roll_quota(build)
        site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
        rows.append(
            {
                "school_id": school.id,
                "school_name": school.school_name,
                "is_active": bool(school.is_active),
                "status": build.status or "idle",
                "used_today": int(build.generations_used or 0),
                "total_generations": int(build.total_generations or 0),
                "remaining": max(0, limit - int(build.generations_used or 0)),
                "is_locked": bool(build.is_locked),
                "locked_by": build.locked_by or "",
                "completeness": int(build.completeness or 0),
                "rewrites_used": int(build.rewrites_used or 0),
                "language": (build.language or "English"),
                "tone": (build.tone or "warm"),
                "last_generated_at": build.last_generated_at.isoformat() if build.last_generated_at else None,
                "submitted_at": build.submitted_at.isoformat() if build.submitted_at else None,
                "site_published": bool(site.is_published) if site else False,
                "request_status": (site.request_status if site else "not_requested") or "not_requested",
            }
        )
    db.commit()
    return {
        "configured": bool(conf and conf.api_key),
        "provider_active": bool(conf.is_active) if conf else False,
        "enabled": _builder_enabled(conf),
        "builder_enabled": bool(getattr(conf, "builder_enabled", True)) if conf else True,
        "daily_limit": limit,
        "schools": rows,
        "stats": {
            "total_schools": len(rows),
            "locked": sum(1 for r in rows if r["is_locked"]),
            "submitted": sum(1 for r in rows if r["status"] == "submitted"),
            "used_today": sum(r["used_today"] for r in rows),
        },
    }


@router.put("/website/admin/ai-builder/settings")
def admin_ai_builder_settings(
    body: AiBuilderSettingsIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    conf = _get_ai_config(db)
    if not conf:
        conf = AiProviderConfig()
        db.add(conf)
        db.flush()
    if body.daily_limit is not None:
        conf.daily_limit = max(1, min(int(body.daily_limit), 50))
    if body.builder_enabled is not None:
        conf.builder_enabled = bool(body.builder_enabled)
    db.commit()
    db.refresh(conf)
    return {
        "message": "AI builder settings updated.",
        "enabled": _builder_enabled(conf),
        "daily_limit": _builder_limit(conf),
    }


def _lock_target_school(db: Session, school_id: int) -> School:
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    return school


@router.post("/website/admin/ai-builder/{school_id}/unlock")
def admin_ai_builder_unlock(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    build = _get_build_row(db, school.id)
    build.is_locked = False
    build.locked_by = ""
    build.locked_at = None
    build.usage_date = _utc_day()
    build.generations_used = 0
    db.commit()
    return {"message": f"AI builder unlocked for {school.school_name}. Daily quota reset.", "school_id": school.id}


@router.post("/website/admin/ai-builder/{school_id}/lock")
def admin_ai_builder_lock(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    build = _get_build_row(db, school.id)
    build.is_locked = True
    build.locked_by = "super_admin"
    build.locked_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": f"AI builder locked for {school.school_name}.", "school_id": school.id}


@router.post("/website/admin/ai-builder/{school_id}/reset")
def admin_ai_builder_reset(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    build = _get_build_row(db, school.id)
    build.is_locked = False
    build.locked_by = ""
    build.locked_at = None
    build.status = "idle"
    build.brief_json = "{}"
    build.generated_json = "{}"
    build.generations_used = 0
    build.rewrites_used = 0
    build.rewrite_date = _utc_day()
    build.completeness = 0
    build.usage_date = _utc_day()
    build.submitted_at = None
    db.commit()
    return {"message": f"AI website draft cleared for {school.school_name}.", "school_id": school.id}


@router.get("/website/admin/ai-settings")
def admin_get_ai_settings(
    db: Session = Depends(get_db),
    _: School = Depends(require_super_admin),
):
    return _ai_settings_out(_get_ai_config(db))


@router.put("/website/admin/ai-settings")
def admin_save_ai_settings(
    body: AiSettingsIn,
    db: Session = Depends(get_db),
    _: School = Depends(require_super_admin),
):
    provider = (body.provider or "openai").strip().lower()
    base_default, model_default = default_endpoint(provider)
    conf = _get_ai_config(db)
    if not conf:
        conf = AiProviderConfig()
        db.add(conf)

    conf.provider = provider if provider in PROVIDER_DEFAULTS else "custom"
    conf.model = (body.model or "").strip()[:120] or model_default
    conf.base_url = (body.base_url or "").strip()[:300] or base_default
    conf.is_active = bool(body.is_active)
    if body.builder_enabled is not None:
        conf.builder_enabled = bool(body.builder_enabled)
    if body.daily_limit is not None:
        conf.daily_limit = max(1, min(int(body.daily_limit), 50))
    if body.api_key is not None and body.api_key.strip():
        conf.api_key = body.api_key.strip()[:400]
    if not conf.api_key and body.api_key is not None and not body.api_key.strip():
        raise HTTPException(status_code=400, detail="AI API key cannot be empty.")

    db.commit()
    db.refresh(conf)
    return _ai_settings_out(conf)


@router.post("/website/admin/ai-settings/test")
async def admin_test_ai_settings(
    body: Optional[AiTestIn] = None,
    db: Session = Depends(get_db),
    _: School = Depends(require_super_admin),
):
    """Test AI connectivity — works with unsaved form values, so the key can be
    verified before it is stored."""
    conf = _get_ai_config(db)
    body = body or AiTestIn()

    provider = (body.provider or (conf.provider if conf else "openai") or "openai").strip().lower()
    base_default, model_default = default_endpoint(provider)

    typed_key = (body.api_key or "").strip()
    api_key = typed_key or (conf.api_key if conf else "")
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="Enter an API key to test (or save one in AI settings first).",
        )

    base_url = ((body.base_url or "").strip() or (conf.base_url if conf else "") or base_default).rstrip("/")
    model = ((body.model or "").strip() or (conf.model if conf else "") or model_default)

    brief = {
        "school_name": "EduVault Test School",
        "board": "CBSE",
        "city": "New Delhi",
        "classes": "Nursery to Class XII",
        "subjects": "Science, Commerce, Humanities",
    }
    if (body.prompt or "").strip():
        brief["extra_notes"] = body.prompt.strip()[:500]

    started = time.perf_counter()
    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return {
        "ok": True,
        "provider": provider,
        "provider_label": PROVIDER_LABELS.get(provider, provider),
        "model": model,
        "base_url": base_url,
        "latency_ms": elapsed_ms,
        "using_unsaved_key": bool(typed_key),
        "sample": {
            "tagline": data.get("tagline", ""),
            "hero_title": data.get("hero_title", ""),
            "about_description": (data.get("about_description") or "")[:280],
            "programs": len(data.get("programs") or []),
            "gallery": len(data.get("gallery") or []),
            "faqs": len(data.get("faqs") or []),
        },
        "keys_returned": sorted(list(data.keys()))[:12],
    }


@router.post("/website/admin/{school_id}/ai-generate")
async def admin_ai_generate_school_website(
    school_id: int,
    body: AiBriefIn,
    db: Session = Depends(get_db),
    _: School = Depends(require_super_admin),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")
    conf = _get_ai_config(db)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    created = False
    if not site:
        brand = (body.school_name or school.school_name or "").strip()
        site = SchoolWebsite(
            school_id=school.id,
            slug=_unique_slug(db, brand or f"school-{school.id}", school.id),
            brand_name=brand,
            theme_color=_normalize_theme(body.theme or "royal"),
        )
        db.add(site)
        db.flush()
        created = True

    brief = _brief_from_school(school, site)
    for key, val in body.model_dump().items():
        if isinstance(val, str) and val.strip():
            brief[key] = val.strip()
    if (brief.get("school_name") or "").strip():
        site.brand_name = str(brief["school_name"]).strip()[:180]
    if (body.slug or "").strip():
        site.slug = _unique_slug(db, _slugify(body.slug, site.slug), school.id)

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        if created:
            db.rollback()
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    _apply_ai_content(site, data, brief)
    db.commit()
    db.refresh(site)
    return {"message": "Website content generated with AI.", "site": _site_out(site, school), "generated": data}


# ================= SUPER ADMIN MAIN SAAS WEBSITE CMS =================

DEFAULT_PLATFORM_THEME = "#EE6330"

DEFAULT_SAAS_SITE_CONTENT: Dict[str, Any] = {
    "brand": {
        "name": "EduVault",
        "powered_by": "by SELECTION AIM",
        "footer_powered_by": "Powered by SELECTION AIM",
        "theme": DEFAULT_PLATFORM_THEME,
    },
    "home": {
        "headline_prefix": "Smart",
        "headline_highlight": "School Management",
        "headline_suffix": "Software for Modern Schools",
        "subtitle": "EduVault unites online admissions, student records, attendance, fee receipts, notices, and your official school website on one cloud platform.",
        "primary_cta": "Request Demo",
        "secondary_cta": "Try Live Portal",
        "flow_pills": ["📝 Admissions", "✅ Attendance", "🧾 Fees", "🌐 Website"],
        "campus_kpis": [
            {"value": "500+", "label": "Students"},
            {"value": "96%", "label": "Present"},
            {"value": "14", "label": "Admissions"},
            {"value": "₹2.4L", "label": "Fee Paid"},
        ],
        "trust_strip": [
            {"badge": "CBSE", "name": "Delhi Public International Academy"},
            {"badge": "ICSE", "name": "St. Xavier's Global School"},
            {"badge": "IB", "name": "Greenwood International Academy"},
            {"badge": "K–12", "name": "State & Public Board Campuses"},
        ],
    },
    "features": {
        "heading": "India's Complete Online School Management Software",
        "subtitle": "An end-to-end campus ERP connecting parent enquiries, classrooms, fees, and your official school website.",
        "steps": [
            {"emoji": "🌐", "badge": "STEP 1", "title": "School Website", "desc": "Parent fills admission form"},
            {"emoji": "📝", "badge": "+3 NEW", "title": "Admission Desk", "desc": "1-Click enroll to class"},
            {"emoji": "✅", "badge": "96%", "title": "Daily Attendance", "desc": "Class register in seconds"},
            {"emoji": "🧾", "badge": "PAID", "title": "Fees & Notices", "desc": "Receipts + live circulars"},
        ],
        "campus_cards": [
            {"image": "/images/admissions.jpg", "emoji": "📝", "title": "Admissions Office", "tag": "Enquiry → Enroll"},
            {"image": "/images/classroom.jpg", "emoji": "👩‍🏫", "title": "Smart Classrooms", "tag": "Daily Attendance"},
            {"image": "/images/hero-campus.jpg", "emoji": "🏫", "title": "Official Campus Site", "tag": ".edu.in + Notices"},
        ],
    },
    "websites": {
        "eyebrow": "Managed School Websites",
        "heading": "Official Website Designs for Your Campus",
        "cta_label": "Request Website Setup",
        "themes": [
            {"id": "emerald", "name": "Sample 1", "board": "CBSE", "swatch": "#00703c", "image": "/samples/school-emerald.png"},
            {"id": "crimson", "name": "Sample 2", "board": "ICSE", "swatch": "#9b0c29", "image": "/samples/school-crimson.png"},
            {"id": "royal", "name": "Sample 3", "board": "CBSE", "swatch": "#0d2d52", "image": "/samples/school-royal.png"},
            {"id": "indigo", "name": "Sample 4", "board": "IB", "swatch": "#0b3c63", "image": "/samples/school-indigo.png"},
        ],
    },
    "live_demo": {
        "eyebrow": "Instant Experience",
        "heading": "Schools Already Running on EduVault",
        "login_link_label": "School Login",
        "portals": [],
    },
    "testimonials": {
        "eyebrow": "Client Reviews",
        "heading": "What School Leaders Say",
        "subtitle": "Real feedback from principals, directors and academic heads running their campus on EduVault.",
        "items": [
            {
                "name": "Academic Head",
                "role": "Principal",
                "meta": "CBSE School · New Delhi",
                "rating": 5,
                "quote": "Admissions, attendance and fee receipts moved into one dashboard. Our office saves close to two hours every single day.",
            },
            {
                "name": "School Director",
                "role": "Director",
                "meta": "ICSE School · Lucknow",
                "rating": 5,
                "quote": "The website plus ERP in one subscription was the biggest win — parents apply online and we enroll in one click.",
            },
            {
                "name": "IT Coordinator",
                "role": "Coordinator",
                "meta": "IB School · Bengaluru",
                "rating": 4,
                "quote": "Setup took a single afternoon. Class-wise fee tracking and WhatsApp reminders alone recovered most of our pending dues.",
            },
        ],
    },
    "faqs": {
        "eyebrow": "Questions & Answers",
        "heading": "Frequently Asked Questions",
        "subtitle": "Everything schools ask before moving their campus online with EduVault.",
        "items": [
            {
                "question": "How long does it take to launch our school website?",
                "answer": "Shared details are enough — AI drafts every page in minutes and the EduVault team publishes your site with a live link in 24–48 hours.",
            },
            {
                "question": "Can we use our own school domain name?",
                "answer": "Yes. You can use a free subdomain instantly or connect your own .edu.in / .com domain with DNS verification and free SSL.",
            },
            {
                "question": "Is students' and fee data safe?",
                "answer": "Every school gets an isolated tenant database with role-based access, so staff only see the modules allowed to them.",
            },
            {
                "question": "Does it work on mobile for parents and teachers?",
                "answer": "EduVault is fully responsive — admissions, attendance and fee receipts work smoothly on any phone or tablet.",
            },
            {
                "question": "What is included in the subscription?",
                "answer": "Online admissions, student directory, attendance, fee register with receipts, notices, fee reminder automation and your managed school website.",
            },
            {
                "question": "Can we migrate from Excel sheets or another ERP?",
                "answer": "Yes. Our team imports your existing student and fee records in CSV format during onboarding at no extra cost.",
            },
        ],
    },
    "contact": {
        "eyebrow": "Powered by SELECTION AIM",
        "heading": "Make Your School Smart with EduVault",
        "form_title": "Book a Free School Demo",
        "modal_heading": "Make Your School Smart",
        "modal_highlight": "With EduVault ERP",
        "modal_side_title": "Let's Make Your School Smart",
        "modal_side_desc": "Automate admissions, attendance, fee receipts, and launch your official campus website with SELECTION AIM.",
        "phone": "+91 97952 98080",
        "address": "Gurugram, Near Vatika Chowk, Haryana, India",
        "emails": [
            "info@selectionaim.com",
            "enquiry@selectionaim.com",
            "support@selectionaim.com",
            "business@selectionaim.com",
            "careers@selectionaim.com",
        ],
        "copyright_text": "EduVault · Powered by SELECTION AIM.",
    },
}


def _merge_saas_content(saved: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    merged = copy.deepcopy(DEFAULT_SAAS_SITE_CONTENT)
    if not isinstance(saved, dict):
        return merged
    for section_key, default_section in merged.items():
        incoming = saved.get(section_key)
        if isinstance(incoming, dict):
            for field_key, val in incoming.items():
                if field_key in default_section and val is not None:
                    default_section[field_key] = val
    return merged


def _load_saas_site_row(db: Session) -> tuple[Optional[SaasSiteContent], Dict[str, Any]]:
    row = db.query(SaasSiteContent).filter(SaasSiteContent.site_key == "main").first()
    if not row:
        return None, copy.deepcopy(DEFAULT_SAAS_SITE_CONTENT)
    try:
        parsed = json.loads(row.content_json or "{}")
    except Exception:
        parsed = {}
    return row, _merge_saas_content(parsed)


class SaasSiteContentUpdateIn(BaseModel):
    brand: Optional[Dict[str, Any]] = None
    home: Optional[Dict[str, Any]] = None
    features: Optional[Dict[str, Any]] = None
    websites: Optional[Dict[str, Any]] = None
    live_demo: Optional[Dict[str, Any]] = None
    contact: Optional[Dict[str, Any]] = None


class SaasDemoEnquiryIn(BaseModel):
    name: str
    school_name: Optional[str] = ""
    phone: str
    email: Optional[str] = ""


class SaasDemoEnquiryUpdateIn(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None


WEBSITE_SAMPLE_THEMES: List[Dict[str, Any]] = [
    {
        "id": "emerald",
        "label": "Sample 1",
        "tag": "Sample 1 · CBSE",
        "swatch": "#00703c",
        "accent": "#facc15",
        "image": "/samples/school-emerald.png",
        "desc": "Clean white & heritage green layout with announcement ticker, campus slider, academics showcase and admissions banner.",
    },
    {
        "id": "crimson",
        "label": "Sample 2",
        "tag": "Sample 2 · ICSE",
        "swatch": "#9b0c29",
        "accent": "#facc15",
        "image": "/samples/school-crimson.png",
        "desc": "Bold crimson international layout with hero admission form, lab cards, parent reviews and FAQ accordion.",
    },
    {
        "id": "royal",
        "label": "Sample 3",
        "tag": "Sample 3 · CBSE",
        "swatch": "#0d2d52",
        "accent": "#ea9c46",
        "image": "/samples/school-royal.png",
        "desc": "Deep navy portal bar, warm amber campus showcase, institutional serif header and clean footer.",
    },
    {
        "id": "indigo",
        "label": "Sample 4",
        "tag": "Sample 4 · IB",
        "swatch": "#0b3c63",
        "accent": "#b91c1c",
        "image": "/samples/school-indigo.png",
        "desc": "Prussian navy & crimson campus portal with enquiry form, vision grid, circulars and achievers.",
    },
]


@router.get("/public/website-samples")
def get_public_website_samples(db: Session = Depends(get_db)):
    """Single source of truth: sample website themes + live demo portals.

    Consumed by the Super Admin SaaS landing page AND the client dashboard
    "Sample Website & Color" tab, so both render identical, dynamic data.
    """
    schools = (
        db.query(School)
        .filter(School.role != "super_admin", School.is_active.is_(True))
        .order_by(School.school_name.asc())
        .all()
    )
    portals = [
        {
            "tag": f"{s.board or 'CBSE'} · {s.city or 'India'}",
            "name": s.school_name,
            "email": s.email,
            "pass": "demo123",
            "role": "school",
        }
        for s in schools
    ]
    admin = (
        db.query(School)
        .filter(School.role == "super_admin", School.is_active.is_(True))
        .first()
    )
    if admin:
        portals.append(
            {
                "tag": "Super Admin",
                "name": "Campus & Domain Desk",
                "email": admin.email,
                "pass": "admin123",
                "role": "super_admin",
            }
        )

    sites = {w.school_id: w for w in db.query(SchoolWebsite).all()}
    student_counts = dict(
        db.query(Student.school_id, func.count(Student.id)).group_by(Student.school_id).all()
    )
    related_schools = [
        {
            "id": s.id,
            "name": s.school_name,
            "board": s.board or "CBSE",
            "city": s.city or "India",
            "slug": (sites.get(s.id).slug if sites.get(s.id) else "") or "",
            "students": int(student_counts.get(s.id, 0)),
            "is_published": bool(sites.get(s.id).is_published) if sites.get(s.id) else False,
            "theme_color": (sites.get(s.id).theme_color if sites.get(s.id) else "emerald") or "emerald",
        }
        for s in schools
    ]

    preview_slug = ""
    if schools:
        site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == schools[0].id).first()
        preview_slug = (site.slug if site else "") or ""

    return {
        "samples": WEBSITE_SAMPLE_THEMES,
        "portals": portals,
        "schools": related_schools,
        "preview_slug": preview_slug or (related_schools[0]["slug"] if related_schools else ""),
    }


def _normalize_platform_theme(value: Any) -> str:
    """Single source of truth for the platform (Super Admin) brand theme.

    Stored as `brand.theme` in the SaaS site CMS so every dashboard — Super Admin
    and every tenant school — reads the exact same colour.
    """
    raw = str(value or "").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", raw):
        return raw.lower()
    return DEFAULT_PLATFORM_THEME


def _platform_theme(db: Session) -> Dict[str, str]:
    _, content = _load_saas_site_row(db)
    brand = content.get("brand") or {}
    return {
        "theme_color": _normalize_platform_theme(brand.get("theme")),
        "brand_name": str(brand.get("name") or "EduVault"),
    }


@router.get("/public/app-theme")
def get_public_app_theme(db: Session = Depends(get_db)):
    """Public platform theme — lets every dashboard follow the Super Admin brand colour."""
    return _platform_theme(db)


@router.get("/public/saas-site")
def get_public_saas_site(db: Session = Depends(get_db)):
    row, content = _load_saas_site_row(db)
    return {
        "content": content,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
    }


@router.post("/public/saas-demo-request")
def submit_public_saas_demo_request(
    body: SaasDemoEnquiryIn,
    db: Session = Depends(get_db),
):
    if not body.name.strip() or not body.phone.strip():
        raise HTTPException(status_code=400, detail="Name and mobile number are required.")
    item = SaasDemoEnquiry(
        name=body.name.strip()[:140],
        school_name=(body.school_name or "").strip()[:180],
        phone=body.phone.strip()[:40],
        email=(body.email or "").strip()[:160],
        status="new",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {
        "id": item.id,
        "message": "Demo request submitted! Our SELECTION AIM team will contact you shortly.",
    }


@router.get("/website/admin/saas-site")
def admin_get_saas_site(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_saas_website")),
):
    row, content = _load_saas_site_row(db)
    return {
        "content": content,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
    }


@router.put("/website/admin/saas-site")
def admin_update_saas_site(
    body: SaasSiteContentUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_saas_website")),
):
    row, current = _load_saas_site_row(db)
    incoming = body.model_dump(exclude_none=True)
    for section_key, section_data in incoming.items():
        if section_key in current and isinstance(section_data, dict):
            current[section_key].update(section_data)
    if isinstance(current.get("brand"), dict):
        current["brand"]["theme"] = _normalize_platform_theme(current["brand"].get("theme"))

    serialized = json.dumps(current, ensure_ascii=False)
    if not row:
        row = SaasSiteContent(site_key="main", content_json=serialized)
        db.add(row)
    else:
        row.content_json = serialized
    db.commit()
    db.refresh(row)
    return {
        "content": current,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "message": "Main SaaS website content updated.",
    }


@router.post("/website/admin/saas-site/reset")
def admin_reset_saas_site(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_saas_website")),
):
    row = db.query(SaasSiteContent).filter(SaasSiteContent.site_key == "main").first()
    fresh = copy.deepcopy(DEFAULT_SAAS_SITE_CONTENT)
    serialized = json.dumps(fresh, ensure_ascii=False)
    if not row:
        row = SaasSiteContent(site_key="main", content_json=serialized)
        db.add(row)
    else:
        row.content_json = serialized
    db.commit()
    db.refresh(row)
    return {
        "content": fresh,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "message": "Main SaaS website reset to defaults.",
    }


@router.get("/website/admin/demo-requests")
def admin_list_demo_requests(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_leads")),
):
    rows = db.query(SaasDemoEnquiry).order_by(SaasDemoEnquiry.created_at.desc()).limit(100).all()
    return {
        "items": [
            {
                "id": r.id,
                "name": r.name,
                "school_name": r.school_name or "",
                "phone": r.phone,
                "email": r.email or "",
                "status": r.status or "new",
                "notes": r.notes or "",
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


@router.put("/website/admin/demo-requests/{enquiry_id}")
def admin_update_demo_request(
    enquiry_id: int,
    body: SaasDemoEnquiryUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_leads")),
):
    row = db.query(SaasDemoEnquiry).filter(SaasDemoEnquiry.id == enquiry_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Demo request not found.")
    if body.status in {"new", "contacted", "demo_done", "closed"}:
        row.status = body.status
    if body.notes is not None:
        row.notes = body.notes.strip()[:500]
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "status": row.status,
        "notes": row.notes or "",
    }


@router.delete("/website/admin/demo-requests/{enquiry_id}")
def admin_delete_demo_request(
    enquiry_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_leads")),
):
    row = db.query(SaasDemoEnquiry).filter(SaasDemoEnquiry.id == enquiry_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Demo request not found.")
    db.delete(row)
    db.commit()
    return {"deleted": True, "id": enquiry_id}


# ================= SUPER ADMIN TEAM RBAC & DATABASE CONTROL =================

class TeamMemberCreateIn(BaseModel):
    name: str
    email: str
    password: str
    role_label: str = "manager"
    permissions: Optional[Dict[str, bool]] = None


class TeamMemberUpdateIn(BaseModel):
    name: Optional[str] = None
    role_label: Optional[str] = None
    permissions: Optional[Dict[str, bool]] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None


def _member_out(m: AdminTeamMember) -> dict:
    return {
        "id": m.id,
        "name": m.name,
        "email": m.email,
        "role_label": m.role_label or "manager",
        "permissions": parse_permissions(m.permissions_json, m.role_label),
        "is_active": bool(m.is_active),
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


@router.get("/website/admin/team")
def admin_list_team_members(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_team")),
):
    rows = db.query(AdminTeamMember).order_by(AdminTeamMember.created_at.desc()).all()
    return {
        "items": [_member_out(r) for r in rows],
        "presets": ROLE_PERM_PRESETS,
    }


@router.post("/website/admin/team")
def admin_create_team_member(
    body: TeamMemberCreateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_team")),
):
    name = (body.name or "").strip()[:140]
    email = (body.email or "").strip().lower()[:160]
    role_label = (body.role_label or "manager").strip().lower()
    if role_label not in ROLE_PERM_PRESETS:
        role_label = "manager"
    if not name or not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid name and email are required.")
    if len(body.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    if (
        db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first()
        or db.query(School).filter(School.email == email).first()
    ):
        raise HTTPException(status_code=409, detail="Email is already in use.")

    perms = dict(ROLE_PERM_PRESETS[role_label])
    if isinstance(body.permissions, dict):
        for k in ALL_ADMIN_PERMS:
            if k in body.permissions:
                perms[k] = bool(body.permissions[k])

    member = AdminTeamMember(
        name=name,
        email=email,
        password_hash=hash_password(body.password),
        role_label=role_label,
        permissions_json=json.dumps(perms),
        is_active=True,
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    return _member_out(member)


@router.put("/website/admin/team/{member_id}")
def admin_update_team_member(
    member_id: int,
    body: TeamMemberUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_team")),
):
    member = db.query(AdminTeamMember).filter(AdminTeamMember.id == member_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Team member not found.")
    if body.name is not None and body.name.strip():
        member.name = body.name.strip()[:140]
    if body.role_label is not None and body.role_label.strip().lower() in ROLE_PERM_PRESETS:
        member.role_label = body.role_label.strip().lower()
    if isinstance(body.permissions, dict):
        cur = parse_permissions(member.permissions_json, member.role_label)
        for k in ALL_ADMIN_PERMS:
            if k in body.permissions:
                cur[k] = bool(body.permissions[k])
        member.permissions_json = json.dumps(cur)
    if body.is_active is not None:
        member.is_active = bool(body.is_active)
    if body.password is not None and body.password.strip():
        if len(body.password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        member.password_hash = hash_password(body.password.strip())
    db.commit()
    db.refresh(member)
    return _member_out(member)


@router.delete("/website/admin/team/{member_id}")
def admin_delete_team_member(
    member_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_team")),
):
    member = db.query(AdminTeamMember).filter(AdminTeamMember.id == member_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Team member not found.")
    db.delete(member)
    db.commit()
    return {"deleted": True, "id": member_id}


@router.get("/website/admin/db-overview")
def admin_db_overview(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_db")),
):
    if engine.dialect.name == "postgresql":
        try:
            size_kb = round(float(db.execute(text("SELECT pg_database_size(current_database())")).scalar() or 0) / 1024, 1)
        except Exception:
            size_kb = 0.0
        engine_label = "PostgreSQL"
    else:
        db_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "school_erp.db"))
        size_kb = round(os.path.getsize(db_path) / 1024, 1) if os.path.exists(db_path) else 0.0
        engine_label = "SQLite"
    return {
        "engine": engine_label,
        "size_kb": size_kb,
        "tables": {
            "schools": db.query(School).filter(School.role != "super_admin").count(),
            "websites": db.query(SchoolWebsite).count(),
            "students": db.query(Student).count(),
            "admissions": db.query(AdmissionApplication).count(),
            "attendance": db.query(AttendanceRecord).count(),
            "fees": db.query(FeePayment).count(),
            "notices": db.query(SchoolNotice).count(),
            "demo_leads": db.query(SaasDemoEnquiry).count(),
            "team_members": db.query(AdminTeamMember).count(),
        },
    }


@router.get("/website/admin/db-backup")
def admin_db_backup(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_db")),
):
    _, saas_content = _load_saas_site_row(db)
    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "saas_site": saas_content,
        "schools": [
            {
                "id": s.id,
                "school_name": s.school_name,
                "principal_name": s.principal_name,
                "email": s.email,
                "phone": s.phone,
                "city": s.city,
                "board": s.board,
                "is_active": s.is_active,
            }
            for s in db.query(School).filter(School.role != "super_admin").all()
        ],
        "websites": [_site_out(w) for w in db.query(SchoolWebsite).all()],
        "demo_leads": [
            {
                "id": r.id,
                "name": r.name,
                "school_name": r.school_name,
                "phone": r.phone,
                "email": r.email,
                "status": r.status,
            }
            for r in db.query(SaasDemoEnquiry).all()
        ],
        "team_members": [_member_out(m) for m in db.query(AdminTeamMember).all()],
    }


# ================= SUPER ADMIN: CLIENT ACCESS / USER CONTROL =================

CLIENT_DESIGNATIONS = {
    "owner": "Owner",
    "school_admin": "School Admin",
    "coordinator": "Coordinator",
    "teacher": "Teacher",
    "accountant": "Accountant",
    "viewer": "Viewer",
}

DESIGNATION_PRESETS = {
    "school_admin": {"manage_students": True, "manage_fees": True, "manage_attendance": True, "manage_materials": True, "manage_diary": True, "manage_website": True},
    "coordinator": {"manage_students": True, "manage_fees": False, "manage_attendance": True, "manage_materials": True, "manage_diary": True, "manage_website": False},
    "teacher": {"manage_students": False, "manage_fees": False, "manage_attendance": True, "manage_materials": True, "manage_diary": True, "manage_website": False},
    "accountant": {"manage_students": False, "manage_fees": True, "manage_attendance": False, "manage_materials": False, "manage_diary": False, "manage_website": False},
    "viewer": {"manage_students": False, "manage_fees": False, "manage_attendance": False, "manage_materials": False, "manage_diary": False, "manage_website": False},
}


class ClientStaffUpdateIn(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    role_label: Optional[str] = None
    subject: Optional[str] = None
    password: Optional[str] = None
    is_active: Optional[bool] = None
    permissions: Optional[Dict[str, Any]] = None


class ClientStatusIn(BaseModel):
    is_active: bool


def _staff_out(m: SchoolStaffMember, school: Optional[School] = None) -> dict:
    perms: Dict[str, Any] = {}
    try:
        raw = json.loads(m.permissions_json or "{}")
        if isinstance(raw, dict):
            perms = {str(k): bool(v) for k, v in raw.items()}
    except Exception:
        perms = {}
    return {
        "user_id": m.id,
        "user_key": f"s{m.id}",
        "school_id": m.school_id,
        "school_name": school.school_name if school else "",
        "name": m.name,
        "email": m.email or "",
        "phone": m.phone or "",
        "designation": m.role_label or "teacher",
        "designation_label": CLIENT_DESIGNATIONS.get(m.role_label or "teacher", "Teacher"),
        "department": m.subject or "",
        "permissions": perms,
        "can_read": True,
        "can_write": bool(perms.get("manage_attendance") or perms.get("manage_materials") or perms.get("manage_students") or perms.get("manage_fees")),
        "can_update": bool(perms.get("manage_students") or perms.get("manage_website")),
        "can_delete": bool(perms.get("manage_students")) and (m.role_label == "school_admin"),
        "is_active": bool(m.is_active),
        "is_owner": False,
        "created_by": m.created_by or "",
        "created_at": m.created_at.isoformat() if m.created_at else None,
    }


def _owner_out(school: School) -> dict:
    return {
        "user_id": None,
        "user_key": f"owner-{school.id}",
        "school_id": school.id,
        "school_name": school.school_name,
        "name": school.principal_name or school.school_name,
        "email": school.email or "",
        "phone": school.phone or "",
        "designation": "owner",
        "designation_label": "Owner",
        "department": "Management",
        "permissions": {k: True for k in
                        ["manage_students", "manage_fees", "manage_attendance", "manage_materials",
                         "manage_diary", "manage_website"]},
        "can_read": True,
        "can_write": True,
        "can_update": True,
        "can_delete": True,
        "is_active": bool(school.is_active),
        "is_owner": True,
        "created_by": "self",
        "created_at": school.created_at.isoformat() if school.created_at else None,
    }


@router.get("/website/admin/clients-access")
def admin_clients_access(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Every client (school) with its owner + all staff users/designations."""
    schools = (
        db.query(School)
        .filter(School.role != "super_admin")
        .order_by(School.school_name.asc())
        .all()
    )
    school_map = {s.id: s for s in schools}
    staff_rows = (
        db.query(SchoolStaffMember)
        .order_by(SchoolStaffMember.name.asc())
        .all()
    )
    staff_by_school: Dict[int, list] = {}
    for m in staff_rows:
        staff_by_school.setdefault(m.school_id, []).append(_staff_out(m, school_map.get(m.school_id)))

    sites = {s.school_id: s for s in db.query(SchoolWebsite).all()}
    student_counts = dict(
        db.query(Student.school_id, func.count(Student.id)).group_by(Student.school_id).all()
    )
    adm_counts = dict(
        db.query(AdmissionApplication.school_id, func.count(AdmissionApplication.id))
        .group_by(AdmissionApplication.school_id)
        .all()
    )

    clients = []
    all_users = []
    for sch in schools:
        site = sites.get(sch.id)
        combined = [_owner_out(sch)] + staff_by_school.get(sch.id, [])
        all_users.extend(combined)
        clients.append(
            {
                "school": {
                    "id": sch.id,
                    "school_name": sch.school_name,
                    "principal_name": sch.principal_name,
                    "email": sch.email,
                    "phone": sch.phone or "",
                    "city": sch.city or "",
                    "board": sch.board or "CBSE",
                    "is_active": bool(sch.is_active),
                    "affiliation_no": sch.affiliation_no or "",
                    "school_code": sch.school_code or "",
                    "created_at": sch.created_at.isoformat() if sch.created_at else None,
                    "student_count": int(student_counts.get(sch.id, 0)),
                    "admission_count": int(adm_counts.get(sch.id, 0)),
                },
                "website": {
                    "is_published": bool(site.is_published) if site else False,
                    "slug": site.slug if site else "",
                    "theme_color": (site.theme_color if site else "royal") or "royal",
                    "custom_domain": (site.custom_domain if site else "") or "",
                    "domain_status": (site.domain_status if site else "none") or "none",
                    "requested_domain": (site.requested_domain if site else "") or "",
                    "requested_theme": (site.requested_theme if site else "royal") or "royal",
                    "dns_record_type": (site.dns_record_type if site else "CNAME") or "CNAME",
                    "dns_host": (site.dns_host if site else "www") or "www",
                    "dns_target": (site.dns_target if site else DNS_DEFAULT_TARGET) or DNS_DEFAULT_TARGET,
                    "dns_verified_at": site.dns_verified_at.isoformat() if site and site.dns_verified_at else None,
                    "dns_last_check": _json_safe(site.dns_last_check_json) if site else {},
                },
                "users": combined,
                "user_count": len(combined),
                "active_count": sum(1 for u in combined if u["is_active"]),
                "disabled_count": sum(1 for u in combined if not u["is_active"]),
            }
        )

    summary = {
        "total_clients": len(clients),
        "total_users": len(all_users),
        "active_users": sum(1 for u in all_users if u["is_active"]),
        "disabled_users": sum(1 for u in all_users if not u["is_active"]),
        "owners": sum(1 for u in all_users if u["designation"] == "owner"),
        "school_admins": sum(1 for u in all_users if u["designation"] == "school_admin"),
        "teachers": sum(1 for u in all_users if u["designation"] == "teacher"),
    }
    return {
        "summary": summary,
        "clients": clients,
        "users": all_users,
        "designations": [{"id": k, "label": v} for k, v in CLIENT_DESIGNATIONS.items()],
        "presets": DESIGNATION_PRESETS,
    }


@router.put("/website/admin/clients-users/{user_id}")
def admin_update_client_user(
    user_id: int,
    body: ClientStaffUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    m = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == user_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Client user not found.")
    if body.name is not None and body.name.strip():
        m.name = body.name.strip()[:140]
    if body.email is not None and body.email.strip():
        new_email = body.email.strip().lower()[:160]
        clash = (
            db.query(SchoolStaffMember)
            .filter(SchoolStaffMember.email == new_email, SchoolStaffMember.id != m.id)
            .first()
        )
        if clash:
            raise HTTPException(status_code=400, detail="Email already used by another user.")
        m.email = new_email
    if body.phone is not None:
        m.phone = body.phone.strip()[:40]
    if body.role_label is not None and body.role_label.strip().lower() in CLIENT_DESIGNATIONS:
        new_role = body.role_label.strip().lower()
        if new_role != "owner":
            if new_role != m.role_label and body.permissions is None:
                m.permissions_json = json.dumps(DESIGNATION_PRESETS.get(new_role, {}))
            m.role_label = new_role
    if body.subject is not None:
        m.subject = body.subject.strip()[:80]
    if body.permissions is not None:
        m.permissions_json = json.dumps({k: bool(v) for k, v in body.permissions.items()})
    if body.is_active is not None:
        m.is_active = bool(body.is_active)
    if body.password:
        if len(body.password) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        m.password_hash = hash_password(body.password)
    db.commit()
    db.refresh(m)
    school = db.query(School).filter(School.id == m.school_id).first()
    return _staff_out(m, school)


@router.delete("/website/admin/clients-users/{user_id}")
def admin_delete_client_user(
    user_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    m = db.query(SchoolStaffMember).filter(SchoolStaffMember.id == user_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Client user not found.")
    db.delete(m)
    db.commit()
    return {"deleted": True, "id": user_id}


@router.put("/website/admin/clients/{school_id}/status")
def admin_set_client_status(
    school_id: int,
    body: ClientStatusIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    school.is_active = bool(body.is_active)
    db.commit()
    return {
        "school_id": school.id,
        "school_name": school.school_name,
        "is_active": bool(school.is_active),
    }


# ================= MVP: CLIENT PROVISIONING & CONTROL =================

class AdminClientCreateIn(BaseModel):
    school_name: str
    owner_name: str
    email: str
    password: Optional[str] = None
    phone: Optional[str] = ""
    city: Optional[str] = ""
    board: Optional[str] = "CBSE"


class AdminClientProfileIn(BaseModel):
    school_name: Optional[str] = None
    principal_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    board: Optional[str] = None
    affiliation_no: Optional[str] = None
    school_code: Optional[str] = None


class ClientPasswordResetIn(BaseModel):
    password: Optional[str] = None


class AdminClientWebsiteIn(BaseModel):
    is_published: Optional[bool] = None
    slug: Optional[str] = None
    custom_domain: Optional[str] = None
    domain_status: Optional[str] = None
    theme_color: Optional[str] = None


def _digits(n: int) -> str:
    return "".join(str(uuid.uuid4().int)[i] for i in range(n))


def _email_taken(db: Session, email: str) -> bool:
    return bool(
        db.query(School).filter(School.email == email).first()
        or db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first()
        or db.query(SchoolStaffMember).filter(SchoolStaffMember.email == email).first()
    )


@router.post("/website/admin/clients")
def admin_create_client(
    body: AdminClientCreateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Provision a new client school with its owner login (1 step)."""
    name = (body.school_name or "").strip()[:180]
    owner = (body.owner_name or "").strip()[:120]
    email = (body.email or "").strip().lower()[:160]
    if not name or not owner:
        raise HTTPException(status_code=400, detail="School name and owner name are required.")
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Valid owner email is required.")
    if _email_taken(db, email):
        raise HTTPException(status_code=409, detail="This email is already used by another account.")

    password = (body.password or "").strip() or f"EduVault@{_digits(6)}"
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    school = School(
        school_name=name,
        principal_name=owner,
        email=email,
        password_hash=hash_password(password),
        phone=(body.phone or "").strip()[:40],
        city=(body.city or "").strip()[:100],
        board=(body.board or "CBSE").strip()[:60],
        role="school",
        is_active=True,
    )
    db.add(school)
    db.commit()
    db.refresh(school)
    return {
        "school": {
            "id": school.id,
            "school_name": school.school_name,
            "principal_name": school.principal_name,
            "email": school.email,
            "phone": school.phone or "",
            "city": school.city or "",
            "board": school.board or "CBSE",
            "is_active": bool(school.is_active),
            "student_count": 0,
            "admission_count": 0,
        },
        "login_email": email,
        "temp_password": password,
        "message": f"{school.school_name} created. Share the login credentials with the school.",
    }


@router.put("/website/admin/clients/{school_id}/profile")
def admin_update_client_profile(
    school_id: int,
    body: AdminClientProfileIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    if body.school_name is not None and body.school_name.strip():
        school.school_name = body.school_name.strip()[:180]
    if body.principal_name is not None and body.principal_name.strip():
        school.principal_name = body.principal_name.strip()[:120]
    if body.email is not None and body.email.strip():
        new_email = body.email.strip().lower()[:160]
        if "@" not in new_email:
            raise HTTPException(status_code=400, detail="Valid email is required.")
        if new_email != school.email and _email_taken(db, new_email):
            raise HTTPException(status_code=409, detail="This email is already used by another account.")
        school.email = new_email
    if body.phone is not None:
        school.phone = body.phone.strip()[:40]
    if body.city is not None:
        school.city = body.city.strip()[:100]
    if body.board is not None:
        school.board = (body.board.strip() or "CBSE")[:60]
    if body.affiliation_no is not None:
        school.affiliation_no = body.affiliation_no.strip()[:80]
    if body.school_code is not None:
        school.school_code = body.school_code.strip()[:60]
    db.commit()
    db.refresh(school)
    return {
        "id": school.id,
        "school_name": school.school_name,
        "principal_name": school.principal_name,
        "email": school.email,
        "phone": school.phone or "",
        "city": school.city or "",
        "board": school.board or "CBSE",
        "affiliation_no": school.affiliation_no or "",
        "school_code": school.school_code or "",
        "message": "School profile updated.",
    }


@router.post("/website/admin/clients/{school_id}/reset-password")
def admin_reset_client_password(
    school_id: int,
    body: ClientPasswordResetIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    password = (body.password or "").strip() or f"EduVault@{_digits(6)}"
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    school.password_hash = hash_password(password)
    db.commit()
    return {
        "school_id": school.id,
        "login_email": school.email,
        "temp_password": password,
        "message": "Owner password reset. Share the new credentials securely.",
    }


@router.put("/website/admin/clients/{school_id}/website")
def admin_quick_update_client_website(
    school_id: int,
    body: AdminClientWebsiteIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Light website control — publish, slug, domain, theme. Never touches page content."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()

    if body.slug is not None and body.slug.strip():
        clean_slug = _slugify(body.slug.strip(), f"school-{school.id}")
        if len(clean_slug) < 3:
            raise HTTPException(status_code=400, detail="Website slug must be at least 3 characters.")
        clash = (
            db.query(SchoolWebsite)
            .filter(SchoolWebsite.slug == clean_slug, SchoolWebsite.school_id != school.id)
            .first()
        )
        if clash:
            raise HTTPException(status_code=409, detail=f"URL '/school/{clean_slug}' is already taken.")
    else:
        fallback = _slugify(school.school_name or "", f"school-{school.id}")
        clean_slug = _slugify(site.slug if site else fallback, fallback)

    if not site:
        site = SchoolWebsite(
            school_id=school.id,
            slug=clean_slug,
            brand_name=school.school_name,
            request_status="not_requested",
        )
        db.add(site)

    site.slug = clean_slug
    if body.is_published is not None:
        site.is_published = bool(body.is_published)
        site.request_status = "published" if site.is_published else "in_progress"
    if body.custom_domain is not None:
        prev_domain = (site.custom_domain or "").strip()
        site.custom_domain = _clean_domain(body.custom_domain)
        if not site.custom_domain:
            site.domain_status = "none"
        else:
            if site.custom_domain != prev_domain or not (site.dns_host or "").strip():
                labels = [p for p in site.custom_domain.split(".") if p]
                site.dns_host = labels[0] if len(labels) > 2 else "@"
                site.dns_verified_at = None
                site.dns_last_check_json = "{}"
            if site.domain_status in ("", "none") or site.custom_domain != prev_domain:
                site.domain_status = "pending_dns"
    if body.domain_status is not None:
        site.domain_status = body.domain_status if body.domain_status in ALLOWED_DOMAIN_STATUS else site.domain_status
        if not site.custom_domain:
            site.domain_status = "none"
    if body.theme_color is not None:
        site.theme_color = _normalize_theme(body.theme_color)

    db.commit()
    db.refresh(site)
    return {
        "school_id": school.id,
        "slug": site.slug,
        "is_published": bool(site.is_published),
        "request_status": site.request_status,
        "custom_domain": site.custom_domain or "",
        "domain_status": site.domain_status or "none",
        "theme_color": site.theme_color or "royal",
        "dns_record_type": site.dns_record_type or "CNAME",
        "dns_host": site.dns_host or "www",
        "dns_target": site.dns_target or DNS_DEFAULT_TARGET,
        "dns_verified_at": site.dns_verified_at.isoformat() if site.dns_verified_at else None,
        "message": "Website settings updated.",
    }


class AdminClientDnsIn(BaseModel):
    custom_domain: Optional[str] = None
    dns_record_type: Optional[str] = "CNAME"
    dns_host: Optional[str] = None
    dns_target: Optional[str] = None


DNS_DEFAULT_TARGET = "schools.eduvault.in"


def _resolve_host(name: str) -> list[str]:
    """Resolve a hostname to a de-duplicated sorted list of IPs."""
    import socket

    try:
        infos = socket.getaddrinfo(name, None)
    except Exception:
        return []
    return sorted({ai[4][0] for ai in infos})


@router.put("/website/admin/clients/{school_id}/dns")
def admin_save_client_dns(
    school_id: int,
    body: AdminClientDnsIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Configure the CNAME / A record that maps a school domain to our platform."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = SchoolWebsite(
            school_id=school.id,
            slug=_slugify(school.school_name or "", f"school-{school.id}"),
            brand_name=school.school_name,
            request_status="not_requested",
        )
        db.add(site)

    record_type = (body.dns_record_type or "CNAME").strip().upper()
    if record_type not in {"CNAME", "A"}:
        raise HTTPException(status_code=400, detail="Record type must be CNAME or A.")

    domain = _clean_domain(body.custom_domain if body.custom_domain is not None else site.custom_domain)
    target = (body.dns_target or site.dns_target or DNS_DEFAULT_TARGET).strip().lower()[:180]

    if domain and record_type == "A":
        if not re.fullmatch(r"(\d{1,3}\.){3}\d{1,3}", target):
            raise HTTPException(status_code=400, detail="A record target must be an IPv4 address.")

    host = (body.dns_host or site.dns_host or "www").strip().lower()[:120]
    if domain and host in ("", "@"):
        host = "@"

    changed = (
        (site.custom_domain or "") != domain
        or (site.dns_record_type or "CNAME") != record_type
        or (site.dns_host or "www") != host
        or (site.dns_target or DNS_DEFAULT_TARGET) != (target or DNS_DEFAULT_TARGET)
    )

    site.custom_domain = domain
    site.dns_record_type = record_type
    site.dns_host = host
    site.dns_target = target or DNS_DEFAULT_TARGET
    if changed:
        site.dns_verified_at = None
        site.dns_last_check_json = "{}"
    if not domain:
        site.domain_status = "none"
        site.dns_verified_at = None
        site.dns_last_check_json = "{}"
    elif changed or site.domain_status in (None, "", "none"):
        site.domain_status = "pending_dns"

    db.commit()
    db.refresh(site)
    return {
        "school_id": school.id,
        "custom_domain": site.custom_domain or "",
        "dns_record_type": site.dns_record_type or "CNAME",
        "dns_host": site.dns_host or "www",
        "dns_target": site.dns_target or DNS_DEFAULT_TARGET,
        "domain_status": site.domain_status or "none",
        "dns_verified_at": site.dns_verified_at.isoformat() if site.dns_verified_at else None,
        "message": "DNS configuration saved.",
    }


@router.post("/website/admin/clients/{school_id}/dns/verify")
def admin_verify_client_dns(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Live-check the school's DNS. Marks the domain verified when records match."""
    import time as _time

    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site or not (site.custom_domain or "").strip():
        raise HTTPException(status_code=400, detail="Add a custom domain before verifying DNS.")

    started = _time.perf_counter()
    domain_ips = _resolve_host(site.custom_domain)
    target = (site.dns_target or DNS_DEFAULT_TARGET).strip().lower()
    target_ips = _resolve_host(target) if target else []
    elapsed_ms = int((_time.perf_counter() - started) * 1000)

    matched = sorted(set(domain_ips) & set(target_ips))
    if (site.dns_record_type or "CNAME").upper() == "A":
        ok = bool(domain_ips) and target in domain_ips
    else:
        ok = bool(domain_ips) and bool(target_ips) and bool(matched)

    now = datetime.now(timezone.utc)
    result = {
        "checked_at": now.isoformat(),
        "elapsed_ms": elapsed_ms,
        "record_type": (site.dns_record_type or "CNAME").upper(),
        "host": site.dns_host or "www",
        "target": target,
        "domain_ips": domain_ips,
        "target_ips": target_ips,
        "matched_ips": matched,
        "ok": ok,
        "message": (
            "DNS is correctly mapped and pointing to EduVault."
            if ok
            else "DNS not mapped yet — records are missing or still propagating."
        ),
    }
    site.dns_last_check_json = json.dumps(result, ensure_ascii=False)
    site.domain_status = "verified_ssl" if ok else "pending_dns"
    site.dns_verified_at = now if ok else None
    db.commit()

    return {**result, "domain_status": site.domain_status}


# ================= SUPER ADMIN FULL CONTROL ENDPOINTS =================

@router.get("/website/admin/all")
def admin_list_all_school_websites(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    schools = (
        db.query(School)
        .filter(School.role != "super_admin")
        .order_by(School.created_at.desc())
        .all()
    )
    sites = {s.school_id: s for s in db.query(SchoolWebsite).all()}
    student_counts = dict(
        db.query(Student.school_id, func.count(Student.id)).group_by(Student.school_id).all()
    )
    adm_counts = dict(
        db.query(AdmissionApplication.school_id, func.count(AdmissionApplication.id))
        .group_by(AdmissionApplication.school_id)
        .all()
    )

    items = []
    for sch in schools:
        s = sites.get(sch.id)
        site_data = _site_out(s, sch) if s else _default_payload(sch)
        items.append({
            "school": {
                "id": sch.id,
                "school_name": sch.school_name,
                "principal_name": sch.principal_name,
                "email": sch.email,
                "phone": sch.phone or "",
                "city": sch.city or "",
                "board": sch.board or "CBSE",
                "student_count": int(student_counts.get(sch.id, 0)),
                "admission_count": int(adm_counts.get(sch.id, 0)),
            },
            "website": site_data,
        })

    summary = {
        "total_schools": len(items),
        "pending_requests": sum(1 for x in items if x["website"]["request_status"] in ("requested", "in_progress")),
        "live_websites": sum(1 for x in items if x["website"]["is_published"]),
        "custom_domains": sum(1 for x in items if x["website"].get("custom_domain")),
    }
    return {"summary": summary, "items": items}


@router.put("/website/admin/{school_id}")
def admin_save_school_website(
    school_id: int,
    body: AdminSchoolWebsiteIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")

    brand = (body.brand_name or school.school_name or "").strip()
    clean_slug = _slugify(body.slug or brand, f"school-{school.id}")
    if len(clean_slug) < 3:
        raise HTTPException(status_code=400, detail="Website slug must be at least 3 characters.")

    conflict = (
        db.query(SchoolWebsite)
        .filter(SchoolWebsite.slug == clean_slug, SchoolWebsite.school_id != school.id)
        .first()
    )
    if conflict:
        raise HTTPException(status_code=409, detail=f"URL '/school/{clean_slug}' is already used by another school.")

    theme = _normalize_theme(body.theme_color)
    req_status = body.request_status if body.request_status in ALLOWED_REQ_STATUS else ("published" if body.is_published else "in_progress")
    if body.is_published:
        req_status = "published"

    custom_dom = _clean_domain(body.custom_domain)
    dom_status = body.domain_status if body.domain_status in ALLOWED_DOMAIN_STATUS else ("pending_dns" if custom_dom else "none")
    if not custom_dom:
        dom_status = "none"

    programs_clean = [
        {"title": p.title.strip()[:140], "description": (p.description or "").strip()[:400]}
        for p in body.programs
        if p.title and p.title.strip()
    ] or list(DEFAULT_PROGRAMS)
    gallery_clean = [
        {
            "student_name": g.student_name.strip()[:120],
            "class_or_batch": (g.class_or_batch or "").strip()[:120],
            "achievement": (g.achievement or "").strip()[:180],
            "category": (g.category or "Board Topper").strip()[:60] or "Board Topper",
            "quote": (g.quote or "").strip()[:500],
            "photo_url": (g.photo_url or "").strip()[:300],
        }
        for g in body.gallery
        if g.student_name and g.student_name.strip()
    ] or list(DEFAULT_GALLERY)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = SchoolWebsite(school_id=school.id, slug=clean_slug, brand_name=brand)
        db.add(site)

    site.slug = clean_slug
    site.is_published = body.is_published
    site.request_status = req_status
    site.theme_color = theme
    site.custom_domain = custom_dom
    site.domain_status = dom_status
    site.brand_name = brand
    site.tagline = (body.tagline or "").strip()
    site.logo_url = (body.logo_url or "").strip()
    site.hero_title = (body.hero_title or "").strip()
    site.hero_subtitle = (body.hero_subtitle or "").strip()
    site.board = (body.board or "").strip()
    site.admissions_open = body.admissions_open
    site.admission_session = (body.admission_session or "2026–27").strip()
    site.admission_notice = (body.admission_notice or "").strip()
    site.classes_offered = (body.classes_offered or "").strip()
    site.admission_fee_note = (body.admission_fee_note or "").strip()
    site.programs_json = json.dumps(programs_clean, ensure_ascii=False)
    site.gallery_json = json.dumps(gallery_clean, ensure_ascii=False)
    if body.theme_images is not None:
        site.theme_images_json = json.dumps(_clean_theme_images(body.theme_images), ensure_ascii=False)
    site.about_title = (body.about_title or "").strip()
    site.about_description = (body.about_description or "").strip()
    site.principal_message = (body.principal_message or "").strip()
    site.years_excellence = (body.years_excellence or "").strip()
    site.affiliation_no = (body.affiliation_no or "").strip()
    site.school_code = (body.school_code or "").strip()
    site.phone = (body.phone or "").strip()
    site.whatsapp = (body.whatsapp or "").strip()
    site.email = (body.email or "").strip()
    site.address = (body.address or "").strip()
    site.city = (body.city or "").strip()
    site.school_hours = (body.school_hours or "").strip()
    site.transport_available = body.transport_available
    site.transport_note = (body.transport_note or "").strip()
    site.google_maps_url = (body.google_maps_url or "").strip()

    db.commit()
    db.refresh(site)
    return _site_out(site, school)


@router.post("/website/admin/{school_id}/send-link")
def admin_send_school_website_link(
    school_id: int,
    body: SendWebsiteEmailIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Configure & save the school website before sending the link.")

    cfg = get_settings()
    to_email = (body.to_email or site.email or school.email or "").strip()
    if not to_email:
        raise HTTPException(status_code=400, detail="Recipient email is required.")

    base_url = cfg.PUBLIC_APP_URL.rstrip("/")
    hosted_url = f"{base_url}/school/{site.slug}"
    primary_url = f"https://{site.custom_domain}" if (site.custom_domain and site.domain_status == "verified_ssl") else hosted_url
    subject = (body.subject or f"Your Official School Website is Live — {site.brand_name}").strip()
    extra_note = f"\n\nNote from EduVault Team:\n{body.custom_message.strip()}" if (body.custom_message or "").strip() else ""
    domain_line = (
        f"\nCustom Domain: https://{site.custom_domain} ({'Active with SSL' if site.domain_status == 'verified_ssl' else 'DNS Setup in Progress'})"
        if site.custom_domain
        else ""
    )

    email_body = (
        f"Dear {school.principal_name},\n\n"
        f"Your official school website for {site.brand_name} is now live and connected directly to your Online Admissions & Notice Board.\n\n"
        f"Live Website Link: {primary_url}\n"
        f"Direct Campus Link: {hosted_url}"
        f"{domain_line}\n\n"
        f"Included Pages:\n"
        f"- Home & Live Notice Board\n"
        f"- Online Admissions Form (Auto-Synced to your ERP)\n"
        f"- Academics & Programs, About Us & Contact\n"
        f"{extra_note}\n\n"
        f"Warm regards,\nEduVault AI Team"
    )

    smtp_sent = False
    smtp_note = "Delivery logged. Configure SMTP_HOST/SMTP_USER/SMTP_PASS in .env for automatic email dispatch, or click 'Open Mail Client' below."

    if cfg.SMTP_HOST and cfg.SMTP_USER and cfg.SMTP_PASS:
        try:
            msg = MIMEText(email_body, "plain", "utf-8")
            msg["Subject"] = subject
            msg["From"] = cfg.SMTP_FROM or cfg.SMTP_USER
            msg["To"] = to_email
            with smtplib.SMTP(cfg.SMTP_HOST, cfg.SMTP_PORT, timeout=15) as server:
                server.starttls()
                server.login(cfg.SMTP_USER, cfg.SMTP_PASS)
                server.sendmail(msg["From"], [to_email], msg.as_string())
            smtp_sent = True
            smtp_note = f"Email dispatched via SMTP to {to_email}."
        except Exception as exc:
            smtp_note = f"SMTP dispatch failed ({exc}). Use 'Open Mail Client' below."

    site.link_sent_at = datetime.now(timezone.utc)
    site.link_sent_to = to_email
    if not site.is_published:
        site.is_published = True
        site.request_status = "published"
    db.commit()
    db.refresh(site)

    mailto_url = f"mailto:{to_email}?subject={quote(subject)}&body={quote(email_body)}"
    return {
        "smtp_sent": smtp_sent,
        "message": smtp_note,
        "to_email": to_email,
        "subject": subject,
        "body": email_body,
        "live_url": primary_url,
        "mailto_url": mailto_url,
        "link_sent_at": site.link_sent_at.isoformat(),
    }


# ================= PUBLIC SCHOOL WEBSITE ENDPOINTS =================

@router.get("/public/school/{slug}")
def get_public_school_website(
    slug: str,
    preview_theme: Optional[str] = Query(None),
    preview_token: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == slug.strip().lower()).first()

    preview_school_id: Optional[int] = None
    if preview_token:
        preview_school_id = _verify_preview_token(preview_token)
        if not preview_school_id:
            raise HTTPException(status_code=403, detail="Preview link is invalid or has expired.")
        if not site or site.school_id != preview_school_id:
            raise HTTPException(status_code=403, detail="Preview link does not match this school.")

    if not site or (not site.is_published and preview_school_id is None):
        raise HTTPException(status_code=404, detail="School website not found or not published yet.")

    school = db.query(School).filter(School.id == site.school_id).first()
    notices = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == site.school_id, SchoolNotice.is_public.is_(True))
        .order_by(SchoolNotice.created_at.desc())
        .limit(8)
        .all()
    )
    student_count = db.query(Student).filter(Student.school_id == site.school_id).count()

    site_payload = _site_out(site, school)
    if preview_theme:
        site_payload["theme_color"] = _normalize_theme(preview_theme)
    if preview_school_id:
        build = db.query(AiWebsiteBuild).filter(AiWebsiteBuild.school_id == preview_school_id).first()
        if build and (build.status or "") == "draft":
            site_payload = _overlay_preview(site_payload, _builder_preview(build, site, school))

    return {
        "website": site_payload,
        "stats": {
            "enrolled_students": max(student_count, 480) if student_count > 0 else 0,
            "live_notices": len(notices),
        },
        "notices": [
            {
                "id": n.id,
                "title": n.title,
                "category": n.category or "General",
                "body": n.body or "",
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in notices
        ],
    }


@router.post("/public/school/{slug}/admission")
def submit_public_admission_form(
    slug: str,
    body: PublicAdmissionSubmitIn,
    db: Session = Depends(get_db),
):
    site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == slug.strip().lower(), SchoolWebsite.is_published.is_(True)).first()
    if not site:
        raise HTTPException(status_code=404, detail="School website not found.")
    if not site.admissions_open:
        raise HTTPException(status_code=400, detail="Online admissions are currently closed.")
    if not body.student_name.strip() or not body.parent_name.strip() or not body.phone.strip() or not body.applying_class.strip():
        raise HTTPException(status_code=400, detail="Student name, class, parent name, and phone are required.")

    app_no = f"ADM-2026-{uuid.uuid4().hex[:5].upper()}"
    row = AdmissionApplication(
        school_id=site.school_id,
        application_no=app_no,
        student_name=body.student_name.strip(),
        dob=(body.dob or "").strip(),
        gender=(body.gender or "Male").strip(),
        applying_class=body.applying_class.strip(),
        academic_session=site.admission_session or "2026–27",
        parent_name=body.parent_name.strip(),
        phone=body.phone.strip(),
        email=(body.email or "").strip(),
        address=(body.address or "").strip(),
        previous_school=(body.previous_school or "").strip(),
        source="school_website",
        status="new",
        notes=(body.notes or "").strip(),
    )
    db.add(row)
    db.commit()
    return {
        "application_no": app_no,
        "message": f"Admission application {app_no} submitted for {body.student_name.strip()}! {site.brand_name} admissions desk will contact {body.phone.strip()} shortly.",
    }


@router.post("/public/school/{slug}/inquiry")
def submit_public_school_inquiry(
    slug: str,
    body: PublicContactIn,
    db: Session = Depends(get_db),
):
    site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == slug.strip().lower(), SchoolWebsite.is_published.is_(True)).first()
    if not site:
        raise HTTPException(status_code=404, detail="School website not found.")
    if not body.name.strip() or not body.phone.strip():
        raise HTTPException(status_code=400, detail="Name and phone are required.")
    return {
        "status": "received",
        "message": f"Thank you {body.name.strip()}! {site.brand_name} will call you on {body.phone.strip()} shortly.",
    }
