from __future__ import annotations

import base64
import copy
import hashlib
import hmac
import json
import os
import re
import smtplib
import time
import uuid
from datetime import datetime, timezone
from email.mime.text import MIMEText
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from app.api.v1.features import require_feature
from app.core import site_categories
from app.core.ai_site import (
    PRESETS,
    PROVIDER_DEFAULTS,
    PROVIDER_LABELS,
    build_quick_prompt,
    default_endpoint,
    generate_site_content,
    generate_theme_design,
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
    tenant_status,
)
from app.core.brand_color import brand_from_image
from app.core.config import get_settings
from app.core.storage import read_bytes, repair_media_list, repair_media_url
from app.db.database import DEFAULT_GALLERY, DEFAULT_PROGRAMS, engine, get_db
from app.models.auth_models import AuthUser
from app.models.models import (
    AdminTeamMember,
    AdmissionApplication,
    AiProviderConfig,
    AiWebsiteBuild,
    AttendanceRecord,
    FeatureModule,
    FeePayment,
    SaasDemoEnquiry,
    SaasSiteContent,
    School,
    SchoolFeature,
    SchoolNotice,
    SchoolStaffMember,
    SchoolWebsite,
    Student,
    WebsiteInquiry,
    WebsiteTheme,
    current_session,
)
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session

router = APIRouter(tags=["School Website Builder"])

ALLOWED_THEMES = {"royal", "emerald", "crimson", "indigo"}
AI_THEME_ORDER = ["royal", "emerald", "crimson", "indigo"]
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
THEME_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,38}$")
_THEMES_SEEDED = False

# Sections a generated (AI) theme may render, in any order the model chooses.
AI_THEME_SECTIONS = {
    "hero",
    "trust-stats",
    "about",
    "programmes",
    "gallery",
    "testimonials",
    "faq",
    "contact",
    "admissions",
    "results",
}
AI_THEME_CATEGORY_LABELS: Dict[str, Dict[str, str]] = {
    c["key"]: {"label": c["label"]} for c in site_categories.CATEGORIES
}


def _pick(value: Any, allowed: List[str], fallback: str) -> str:
    raw = str(value or "").strip().lower()
    return raw if raw in allowed else fallback

# Layout families shipped in the public site bundle. A theme (system or custom)
# maps to exactly one of these; only colours / labels change.
THEME_LAYOUTS = ("emerald", "crimson", "royal", "indigo")

# Seeded once, then fully managed from Super Admin → Website Themes.
SEED_WEBSITE_THEMES: List[Dict[str, Any]] = [
    {
        "theme_key": "emerald",
        "label": "Theme 1",
        "tag": "Theme 1 · CBSE",
        "layout": "emerald",
        "swatch": "#00703c",
        "accent": "#facc15",
        "image": "/samples/school-emerald.png",
        "description": "Clean white & heritage green layout with announcement ticker, campus slider, academics showcase and admissions banner.",
        "is_system": True,
        "sort_order": 10,
    },
    {
        "theme_key": "crimson",
        "label": "Theme 2",
        "tag": "Theme 2 · ICSE",
        "layout": "crimson",
        "swatch": "#9b0c29",
        "accent": "#facc15",
        "image": "/samples/school-crimson.png",
        "description": "Bold crimson international layout with hero admission form, lab cards, parent reviews and FAQ accordion.",
        "is_system": True,
        "sort_order": 20,
    },
    {
        "theme_key": "royal",
        "label": "Theme 3",
        "tag": "Theme 3 · CBSE",
        "layout": "royal",
        "swatch": "#0d2d52",
        "accent": "#ea9c46",
        "image": "/samples/school-royal.png",
        "description": "Deep navy portal bar, warm amber campus showcase, institutional serif header and clean footer.",
        "is_system": True,
        "sort_order": 30,
    },
    {
        "theme_key": "indigo",
        "label": "Theme 4",
        "tag": "Theme 4 · IB",
        "layout": "indigo",
        "swatch": "#0b3c63",
        "accent": "#b91c1c",
        "image": "/samples/school-indigo.png",
        "description": "Prussian navy & crimson campus portal with enquiry form, vision grid, circulars and achievers.",
        "is_system": True,
        "sort_order": 40,
    },
]


def seed_website_themes(db: Session) -> None:
    """Insert the shipped layouts the first time, then only add newly shipped ones."""
    global _THEMES_SEEDED
    if _THEMES_SEEDED:
        return
    try:
        existing = {t.theme_key for t in db.query(WebsiteTheme).all()}
        changed = False
        rows = list(SEED_WEBSITE_THEMES) + site_categories.seed_theme_rows()
        for row in rows:
            if row["theme_key"] in existing:
                continue
            payload = dict(row)
            design = payload.pop("layout_spec_json", None)
            content = payload.pop("content_json", None)
            db.add(
                WebsiteTheme(
                    **payload,
                    layout_spec_json=json.dumps(design or {}, ensure_ascii=False),
                    content_json=json.dumps(content or {}, ensure_ascii=False),
                )
            )
            changed = True
        if changed:
            db.commit()
        # Additive refresh: earlier seeded rows get the newer category headings
        # (contact/admissions CTA) without overwriting any Super Admin edits.
        demos = site_categories.theme_demo_payloads()
        for key, demo in demos.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual":
                continue
            try:
                saved = json.loads(row.content_json or "{}")
            except Exception:
                saved = {}
            titles = saved.get("section_titles") if isinstance(saved, dict) else None
            if isinstance(titles, dict) and titles.get("contact"):
                continue
            merged = dict(demo.get("content") or {})
            merged["section_titles"] = {**(demo.get("content", {}).get("section_titles") or {})}
            row.content_json = json.dumps(merged, ensure_ascii=False)
            changed = True
        if changed:
            db.commit()
        _THEMES_SEEDED = True
    except Exception:  # noqa: BLE001 — registry must never break a page load
        db.rollback()


def _theme_rows(db: Session, active_only: bool = False) -> List[WebsiteTheme]:
    seed_website_themes(db)
    q = db.query(WebsiteTheme)
    if active_only:
        q = q.filter(WebsiteTheme.is_active.is_(True))
    return q.order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc()).all()


def _safe_json_obj(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


_PEXELS_RE = re.compile(r"https?://images\.pexels\.com/photos/(\d+)/[^\s\"']*")


def _localize_stock_url(value: str) -> str:
    """Map legacy Pexels hotlinks to the bundled `public/stock` mirror."""
    m = _PEXELS_RE.match(value or "")
    if not m:
        return value
    return f"/stock/pexels-{m.group(1)}.webp"


def _localize_stock_media(obj: Any) -> Any:
    """Rewrite Pexels URLs anywhere inside a theme design/content payload."""
    if isinstance(obj, str):
        return _localize_stock_url(obj)
    if isinstance(obj, list):
        return [_localize_stock_media(v) for v in obj]
    if isinstance(obj, dict):
        return {k: _localize_stock_media(v) for k, v in obj.items()}
    return obj


def _theme_out(t: WebsiteTheme) -> Dict[str, Any]:
    return {
        "id": t.id,
        "key": t.theme_key,
        "label": t.label or t.theme_key,
        "tag": t.tag or "",
        "layout": t.layout or "emerald",
        "swatch": t.swatch or "#00703c",
        "accent": t.accent or "#facc15",
        "image": t.image or "",
        "description": t.description or "",
        "category": t.category or "school",
        "source": t.source or "manual",
        "design": _safe_json_obj(t.layout_spec_json),
        "content": _safe_json_obj(t.content_json),
        "is_active": bool(t.is_active),
        "is_system": bool(t.is_system),
        "sort_order": int(t.sort_order or 100),
    }


def _sample_payload(t: WebsiteTheme) -> Dict[str, Any]:
    """Shape consumed by /public/website-samples + the client theme step."""
    design = _safe_json_obj(t.layout_spec_json)
    content = _safe_json_obj(t.content_json)
    return {
        "id": t.theme_key,
        "label": t.label or t.theme_key,
        "tag": t.tag or "",
        "layout": t.layout or "emerald",
        "swatch": t.swatch or "#00703c",
        "accent": t.accent or "#facc15",
        "image": t.image or "",
        "desc": t.description or "",
        "category": t.category or "school",
        "source": t.source or "manual",
        "design": design,
        "content": content,
    }


def _theme_by_key(db: Session, key: Optional[str]) -> Optional[WebsiteTheme]:
    raw = (key or "").strip().lower()
    if not raw:
        return None
    seed_website_themes(db)
    return db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == raw).first()


def _theme_keys(db: Session, active_only: bool = True) -> List[str]:
    return [t.theme_key for t in _theme_rows(db, active_only=active_only)]


def _parse_theme_images(raw: Optional[str]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not raw:
        return out
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            for k in THEME_IMAGE_KEYS:
                val = _localize_stock_url(str(data.get(k, "") or "").strip()[:400])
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


THEME_CONTROL_SECTIONS = [
    "header_bar",
    "hero",
    "intro_block",
    "principal_message",
    "campus_life",
    "academics",
    "notices",
    "trusted_banner",
    "campus_explore",
    "labs",
    "achievers",
    "reviews",
    "faq",
    "site_gallery",
    "video_gallery",
    "admissions_banner",
    "admission_form",
    "about_page",
    "contact_page",
    "contact_form",
    "map",
    "footer",
    "footer_quicklinks",
    "scroll_top",
]
THEME_CONTROL_LABELS = [
    "campus_life_title",
    "reviews_title",
    "academics_title",
    "site_gallery_title",
    "notices_title",
    "about_title",
    "about_heading",
]
THEME_CONTROL_NAV_IDS = ["home", "about", "academics", "gallery", "admissions", "contact"]
# Free-form text overrides for hardcoded theme labels (headings, CTAs, card titles...).
# Any `snake.case` key the theme looks up may be overridden from Super Admin.
THEME_TEXT_KEY_RE = re.compile(r"^[a-z0-9_]{2,48}$")


def _clean_theme_controls(incoming: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Normalise per-theme content controls (nav labels, section toggles, gallery mode)."""
    out: Dict[str, Any] = {"sections": {}, "labels": {}, "texts": {}, "nav": [], "gallery_mode": "grid", "hidden_gallery": []}
    if not isinstance(incoming, dict):
        return out

    sections = incoming.get("sections")
    if isinstance(sections, dict):
        for key in THEME_CONTROL_SECTIONS:
            if key in sections:
                out["sections"][key] = bool(sections.get(key))

    labels = incoming.get("labels")
    if isinstance(labels, dict):
        for key in THEME_CONTROL_LABELS:
            val = str(labels.get(key, "") or "").strip()[:120]
            if val:
                out["labels"][key] = val

    texts = incoming.get("texts")
    if isinstance(texts, dict):
        for key, val in list(texts.items())[:200]:
            clean_key = str(key or "").strip().lower()
            if not THEME_TEXT_KEY_RE.match(clean_key):
                continue
            clean_val = str(val or "").strip()[:300]
            if clean_val:
                out["texts"][clean_key] = clean_val

    nav = incoming.get("nav")
    if isinstance(nav, list):
        seen = set()
        for row in nav:
            if not isinstance(row, dict):
                continue
            nav_id = str(row.get("id", "") or "").strip().lower()
            if nav_id not in THEME_CONTROL_NAV_IDS or nav_id in seen:
                continue
            seen.add(nav_id)
            out["nav"].append(
                {
                    "id": nav_id,
                    "label": str(row.get("label", "") or "").strip()[:30],
                    "visible": bool(row.get("visible", True)),
                    "order": int(row.get("order", len(out["nav"]))) if str(row.get("order", "")).strip() else len(out["nav"]),
                }
            )
        out["nav"].sort(key=lambda r: r["order"])

    mode = str(incoming.get("gallery_mode", "") or "").strip().lower()
    out["gallery_mode"] = "plain" if mode == "plain" else "grid"

    hidden = incoming.get("hidden_gallery")
    if isinstance(hidden, list):
        for idx in hidden[:60]:
            try:
                out["hidden_gallery"].append(int(idx))
            except (TypeError, ValueError):
                continue
    return out


def _normalize_theme(value: Optional[str], db: Optional[Session] = None, include_inactive: bool = False) -> str:
    raw = (value or "").strip()
    if raw and _HEX_COLOR_RE.match(raw):
        return raw.lower()
    key = raw.lower()
    if db is not None:
        row = _theme_by_key(db, key)
        if row is not None and (include_inactive or row.is_active):
            return row.theme_key
    keys = _theme_keys(db) if db is not None else list(ALLOWED_THEMES)
    if key and key in keys:
        return key
    # Legacy keys stay valid even if the registry row is currently disabled.
    if key in ALLOWED_THEMES:
        return key
    return keys[0] if keys else "royal"


def _slugify(value: str, fallback: str = "school") -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (value or "").strip().lower()).strip("-")
    return s[:80] or fallback


def _clean_domain(value: Optional[str]) -> str:
    d = (value or "").strip().lower()
    d = re.sub(r"^https?://", "", d)
    d = d.split("/")[0].strip()
    return d[:180]


# ================= CLIENT HOSTING (wildcard subdomains) =================

RESERVED_SUBDOMAINS = {
    "www", "app", "api", "admin", "mail", "smtp", "ftp", "cdn", "static",
    "assets", "uploads", "docs", "blog", "status", "support", "help",
    # Hosts that serve the main SaaS app itself (never a tenant website):
    "smartweb", "erp",
}


def _root_domain() -> str:
    """Base SaaS domain, e.g. 'selectionaim.com'. Clients get <slug>.<root>."""
    cfg = get_settings()
    raw = (getattr(cfg, "SAAS_ROOT_DOMAIN", "") or "").strip().lower()
    return raw.lstrip(".") or "selectionaim.com"


def _public_scheme() -> str:
    cfg = get_settings()
    return (getattr(cfg, "SAAS_PUBLIC_SCHEME", "") or "https").strip().lower()


def _hosting_base_url() -> str:
    """Public base URL used when PUBLIC_APP_URL is still localhost."""
    cfg = get_settings()
    base = (cfg.PUBLIC_APP_URL or "").rstrip("/")
    if "localhost" in base or "127.0.0.1" in base:
        return f"{_public_scheme()}://{_root_domain()}"
    return base


def _subdomain_url(slug: Optional[str]) -> str:
    s = (slug or "").strip().lower()
    if not s:
        return ""
    return f"{_public_scheme()}://{s}.{_root_domain()}"


def _hosted_url(slug: Optional[str]) -> str:
    s = (slug or "").strip().lower()
    if not s:
        return ""
    return f"{_hosting_base_url()}/school/{s}"


def _subdomain_from_host(host: str) -> str:
    """'gd-school.selectionaim.com:5176' -> 'gd-school'. '' when it is the apex host."""
    raw = (host or "").split(",")[0].strip().lower()
    raw = raw.split(":")[0].strip(".")
    if not raw:
        return ""
    root = _root_domain()
    if raw.endswith(f".{root}"):
        label = raw[: -len(root) - 1]
    elif raw.endswith(".localhost"):
        label = raw[: -len(".localhost")]
    else:
        return ""
    label = label.split(".")[-1].strip()
    return "" if label in RESERVED_SUBDOMAINS else label


# ---- Custom domain validation (per client) ----

_DOMAIN_RE = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$")


def _normalize_client_domain(raw: Optional[str]) -> str:
    """'https://WWW.School.edu.in/about' -> 'school.edu.in'. Raises on bad input."""
    value = (raw or "").strip().lower()
    if not value:
        return ""
    value = re.sub(r"^https?://", "", value)
    value = value.split("/")[0].split("?")[0].split("#")[0].strip(".")
    value = value.split(":")[0].strip()
    if value.startswith("www."):
        value = value[4:]
    if not value:
        return ""
    if len(value) > 180:
        raise HTTPException(status_code=400, detail="Domain is too long.")
    if not _DOMAIN_RE.match(value):
        raise HTTPException(status_code=400, detail="Enter a valid domain like school.edu.in (no http, no path).")
    root = _root_domain()
    if value == root or value.endswith(f".{root}"):
        raise HTTPException(
            status_code=400,
            detail=f"{root} subdomains are hosted automatically — a custom domain must be a domain the client owns.",
        )
    if value.endswith(".localhost") or value.endswith(".local"):
        raise HTTPException(status_code=400, detail="Local domains cannot be published.")
    if re.fullmatch(r"(\d{1,3}\.){3}\d{1,3}", value):
        raise HTTPException(status_code=400, detail="Enter a domain name, not an IP address.")
    return value


def _domain_in_use(db: Session, domain: str, school_id: int) -> Optional[str]:
    """Name of the other school already owning this domain (or '' if free)."""
    if not domain:
        return ""
    row = (
        db.query(SchoolWebsite, School)
        .join(School, School.id == SchoolWebsite.school_id)
        .filter(SchoolWebsite.school_id != school_id)
        .filter(
            or_(
                func.lower(SchoolWebsite.custom_domain) == domain,
                func.lower(SchoolWebsite.custom_domain) == f"www.{domain}",
            )
        )
        .first()
    )
    if row:
        return row[1].school_name if row[1] else "another school"
    # A client's free subdomain label must not collide with another client's domain label
    label = domain.split(".")[0]
    clash = (
        db.query(SchoolWebsite)
        .filter(SchoolWebsite.slug == label, SchoolWebsite.school_id != school_id)
        .first()
    )
    if clash:
        return "the free subdomain of another school"
    return ""


def _dns_instructions(site: SchoolWebsite, school: School) -> dict:
    """Provider-ready records the client must add at their domain registrar."""
    domain = (site.custom_domain or "").strip()
    target = (site.dns_target or DNS_DEFAULT_TARGET).strip()
    record_type = (site.dns_record_type or "CNAME").upper()
    token = f"eduvault-site-{site.id}"
    records = []
    if domain:
        records.append({
            "purpose": "Apex domain" if (site.dns_host or "www") == "@" else "Website",
            "type": record_type,
            "host": site.dns_host or "www",
            "value": target,
            "ttl": "3600",
        })
        records.append({
            "purpose": "Domain ownership check",
            "type": "TXT",
            "host": f"_eduvault.{domain}",
            "value": token,
            "ttl": "3600",
        })
    return {
        "domain": domain,
        "record_type": record_type,
        "host": site.dns_host or "www",
        "target": target,
        "verification_txt_host": f"_eduvault.{domain}" if domain else "",
        "verification_txt_value": token,
        "records": records,
        "live_url": f"https://{domain}" if domain else "",
        "steps": [
            "Open the client's domain registrar (GoDaddy / Hostinger / Cloudflare / BigRock).",
            "Add the record(s) below exactly as shown.",
            "Wait for propagation (5 min – 24 h), then click Verify DNS here.",
            "We auto-issue SSL once the domain resolves to our servers.",
        ],
    }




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
        "portfolio_visible": False,
        "portfolio_theme": "",
        "brand_name": school.school_name,
        "tagline": f"Inspiring Excellence in Education · {city}",
        "logo_url": "",
        "hero_title": f"Shaping Bright Futures at {school.school_name}",
        "hero_subtitle": f"{board}-affiliated campus in {city} offering smart classrooms, holistic academics, sports & online admissions for Session {current_session()}.",
        "board": f"{board} Affiliated",
        "admissions_open": True,
        "admission_session": current_session(),
        "admission_notice": f"Online Registration & Admission Inquiries Open for Academic Session {current_session()}.",
        "classes_offered": "Nursery to Class XII (Science, Commerce & Humanities)",
        "admission_fee_note": "Apply online in 2 minutes · Campus tour & scholarship test available",
        "programs": list(DEFAULT_PROGRAMS),
        "gallery": list(DEFAULT_GALLERY),
        "photos": [],
        "videos": [],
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
        "subdomain": slug,
        "subdomain_url": _subdomain_url(slug),
        "hosted_url": _hosted_url(slug),
        "root_domain": _root_domain(),
    }


def _json_safe(raw: Optional[str]) -> dict:
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _site_out(site: SchoolWebsite, school: Optional[School] = None, db: Optional[Session] = None) -> dict:
    theme = _theme_by_key(db, site.theme_color) if db is not None else None
    theme_key = theme.theme_key if theme else _normalize_theme(site.theme_color, db)
    layout = (theme.layout if theme else "") or (theme_key if theme_key in THEME_LAYOUTS else "emerald")
    data = {
        "exists": True,
        "id": site.id,
        "school_id": site.school_id,
        "slug": site.slug,
        "is_published": site.is_published,
        "theme_color": theme_key,
        "theme_layout": layout,
        "theme_swatch": (theme.swatch if theme else "") or "",
        "theme_accent": (theme.accent if theme else "") or "",
        "theme_label": (theme.label if theme else "") or "",
        "theme_category": (theme.category if theme else "") or "",
        "theme_design": _localize_stock_media(_safe_json_obj(theme.layout_spec_json)) if theme else {},
        "theme_content": _safe_json_obj(theme.content_json) if theme else {},
        "brand_name": site.brand_name,
        "tagline": site.tagline or "",
        "logo_url": site.logo_url or "",
        "hero_title": site.hero_title or "",
        "hero_subtitle": site.hero_subtitle or "",
        "board": site.board or "",
        "admissions_open": site.admissions_open,
        "admission_session": site.admission_session or current_session(),
        "admission_notice": site.admission_notice or "",
        "classes_offered": site.classes_offered or "",
        "admission_fee_note": site.admission_fee_note or "",
        "programs": _parse_programs(site.programs_json),
        "gallery": _parse_gallery(site.gallery_json),
        "photos": _list_from_json(getattr(site, "photos_json", "[]")),
        "videos": _videos_out(site),
        "gallery_photo_limit": _gallery_limits(site)[0],
        "gallery_video_limit": _gallery_limits(site)[1],
        "faqs": _list_from_json(getattr(site, "faqs_json", "[]")),
        "theme_images": _parse_theme_images(getattr(site, "theme_images_json", "{}")),
        "theme_controls": _clean_theme_controls(_json_safe(getattr(site, "theme_controls_json", "{}"))),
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
        "social": _json_safe(getattr(site, "social_json", "{}")),
        "facebook_url": _json_safe(getattr(site, "social_json", "{}")).get("facebook", ""),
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
        "portfolio_visible": bool(getattr(site, "portfolio_visible", True)),
        "portfolio_theme": (getattr(site, "portfolio_theme", "") or ""),
        "link_sent_at": site.link_sent_at.isoformat() if site.link_sent_at else None,
        "link_sent_to": site.link_sent_to or "",
        "public_path": f"/school/{site.slug}",
        "subdomain": site.slug,
        "subdomain_url": _subdomain_url(site.slug),
        "hosted_url": _hosted_url(site.slug),
        "root_domain": _root_domain(),
        "updated_at": site.updated_at.isoformat() if site.updated_at else None,
    }
    # Never emit dead media URLs: production may not hold every uploaded object.
    # Missing files are blanked so the SPA falls back to its bundled images.
    data["logo_url"] = repair_media_url(data.get("logo_url"))
    data["theme_images"] = {
        key: fixed
        for key, fixed in ((k, repair_media_url(v)) for k, v in (data.get("theme_images") or {}).items())
        if fixed
    }
    data["gallery"] = repair_media_list(data.get("gallery"), "photo_url")
    data["photos"] = repair_media_list(data.get("photos"), "url")
    return data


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
    admission_session: Optional[str] = None
    admission_notice: Optional[str] = ""
    classes_offered: Optional[str] = ""
    admission_fee_note: Optional[str] = ""
    programs: List[ProgramItemIn] = []
    gallery: List[GalleryItemIn] = []
    theme_images: Optional[Dict[str, str]] = None
    theme_controls: Optional[Dict[str, Any]] = None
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
    message: str = ""
    email: Optional[str] = ""
    source_page: Optional[str] = "school_website"


# ================= CLIENT SCHOOL ENDPOINTS (REQUEST ONLY) =================

@router.get("/website/me", dependencies=[Depends(require_feature("website"))])
def get_my_school_website(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        return _default_payload(current)
    return _site_out(site, current, db)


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
    site.admission_session = (body.admission_session or current_session()).strip()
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
    return _site_out(site, current, db)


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
    theme_controls: Optional[Dict[str, Any]] = None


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
    if (body.theme_color or "").strip().lower() in set(_theme_keys(db)):
        site.theme_color = body.theme_color.strip().lower()
    if body.theme_controls is not None:
        site.theme_controls_json = json.dumps(_clean_theme_controls(body.theme_controls), ensure_ascii=False)
    if not site.is_published:
        site.request_status = "requested"

    db.commit()
    db.refresh(site)
    return {"message": "Website details updated.", "website": _site_out(site, current, db)}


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
    return _site_out(site, current, db)


MAX_GALLERY_PHOTOS = 50
MAX_GALLERY_VIDEOS = 50
GALLERY_LIMIT_MIN = 1
GALLERY_LIMIT_MAX = 50


def _clamp_limit(value, fallback: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        n = fallback
    return max(GALLERY_LIMIT_MIN, min(GALLERY_LIMIT_MAX, n))


def _gallery_limits(site: Optional[SchoolWebsite]) -> tuple:
    """Per-client photo/video limits (Super Admin controlled, defaults 10 / 12)."""
    photos = _clamp_limit(getattr(site, "gallery_photo_limit", MAX_GALLERY_PHOTOS), MAX_GALLERY_PHOTOS)
    videos = _clamp_limit(getattr(site, "gallery_video_limit", MAX_GALLERY_VIDEOS), MAX_GALLERY_VIDEOS)
    return photos, videos


class GalleryPhotosIn(BaseModel):
    photos: List[Dict[str, str]] = []


# ---------------- VIDEO GALLERY (embedded social videos) ----------------

_YT_ID_RE = re.compile(r"[A-Za-z0-9_-]{11}")
_IG_CODE_RE = re.compile(
    r"instagram\.com/(?:share/)?(reel|reels|p|tv)/([A-Za-z0-9_-]+)", re.I
)
_FB_ASSET_RE = re.compile(r"facebook\.com/(?:plugins|tr|sharer|dialog)/", re.I)


def _youtube_id(url: str) -> str:
    for pattern in (
        r"youtu\.be/([A-Za-z0-9_-]{11})",
        r"[?&]v=([A-Za-z0-9_-]{11})",
        r"/(?:shorts|embed|live|v|e)/([A-Za-z0-9_-]{11})",
    ):
        m = re.search(pattern, url)
        if m:
            return m.group(1)
    return ""


def _facebook_canonical(url: str) -> str:
    """Strip tracking junk so the FB video plugin gets a clean public video URL."""
    from urllib.parse import parse_qs, urlparse

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host.endswith("fb.watch") or host.endswith("fb.me"):
        return f"https://{host}{parsed.path.rstrip('/')}"
    query = parse_qs(parsed.query)
    keep = {k: query[k][0] for k in ("v", "story_fbid", "id", "set") if query.get(k)}
    path = re.sub(r"/+$", "", parsed.path or "")
    tail = "?" + "&".join(f"{k}={v}" for k, v in keep.items()) if keep else ""
    return f"https://www.facebook.com{path}{tail}"


def _is_facebook(url: str) -> bool:
    from urllib.parse import urlparse

    host = (urlparse(url).hostname or "").lower()
    return host.endswith(("facebook.com", "fb.watch", "fb.com", "fb.me"))


def _video_source(raw: Optional[str]) -> Dict[str, str]:
    """Normalise a public YouTube / Facebook / Instagram link into an embeddable card.

    Returns {"provider", "embed_url", "thumb_url", "url"} (all "" when invalid).
    """
    url = (raw or "").strip()
    if not url:
        return {"provider": "", "embed_url": "", "thumb_url": "", "url": ""}
    if not re.match(r"^https?://", url, re.I):
        url = f"https://{url}"
    low = url.lower()

    # ── YouTube ──
    if "youtu.be/" in low or "youtube.com" in low or "youtube-nocookie.com" in low:
        video_id = _youtube_id(url)
        if video_id and _YT_ID_RE.fullmatch(video_id):
            return {
                "provider": "youtube",
                "embed_url": (
                    f"https://www.youtube-nocookie.com/embed/{video_id}"
                    "?rel=0&modestbranding=1&playsinline=1"
                ),
                "thumb_url": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                "url": f"https://www.youtube.com/watch?v={video_id}",
            }

    # ── Facebook (page videos, reels, watch links, fb.watch) ──
    if _is_facebook(url) and not _FB_ASSET_RE.search(url):
        from urllib.parse import quote as _q

        clean = _facebook_canonical(url)
        return {
            "provider": "facebook",
            "embed_url": (
                "https://www.facebook.com/plugins/video.php"
                f"?href={_q(clean, safe='')}&show_text=false&width=560&height=315&t=0"
            ),
            "thumb_url": "",
            "url": clean,
        }

    # ── Instagram (reel / post / tv) ──
    if "instagram.com" in low:
        m = _IG_CODE_RE.search(url)
        if m:
            kind = m.group(1).lower()
            kind = "reel" if kind == "reels" else kind
            code = m.group(2)
            return {
                "provider": "instagram",
                "embed_url": f"https://www.instagram.com/{kind}/{code}/embed/captioned/",
                # Public Instagram media thumbnail (redirects to the reel cover).
                "thumb_url": f"https://www.instagram.com/{kind}/{code}/media/?size=l",
                "url": f"https://www.instagram.com/{kind}/{code}/",
            }

    return {"provider": "", "embed_url": "", "thumb_url": "", "url": url}


def _clean_videos(rows: Optional[List[Dict[str, str]]], limit: int = MAX_GALLERY_VIDEOS) -> List[Dict[str, str]]:
    cleaned: List[Dict[str, str]] = []
    cap = _clamp_limit(limit, MAX_GALLERY_VIDEOS)
    for row in rows or []:
        if isinstance(row, str):
            row = {"url": row}
        if not isinstance(row, dict):
            continue
        src = _video_source(str(row.get("url", "")))
        if not src["embed_url"]:
            continue
        custom_thumb = str(row.get("thumb_url", "") or "").strip()
        thumb = custom_thumb if re.match(r"^https?://", custom_thumb, re.I) else src["thumb_url"]
        cleaned.append(
            {
                "url": src["url"][:400],
                "title": str(row.get("title", "")).strip()[:120],
                "provider": src["provider"],
                "embed_url": src["embed_url"][:500],
                "thumb_url": thumb[:400],
            }
        )
        if len(cleaned) >= cap:
            break
    return cleaned


def _videos_out(site: Optional[SchoolWebsite]) -> List[Dict[str, str]]:
    if site is None:
        return []
    raw = _list_from_json(getattr(site, "videos_json", "[]"))
    # Display every saved video (the per-client cap only limits new uploads).
    return _clean_videos(raw, GALLERY_LIMIT_MAX)


class GalleryVideosIn(BaseModel):
    videos: List[Dict[str, str]] = []


@router.put("/website/me/gallery", dependencies=[Depends(require_feature("website"))])
def update_my_school_gallery(
    body: GalleryPhotosIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """School photo gallery — capped by the client's limit (default 10 photos)."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        slug = _unique_slug(db, current.school_name or f"school-{current.id}", current.id)
        site = SchoolWebsite(
            school_id=current.id,
            slug=slug,
            brand_name=current.school_name,
            is_published=False,
            theme_color="royal",
            hero_title=f"Shaping Bright Futures at {current.school_name}",
            about_title=f"About {current.school_name}",
            request_status="not_requested",
        )
        db.add(site)
        db.flush()

    photo_limit, _video_limit = _gallery_limits(site)
    cleaned: list[dict] = []
    for row in body.photos or []:
        if not isinstance(row, dict):
            continue
        url = str(row.get("url", "")).strip()[:300]
        if not url:
            continue
        cleaned.append({"url": url, "caption": str(row.get("caption", "")).strip()[:120]})
        if len(cleaned) >= photo_limit:
            break

    site.photos_json = json.dumps(cleaned, ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {"message": "Gallery updated.", "photos": cleaned, "website": _site_out(site, current, db)}


@router.put("/website/me/videos", dependencies=[Depends(require_feature("website"))])
def update_my_school_videos(
    body: GalleryVideosIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Video gallery — embed public YouTube / Facebook / Instagram videos (per-client cap)."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        slug = _unique_slug(db, current.school_name or f"school-{current.id}", current.id)
        site = SchoolWebsite(
            school_id=current.id,
            slug=slug,
            brand_name=current.school_name,
            is_published=False,
            theme_color="royal",
            hero_title=f"Shaping Bright Futures at {current.school_name}",
            about_title=f"About {current.school_name}",
            request_status="not_requested",
        )
        db.add(site)
        db.flush()

    _photo_limit, video_limit = _gallery_limits(site)
    cleaned = _clean_videos(body.videos, video_limit)

    site.videos_json = json.dumps(cleaned, ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {"message": "Video gallery updated.", "videos": cleaned, "website": _site_out(site, current, db)}


@router.post("/website/me/publish", dependencies=[Depends(require_feature("website"))])
def publish_my_school_website(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Client publishes the website they built / edited."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Save your website details before publishing.")
    site.is_published = True
    site.request_status = "published"
    db.commit()
    db.refresh(site)
    return {"message": "Website is live.", "website": _site_out(site, current, db)}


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
        "site": _site_out(site, current, db),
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


def _builder_limit(conf: Optional[AiProviderConfig], cfg: Optional[Dict[str, Any]] = None) -> int:
    override = (cfg or {}).get("ai_daily_limit")
    try:
        if override not in (None, "", 0, "0"):
            return max(1, min(int(override), 50))
    except (TypeError, ValueError):
        pass
    limit = int(getattr(conf, "daily_limit", AI_BUILDER_DEFAULT_LIMIT) or AI_BUILDER_DEFAULT_LIMIT)
    return max(1, min(limit, 50))


def _website_module_cfg(db: Session) -> Dict[str, Any]:
    """Settings saved by Super Admin on the AI Website Builder module row."""
    try:
        from app.api.v1.features import module_config

        return module_config(db, "website") or {}
    except Exception:
        return {}


def _allowed_themes(cfg: Optional[Dict[str, Any]], db: Optional[Session] = None) -> List[str]:
    """Active themes from the registry, narrowed by Super Admin module settings."""
    registry = _theme_keys(db) if db is not None else list(AI_THEME_ORDER)
    raw = (cfg or {}).get("themes")
    if not isinstance(raw, list) or not raw:
        return registry or list(AI_THEME_ORDER)
    picked = {str(x).strip().lower() for x in raw}
    allowed = [t for t in registry if t in picked]
    return allowed or registry or list(AI_THEME_ORDER)


def _ai_locked_by_platform(cfg: Optional[Dict[str, Any]]) -> bool:
    return bool((cfg or {}).get("ai_lock"))


def _lock_after_publish(cfg: Optional[Dict[str, Any]]) -> bool:
    value = (cfg or {}).get("lock_after_publish")
    return True if value is None else bool(value)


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
    cfg = _website_module_cfg(db)
    if _ai_locked_by_platform(cfg):
        raise HTTPException(
            status_code=403,
            detail="AI website generation is temporarily locked by the platform administrator. Please try again later.",
        )
    if not _builder_enabled(conf):
        raise HTTPException(
            status_code=400,
            detail="AI website builder is not available right now. Please contact your SmartWeb account manager.",
        )
    build = _get_build_row(db, current.id)
    _roll_quota(build)
    if build.is_locked:
        raise HTTPException(
            status_code=403,
            detail="Your AI website is locked after final submission. Request an unlock from SmartWeb support to rebuild it.",
        )
    limit = _builder_limit(conf, cfg)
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

    if theme in ALLOWED_THEMES or theme:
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
    out["theme_layout"] = preview.get("theme_layout") or out.get("theme_layout")
    out["theme_swatch"] = preview.get("theme_swatch") or out.get("theme_swatch")
    out["theme_accent"] = preview.get("theme_accent") or out.get("theme_accent")
    out["theme_label"] = preview.get("theme_label") or out.get("theme_label")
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
    db: Optional[Session] = None,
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
    valid_themes = _theme_keys(db) if db is not None else list(ALLOWED_THEMES)
    if theme not in valid_themes:
        theme = _normalize_theme(site.theme_color if site else "royal", db)
    theme_row = _theme_by_key(db, theme) if db is not None else None

    return {
        "brand_name": brand,
        "tagline": pick("tagline", site.tagline if site else ""),
        "hero_title": pick("hero_title", site.hero_title if site else ""),
        "hero_subtitle": pick("hero_subtitle", site.hero_subtitle if site else ""),
        "board": pick("board", (site.board if site else "") or name_board(school)),
        "theme": theme,
        "theme_layout": (theme_row.layout if theme_row else "") or (theme if theme in THEME_LAYOUTS else "emerald"),
        "theme_swatch": (theme_row.swatch if theme_row else "") or "",
        "theme_accent": (theme_row.accent if theme_row else "") or "",
        "theme_label": (theme_row.label if theme_row else "") or "",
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
            "session": (site.admission_session if site else "") or current_session(),
        },
        "gallery": gallery[:6],
        "photos": _list_from_json(getattr(site, "photos_json", "[]"))[: _gallery_limits(site)[0]] if site else [],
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
    cfg: Optional[Dict[str, Any]] = None,
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    cfg = cfg or {}
    limit = _builder_limit(conf, cfg)
    used = int(build.generations_used or 0) if build else 0
    locked = bool(build.is_locked) if build else False
    platform_ai_lock = _ai_locked_by_platform(cfg)
    enabled = _builder_enabled(conf) and not platform_ai_lock
    preview = _builder_preview(build, site, school, db)
    has_logo = bool((site.logo_url if site else "") or (build and _dict_from_json(build.brief_json).get("logo_url")))
    completeness, missing = _completeness(preview, has_logo=has_logo)
    rewrites_left = max(0, AI_REWRITE_DAILY_LIMIT - (int(build.rewrites_used or 0) if build else 0))
    has_draft = bool((build.status if build else "") == "draft" and (build.generated_json or "{}").strip() not in ("", "{}"))
    return {
        "enabled": enabled,
        "ai_lock": platform_ai_lock,
        "lock_after_publish": _lock_after_publish(cfg),
        "themes": _allowed_themes(cfg, db),
        "configured": bool(conf and conf.api_key),
        "provider_active": bool(conf.is_active) if conf else False,
        "daily_limit": limit,
        "used_today": used,
        "remaining": max(0, limit - used),
        "is_locked": locked,
        "locked_by": (build.locked_by if build else "") or "",
        "unlock_requested_at": (
            build.unlock_requested_at.isoformat()
            if build and build.unlock_requested_at
            else None
        ),
        "unlock_request_note": (build.unlock_request_note if build else "") or "",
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
    return _builder_state(build, conf, site, current, _website_module_cfg(db), db)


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

    allowed_themes = _allowed_themes(_website_module_cfg(db), db)
    if str(brief.get("theme") or "").strip().lower() not in allowed_themes:
        brief["theme"] = allowed_themes[0]

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    if isinstance(data, dict):
        data["theme"] = str(brief["theme"])

    now = datetime.now(timezone.utc)
    build.brief_json = json.dumps(brief, ensure_ascii=False)
    build.generated_json = json.dumps(data, ensure_ascii=False)
    build.generations_used = int(build.generations_used or 0) + 1
    build.total_generations = int(build.total_generations or 0) + 1
    build.usage_date = _utc_day()
    build.status = "draft"
    build.last_generated_at = now
    build.submitted_at = None
    preview = _builder_preview(build, site, current, db)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    return {
        "message": "AI filled every page. Review the content, tweak anything, then submit to finish your website.",
        "state": _builder_state(build, conf, site, current, _website_module_cfg(db), db),
        "generated": data,
    }


class AiBuilderQuickIn(BaseModel):
    one_liner: Optional[str] = ""
    preset: Optional[str] = ""
    logo_url: Optional[str] = ""
    theme: Optional[str] = ""
    auto_theme: bool = True  # AI picks theme + theme photos from the chat prompt + school profile
    language: Optional[str] = "English"
    tone: Optional[str] = "warm"
    school_name: Optional[str] = ""
    brand_name: Optional[str] = ""
    tagline: Optional[str] = ""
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


class LogoThemeIn(BaseModel):
    url: Optional[str] = ""


def _logo_rel_path(url: str) -> str:
    """Turn a stored media URL into a storage-relative path."""
    raw = (url or "").strip()
    if not raw:
        return ""
    if raw.startswith("/uploads/"):
        return raw[len("/uploads/"):]
    marker = "/uploads/"
    if marker in raw:
        return raw.split(marker, 1)[1].split("?", 1)[0]
    return raw.lstrip("/")


def _apply_logo_theme(db: Session, school: School, raw_url: str) -> Dict[str, Any]:
    """Detect a stored logo's brand colour and switch the site theme to match."""
    rel = _logo_rel_path(raw_url)
    if not rel:
        raise HTTPException(status_code=400, detail="Logo is required.")
    data = read_bytes(rel)
    if not data:
        raise HTTPException(status_code=400, detail="Logo file could not be read. Upload it again.")

    allowed = _allowed_themes(_website_module_cfg(db), db)
    brand = brand_from_image(data, allowed)
    theme = brand.get("suggested_theme") or ""
    if not theme:
        raise HTTPException(status_code=400, detail="No brand colour found in this logo.")

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = SchoolWebsite(
            school_id=school.id,
            slug=_unique_slug(db, school.school_name or f"school-{school.id}", school.id),
            brand_name=school.school_name,
            request_status="not_requested",
        )
        db.add(site)
        db.flush()
    site.logo_url = raw_url
    site.theme_color = theme
    db.commit()
    db.refresh(site)
    return {
        "logo_url": raw_url,
        "brand_color": brand.get("brand_color", ""),
        "theme": theme,
        "website": _site_out(site, school, db),
    }


@router.post("/website/logo-theme", dependencies=[Depends(require_feature("website"))])
def client_logo_theme(
    body: LogoThemeIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Used when the school already has a logo: read its colour, match the theme."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    raw = (body.url or "").strip() or (site.logo_url if site else "")
    if not raw:
        raise HTTPException(status_code=400, detail="Upload a logo first.")
    return _apply_logo_theme(db, current, raw)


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
        "brand_name",
        "tagline",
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

    # Themes disabled by Super Admin cannot be generated.
    allowed_themes = _allowed_themes(_website_module_cfg(db), db)
    picked_theme = str(brief.get("theme") or "").strip().lower()
    auto_theme = bool(body.auto_theme)
    if auto_theme:
        # Let the AI choose the theme from the chat prompt + registration details.
        brief["theme"] = ""
    elif picked_theme not in allowed_themes:
        brief["theme"] = allowed_themes[0]
        if site:
            site.theme_color = allowed_themes[0]

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    # Resolve the final theme: AI suggestion → explicit pick → existing site theme.
    resolved_theme = ""
    if isinstance(data, dict):
        resolved_theme = _normalize_theme(str(data.get("theme") or ""), db)
    if resolved_theme not in allowed_themes:
        resolved_theme = picked_theme if picked_theme in allowed_themes else ""
    if resolved_theme not in allowed_themes:
        current_theme = (site.theme_color or "").strip().lower() if site else ""
        resolved_theme = current_theme if current_theme in allowed_themes else allowed_themes[0]
    brief["theme"] = resolved_theme
    if site:
        site.theme_color = resolved_theme
    if isinstance(data, dict):
        data["theme"] = resolved_theme
    if isinstance(data, dict):
        contact = data.get("contact")
        if not isinstance(contact, dict):
            contact = {}
            data["contact"] = contact
        for key in ("phone", "email", "address", "city"):
            if not str(contact.get(key) or "").strip():
                contact[key] = str(brief.get(key) or "").strip()
        if not str(data.get("tagline") or "").strip() and str(brief.get("tagline") or "").strip():
            data["tagline"] = str(brief["tagline"]).strip()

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
    preview = _builder_preview(build, site, current, db)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    return {
        "message": "Your website draft is ready. Review, tweak a section, then publish.",
        "state": _builder_state(build, _get_ai_config(db), site, current, _website_module_cfg(db), db),
        "generated": data,
    }


@router.post("/website/ai/builder/rewrite-section", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_rewrite_section(
    body: AiBuilderRewriteIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    if _ai_locked_by_platform(_website_module_cfg(db)):
        raise HTTPException(
            status_code=403,
            detail="AI website generation is temporarily locked by the platform administrator. Please try again later.",
        )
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
    preview = _builder_preview(build, site, current, db)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    return {
        "message": "Section rewritten.",
        "section": section,
        "value": rewritten,
        "state": _builder_state(build, conf, site, current, _website_module_cfg(db), db),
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

    preview = _builder_preview(build, site, current, db)
    has_logo = bool((site.logo_url if site else "") or _dict_from_json(build.brief_json).get("logo_url"))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)
    return {
        "message": "Draft saved.",
        "state": _builder_state(build, _get_ai_config(db), site, current, _website_module_cfg(db), db),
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
    cfg = _website_module_cfg(db)
    theme_pick = str(body.theme or "").strip().lower()
    themes_allowed = _allowed_themes(cfg, db)
    if theme_pick in themes_allowed:
        site.theme_color = theme_pick
    elif (site.theme_color or "").lower() not in themes_allowed:
        site.theme_color = themes_allowed[0]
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
    lock_now = _lock_after_publish(cfg)
    build.is_locked = lock_now
    build.locked_by = "system" if lock_now else ""
    build.locked_at = now if lock_now else None
    build.unlock_requested_at = None
    build.unlock_request_note = ""
    db.commit()
    db.refresh(site)
    db.refresh(build)

    message = (
        "Your website is published and locked. Request an unlock from SmartWeb support to make changes."
        if body.publish and lock_now
        else "Your website is published. You can keep editing it anytime."
        if body.publish
        else "Website is ready. It is now locked — SmartWeb will review and publish it."
        if lock_now
        else "Website content submitted. You can keep editing it anytime."
    )
    return {
        "message": message,
        "site": _site_out(site, current, db),
        "state": _builder_state(build, conf, site, current, _website_module_cfg(db), db),
    }


class UnlockRequestIn(BaseModel):
    note: Optional[str] = ""


@router.post("/website/ai/builder/request-unlock", dependencies=[Depends(require_feature("website"))])
def client_ai_builder_request_unlock(
    body: Optional[UnlockRequestIn] = None,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Client asks SmartWeb to re-open the builder. Super Admin owns the unlock."""
    conf = _get_ai_config(db)
    build = _get_build_row(db, current.id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not build.is_locked:
        return {
            "message": "Builder is already unlocked.",
            "state": _builder_state(build, conf, site, current, _website_module_cfg(db), db),
        }
    if build.unlock_requested_at:
        return {
            "message": "Unlock request already sent. SmartWeb support will respond shortly.",
            "state": _builder_state(build, conf, site, current, _website_module_cfg(db), db),
        }
    build.unlock_requested_at = datetime.now(timezone.utc)
    build.unlock_request_note = (body.note if body else "") or ""
    db.commit()
    db.refresh(build)
    return {
        "message": "Unlock request sent to SmartWeb support.",
        "state": _builder_state(build, conf, site, current, _website_module_cfg(db), db),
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
                "unlock_requested_at": (
                    build.unlock_requested_at.isoformat() if build.unlock_requested_at else None
                ),
                "unlock_request_note": build.unlock_request_note or "",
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
            "unlock_requests": sum(1 for r in rows if r.get("unlock_requested_at")),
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
    build.unlock_requested_at = None
    build.unlock_request_note = ""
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
    build.unlock_requested_at = None
    build.unlock_request_note = ""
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
    build.unlock_requested_at = None
    build.unlock_request_note = ""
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


# ---- Super Admin: build a client website with the SAME 4-step AI builder ----

class AdminBuilderImagesIn(BaseModel):
    theme_images: Dict[str, str] = {}


def _admin_ensure_site(db: Session, school: School, theme: str = "royal") -> SchoolWebsite:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if site:
        return site
    brand = (school.school_name or "").strip() or f"school-{school.id}"
    site = SchoolWebsite(
        school_id=school.id,
        slug=_unique_slug(db, brand, school.id),
        brand_name=brand,
        theme_color=_normalize_theme(theme or "royal", db),
        request_status="in_progress",
    )
    db.add(site)
    db.flush()
    return site


def _admin_builder_payload(db: Session, school: School, state: Dict[str, Any]) -> Dict[str, Any]:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    return {
        "state": state,
        "website": _site_out(site, school, db) if site else None,
        "school": {
            "id": school.id,
            "school_name": school.school_name,
            "board": school.board,
            "city": school.city,
            "phone": school.phone,
            "email": school.email,
        },
    }


@router.get("/website/admin/clients/{school_id}/ai-builder")
def admin_client_ai_builder_state(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    conf = _get_ai_config(db)
    build = _get_build_row(db, school.id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    state = _builder_state(build, conf, site, school, _website_module_cfg(db), db)
    # Super Admin owns locks and quota — never blocked by them.
    state["is_locked"] = False
    state["admin_mode"] = True
    return _admin_builder_payload(db, school, state)


@router.put("/website/admin/clients/{school_id}/ai-builder/images")
def admin_client_ai_builder_images(
    school_id: int,
    body: AdminBuilderImagesIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    site = _admin_ensure_site(db, school)
    site.theme_images_json = json.dumps(_clean_theme_images(body.theme_images), ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {"message": "Photos saved.", "website": _site_out(site, school, db)}


@router.post("/website/admin/clients/{school_id}/ai-builder/quick-generate")
async def admin_client_ai_builder_quick_generate(
    school_id: int,
    body: AiBuilderQuickIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    conf = _get_ai_config(db)
    cfg = _website_module_cfg(db)
    if _ai_locked_by_platform(cfg):
        raise HTTPException(status_code=403, detail="AI generation is locked platform-wide.")
    if not _builder_enabled(conf):
        raise HTTPException(status_code=400, detail="AI website builder is disabled. Enable it in AI Studio.")
    api_key, base_url, model = _resolve_ai_call(conf)

    site = _admin_ensure_site(db, school, body.theme or "royal")
    build = _get_build_row(db, school.id)
    brief = _brief_from_school(school, site)
    incoming = body.model_dump()
    for key in (
        "school_name",
        "brand_name",
        "tagline",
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
        brief["school_name"] = school.school_name
    if (brief.get("brand_name") or "").strip():
        site.brand_name = str(brief["brand_name"]).strip()[:180]

    allowed_themes = _allowed_themes(cfg, db)
    picked_theme = str(brief.get("theme") or "").strip().lower()
    if bool(body.auto_theme):
        brief["theme"] = ""
    elif picked_theme not in allowed_themes:
        brief["theme"] = allowed_themes[0]
        site.theme_color = allowed_themes[0]

    try:
        data = await generate_site_content(api_key, base_url, model, brief)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    resolved_theme = ""
    if isinstance(data, dict):
        resolved_theme = _normalize_theme(str(data.get("theme") or ""), db)
    if resolved_theme not in allowed_themes:
        resolved_theme = picked_theme if picked_theme in allowed_themes else ""
    if resolved_theme not in allowed_themes:
        current_theme = (site.theme_color or "").strip().lower()
        resolved_theme = current_theme if current_theme in allowed_themes else allowed_themes[0]
    brief["theme"] = resolved_theme
    site.theme_color = resolved_theme
    if isinstance(data, dict):
        data["theme"] = resolved_theme
    if isinstance(data, dict):
        contact = data.get("contact")
        if not isinstance(contact, dict):
            contact = {}
            data["contact"] = contact
        for key in ("phone", "email", "address", "city"):
            if not str(contact.get(key) or "").strip():
                contact[key] = str(brief.get(key) or "").strip()
        if not str(data.get("tagline") or "").strip() and str(brief.get("tagline") or "").strip():
            data["tagline"] = str(brief["tagline"]).strip()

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
    preview = _builder_preview(build, site, school, db)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)

    state = _builder_state(build, conf, site, school, cfg, db)
    state["is_locked"] = False
    state["admin_mode"] = True
    return {
        "message": "Draft built. Review it, tweak content, then publish.",
        **_admin_builder_payload(db, school, state),
        "generated": data,
    }


@router.post("/website/admin/clients/{school_id}/ai-builder/draft")
def admin_client_ai_builder_autosave(
    school_id: int,
    body: AiBuilderDraftIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    build = _get_build_row(db, school.id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if isinstance(body.brief, dict):
        build.brief_json = json.dumps(body.brief, ensure_ascii=False)
    generated = body.generated
    if isinstance(generated, dict):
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
        build.generated_json = json.dumps(draft, ensure_ascii=False)
        build.brief_json = json.dumps(brief, ensure_ascii=False)
        if draft:
            build.status = "draft"

    preview = _builder_preview(build, site, school, db)
    has_logo = bool((site.logo_url if site else "") or _dict_from_json(build.brief_json).get("logo_url"))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)
    state = _builder_state(build, _get_ai_config(db), site, school, _website_module_cfg(db), db)
    state["is_locked"] = False
    state["admin_mode"] = True
    return {"message": "Draft saved.", **_admin_builder_payload(db, school, state)}


@router.post("/website/admin/clients/{school_id}/ai-builder/rewrite-section")
async def admin_client_ai_builder_rewrite(
    school_id: int,
    body: AiBuilderRewriteIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    conf = _get_ai_config(db)
    if _ai_locked_by_platform(_website_module_cfg(db)):
        raise HTTPException(status_code=403, detail="AI generation is locked platform-wide.")
    build = _get_build_row(db, school.id)
    draft = _dict_from_json(build.generated_json)
    if not draft:
        raise HTTPException(status_code=400, detail="Generate the draft first.")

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

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    preview = _builder_preview(build, site, school, db)
    has_logo = bool(brief.get("logo_url") or (site.logo_url if site else ""))
    build.completeness, _missing = _completeness(preview, has_logo=has_logo)
    db.commit()
    db.refresh(build)
    state = _builder_state(build, conf, site, school, _website_module_cfg(db), db)
    state["is_locked"] = False
    state["admin_mode"] = True
    return {"section": section, "value": rewritten, **_admin_builder_payload(db, school, state)}


@router.get("/website/admin/clients/{school_id}/ai-builder/preview-token")
def admin_client_ai_builder_preview_token(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site or not site.slug:
        raise HTTPException(status_code=400, detail="Build a draft first — no website exists yet.")
    token = _make_preview_token(school.id)
    return {
        "token": token,
        "expires_in": PREVIEW_TOKEN_TTL,
        "preview_path": f"/school/{site.slug}",
        "preview_url": f"/school/{site.slug}?preview_token={token}",
    }


@router.post("/website/admin/clients/{school_id}/ai-builder/submit")
def admin_client_ai_builder_submit(
    school_id: int,
    body: Optional[AiBuilderSubmitIn] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    conf = _get_ai_config(db)
    cfg = _website_module_cfg(db)
    build = _get_build_row(db, school.id)
    draft = _dict_from_json(build.generated_json)
    if not draft:
        raise HTTPException(status_code=400, detail="Build the draft with AI before publishing.")

    body = body or AiBuilderSubmitIn()
    brief = _dict_from_json(build.brief_json)
    for key, val in body.model_dump().items():
        if isinstance(val, str) and val.strip():
            if key in ("phone", "email", "address", "city"):
                brief[key] = val.strip()
            else:
                draft[key] = val.strip()

    site = _admin_ensure_site(db, school, str(draft.get("theme") or "royal"))
    _apply_ai_content(site, draft, brief)

    theme_pick = str(body.theme or draft.get("theme") or "").strip().lower()
    themes_allowed = _allowed_themes(cfg, db)
    if theme_pick in themes_allowed:
        site.theme_color = theme_pick
    elif (site.theme_color or "").lower() not in themes_allowed:
        site.theme_color = themes_allowed[0]
    if brief.get("phone"):
        site.phone = str(brief["phone"])[:40]
        site.whatsapp = str(brief["phone"])[:40]
    if brief.get("email"):
        site.email = str(brief["email"])[:160]
    if brief.get("school_name"):
        site.brand_name = str(brief["school_name"]).strip()[:180]

    if body.publish:
        site.is_published = True
        site.request_status = "published"
    elif not site.is_published:
        site.request_status = "requested"

    now = datetime.now(timezone.utc)
    build.status = "submitted"
    build.submitted_at = now
    build.is_locked = False
    build.locked_by = ""
    build.locked_at = None
    build.unlock_requested_at = None
    build.unlock_request_note = ""
    db.commit()
    db.refresh(site)
    db.refresh(build)

    state = _builder_state(build, conf, site, school, cfg, db)
    state["is_locked"] = False
    state["admin_mode"] = True
    return {
        "message": "Website published for the client." if body.publish else "Website content saved for the client.",
        **_admin_builder_payload(db, school, state),
    }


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
        "school_name": "SmartWeb Test School",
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
    return {"message": "Website content generated with AI.", "site": _site_out(site, school, db), "generated": data}


# ================= SUPER ADMIN MAIN SAAS WEBSITE CMS =================

DEFAULT_PLATFORM_THEME = "#EE6330"

DEFAULT_SAAS_SITE_CONTENT: Dict[str, Any] = {
    "brand": {
        "name": "SmartWeb",
        "powered_by": "by SELECTION AIM",
        "footer_powered_by": "Powered by SELECTION AIM",
        "theme": DEFAULT_PLATFORM_THEME,
    },
    "home": {
        "headline_prefix": "One platform for",
        "headline_highlight": "every business",
        "headline_suffix": "and every role.",
        "subtitle": "SmartWeb builds and runs your website, enquiries, staff, billing and reporting — for schools, coaching centres, universities, agencies, real estate, pharmacies, labs, hospitals, gyms and tax firms. One login, every category.",
        "primary_cta": "Request Free Demo",
        "secondary_cta": "See 40+ Live Designs",
        "flow_pills": ["🏫 School", "🎯 Coaching", "🏥 Hospital", "⚖️ Tax", "🏋️ Gym", "🌐 Website"],
        "campus_kpis": [
            {"value": "10+", "label": "Business categories"},
            {"value": "40+", "label": "Website themes"},
            {"value": "24h", "label": "Go-live time"},
            {"value": "1", "label": "Login for all"},
        ],
        "trust_strip": [
            {"badge": "CBSE", "name": "Delhi Public International Academy"},
            {"badge": "ICSE", "name": "St. Xavier's Global School"},
            {"badge": "IB", "name": "Greenwood International Academy"},
            {"badge": "K–12", "name": "State & Public Board Campuses"},
        ],
    },
    "features": {
        "heading": "One Platform. Every Business Category.",
        "subtitle": "Pick your category and SmartWeb ships the website, the enquiry pipeline and the operations dashboard that industry actually needs — no custom code, no separate vendor.",
        "steps": [
            {"emoji": "🎯", "badge": "STEP 1", "title": "Pick Your Category", "desc": "10 industries ready"},
            {"emoji": "🌐", "badge": "AI", "title": "Website Draft", "desc": "Full pages in minutes"},
            {"emoji": "🧾", "badge": "LIVE", "title": "Enquiries", "desc": "Pipeline + follow-up"},
            {"emoji": "👥", "badge": "ROLES", "title": "Team & Billing", "desc": "Permissions + reports"},
        ],
        "campus_cards": [
            {"image": "/stock/pexels-6129242.webp", "emoji": "🧾", "title": "Enquiry Desk", "tag": "Lead → Client"},
            {"image": "/stock/pexels-6476192.webp", "emoji": "👥", "title": "Team Workspace", "tag": "Roles & permissions"},
            {"image": "/stock/pexels-12903168.webp", "emoji": "🌐", "title": "Managed Website", "tag": "Domain + hosting"},
        ],
    },
    "websites": {
        "eyebrow": "Managed Websites for Every Industry",
        "heading": "Website designs for every business category",
        "cta_label": "Request Website Setup",
        "themes": [
            {"id": "emerald", "name": "Theme 1", "board": "CBSE", "swatch": "#00703c", "image": "/samples/school-emerald.png"},
            {"id": "crimson", "name": "Theme 2", "board": "ICSE", "swatch": "#9b0c29", "image": "/samples/school-crimson.png"},
            {"id": "royal", "name": "Theme 3", "board": "CBSE", "swatch": "#0d2d52", "image": "/samples/school-royal.png"},
            {"id": "indigo", "name": "Theme 4", "board": "IB", "swatch": "#0b3c63", "image": "/samples/school-indigo.png"},
        ],
    },
    "live_demo": {
        "eyebrow": "Instant Experience",
        "heading": "Live Websites Built on SmartWeb",
        "login_link_label": "Client Login",
        "portals": [],
    },
    "testimonials": {
        "eyebrow": "Client Reviews",
        "heading": "What Business Owners Say",
        "subtitle": "Real feedback from school owners, agency founders, clinic managers and gym operators running their business on SmartWeb.",
        "items": [
            {
                "name": "Academic Head",
                "role": "Principal",
                "meta": "CBSE School · New Delhi",
                "rating": 5,
                "quote": "Admissions, attendance and fee receipts moved into one dashboard. Our office saves close to two hours every single day.",
            },
            {
                "name": "Agency Founder",
                "role": "Director",
                "meta": "Digital Agency · Bengaluru",
                "rating": 5,
                "quote": "Our agency site and enquiry pipeline went live the same week. Leads now land in one dashboard instead of five inboxes.",
            },
            {
                "name": "Clinic Manager",
                "role": "Administrator",
                "meta": "Multispeciality Clinic · Noida",
                "rating": 5,
                "quote": "Patients book appointments online and the front desk sees every enquiry in one place. Setup took a single afternoon.",
            },
        ],
    },
    "faqs": {
        "eyebrow": "Questions & Answers",
        "heading": "Frequently Asked Questions",
        "subtitle": "Everything businesses ask before moving their website and operations onto SmartWeb.",
        "items": [
            {
                "question": "Which business categories are supported?",
                "answer": "Schools, coaching, universities, digital marketing, real estate, pharmacy, pathology, tax & accounting, gyms and hospitals/clinics — each with four ready designs and category-specific copy.",
            },
            {
                "question": "How long does it take to launch our website?",
                "answer": "Shared details are enough — AI drafts every page in minutes and the SmartWeb team publishes your site with a live link in 24–48 hours.",
            },
            {
                "question": "Can we use our own domain name?",
                "answer": "Yes. You can use a free subdomain instantly or connect your own .com / .in / .edu.in domain with DNS verification and free SSL.",
            },
            {
                "question": "Is our business and customer data safe?",
                "answer": "Every account gets an isolated tenant database with role-based access, so staff only see the modules allowed to them.",
            },
            {
                "question": "Does it work on mobile?",
                "answer": "SmartWeb is fully responsive — your website, enquiries and dashboard work smoothly on any phone or tablet.",
            },
            {
                "question": "What is included in the subscription?",
                "answer": "A managed website, enquiry pipeline, team roles and permissions, notices and reminders, reporting dashboards and ongoing support.",
            },
        ],
    },
    "contact": {
        "eyebrow": "Powered by SELECTION AIM",
        "heading": "Launch Your Business Website with SmartWeb",
        "form_title": "Book a Free Demo",
        "modal_heading": "Grow Your Business",
        "modal_highlight": "With SmartWeb",
        "modal_side_title": "Let's Build Your Website",
        "modal_side_desc": "Tell us your category and we will draft your website, enquiry flow and dashboard with SELECTION AIM.",
        "phone": "+91 97952 98080",
        "address": "Gurugram, Near Vatika Chowk, Haryana, India",
        "emails": [
            "info@selectionaim.com",
            "enquiry@selectionaim.com",
            "support@selectionaim.com",
            "business@selectionaim.com",
            "careers@selectionaim.com",
        ],
        "copyright_text": "SmartWeb · Powered by SELECTION AIM.",
    },
}


LEGACY_HOME_MARKERS = ("School Management", "Modern Schools", "campus ERP", "school website")


def _merge_saas_content(saved: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    merged = copy.deepcopy(DEFAULT_SAAS_SITE_CONTENT)
    if not isinstance(saved, dict):
        return merged
    # One-time copy refresh: the platform went multi-industry, so legacy school-only
    # marketing copy stored in older DB rows is replaced with the new category copy.
    saved_home = saved.get("home") if isinstance(saved.get("home"), dict) else {}
    is_legacy = any(
        marker in f"{saved_home.get('headline_prefix', '')} {saved_home.get('headline_highlight', '')} {saved_home.get('headline_suffix', '')} {saved_home.get('subtitle', '')}"
        for marker in LEGACY_HOME_MARKERS
    )
    if is_legacy:
        for stale_key in ("home", "features", "testimonials", "faqs"):
            saved.pop(stale_key, None)
        # Contact keeps real phone/email/address — only the school-specific copy is refreshed.
        saved_contact = saved.get("contact") if isinstance(saved.get("contact"), dict) else {}
        for copy_key, default_val in merged["contact"].items():
            if copy_key in ("phone", "address", "emails", "copyright_text"):
                continue
            saved_contact.pop(copy_key, None)
        saved["contact"] = saved_contact
    saved_websites = saved.get("websites") if isinstance(saved.get("websites"), dict) else {}
    if saved_websites.get("eyebrow") == "Managed School Websites":
        saved_websites = {**saved_websites, **{
            "eyebrow": merged["websites"]["eyebrow"],
            "heading": merged["websites"]["heading"],
        }}
    for section_key, default_section in merged.items():
        incoming = saved_websites if section_key == "websites" else saved.get(section_key)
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
    category: Optional[str] = ""
    country: Optional[str] = ""


class SaasDemoEnquiryUpdateIn(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None


WEBSITE_SAMPLE_THEMES: List[Dict[str, Any]] = [
    {
        "id": t["theme_key"],
        "label": t["label"],
        "tag": t["tag"],
        "layout": t["layout"],
        "swatch": t["swatch"],
        "accent": t["accent"],
        "image": t["image"],
        "desc": t["description"],
    }
    for t in SEED_WEBSITE_THEMES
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
            "category": (getattr(s, "business_category", "") or "school"),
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

    active_themes = _theme_rows(db, active_only=True)
    samples = [_sample_payload(t) for t in active_themes] or WEBSITE_SAMPLE_THEMES

    # Design Portfolio = Super Admin hand-picked clients from Client Control.
    approved_ids = {s.id for s in schools if tenant_status(s) == "active"}
    portfolio = []
    theme_samples = []
    for row in related_schools:
        site = sites.get(row["id"])
        if not row["slug"] or row["id"] not in approved_ids:
            continue
        if not (site and site.portfolio_visible):
            continue
        theme_key = ((site.portfolio_theme or "") if site else "") or row["theme_color"]
        # Only an explicit Super Admin override needs the preview overlay; otherwise
        # the portfolio mirrors the school's own live theme + colours.
        override = (site.portfolio_theme or "").strip() if site else ""
        portfolio.append({**row, "preview_theme": override})
        theme_samples.append(
            {
                "id": theme_key,
                "slug": row["slug"],
                "school_id": row["id"],
                "school_name": row["name"],
                "board": row["board"],
                "city": row["city"],
                "category": row.get("category") or "school",
            }
        )

    # Category catalog → its shipped starter themes + live client websites.
    # Legacy base layouts (keys emerald/crimson/royal/indigo) are engine skeletons,
    # not portfolio designs; every named design shows up under its category.
    by_category: Dict[str, List[Dict[str, Any]]] = {}
    for t in samples:
        if str(t.get("id") or "") in THEME_LAYOUTS:
            continue
        label = re.sub(r"^theme\s*\d+\s*[·:\-–]*\s*", "", str(t.get("label") or ""), flags=re.I).strip()
        item = {**t, "label": label} if label else t
        by_category.setdefault(str(item.get("category") or "school"), []).append(item)
    clients_by_category: Dict[str, List[Dict[str, Any]]] = {}
    for row in portfolio:
        clients_by_category.setdefault(str(row.get("category") or "school"), []).append(row)

    categories = []
    for cat in site_categories.CATEGORIES:
        key = cat["key"]
        categories.append(
            {
                **cat,
                "themes": by_category.get(key, []),
                "clients": clients_by_category.get(key, []),
            }
        )

    return {
        "samples": samples,
        "themes": samples,
        "categories": categories,
        "layouts": list(THEME_LAYOUTS),
        "portals": portals,
        "schools": related_schools,
        "portfolio": portfolio,
        "theme_samples": theme_samples,
        "preview_slug": preview_slug or (related_schools[0]["slug"] if related_schools else ""),
    }


@router.get("/public/theme-samples/{theme_key}")
def get_public_theme_sample(theme_key: str, db: Session = Depends(get_db)):
    """Standalone preview of one theme (no client needed) for the Design Portfolio."""
    key = (theme_key or "").strip().lower()
    seed_website_themes(db)
    row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()

    demo = site_categories.theme_demo_payloads().get(key) or {}
    if not row and not demo:
        raise HTTPException(status_code=404, detail="Theme not found.")

    if row:
        design = _safe_json_obj(row.layout_spec_json)
        content = _safe_json_obj(row.content_json)
        meta = {
            "key": row.theme_key,
            "label": row.label,
            "tag": row.tag or "",
            "category": row.category or "school",
            "layout": row.layout or "emerald",
            "swatch": row.swatch or "#00703c",
            "accent": row.accent or "#facc15",
            "description": row.description or "",
        }
    else:
        design = demo.get("design") or {}
        content = demo.get("content") or {}
        meta = {k: demo.get(k) for k in ("key", "label", "tag", "category", "layout", "swatch", "accent", "description")}

    demo_contents = site_categories.CATEGORY_COPY.get(meta.get("category") or "school", {})
    contact = content.get("contact") if isinstance(content.get("contact"), dict) else {}
    brand = content.get("brand_name") or demo_contents.get("brand") or meta["label"]

    w = {
        "exists": True,
        "slug": "",
        "brand_name": brand,
        "tagline": content.get("tagline") or "",
        "hero_title": content.get("hero_title") or "",
        "hero_subtitle": content.get("hero_subtitle") or "",
        "board": meta.get("tag") or "",
        "admission_session": current_session(),
        "admissions_open": True,
        "admission_notice": "",
        "classes_offered": "",
        "admission_fee_note": "",
        "programs": content.get("programmes") or [],
        "gallery": [],
        "faqs": content.get("faqs") or [],
        "photos": [],
        "videos": [],
        "theme_images": {},
        "theme_controls": {},
        "about_title": content.get("about_title") or "",
        "about_description": content.get("about") or "",
        "principal_message": "",
        "years_excellence": "",
        "affiliation_no": "",
        "school_code": "",
        "phone": contact.get("phone", ""),
        "whatsapp": contact.get("phone", ""),
        "email": contact.get("email", ""),
        "address": contact.get("address", ""),
        "city": contact.get("address", ""),
        "school_hours": "",
        "transport_available": False,
        "transport_note": "",
        "google_maps_url": "",
        "social": {},
        "theme_color": meta.get("layout") or "emerald",
        "theme_layout": meta.get("layout") or "emerald",
        "theme_swatch": meta.get("swatch") or "#00703c",
        "theme_accent": meta.get("accent") or "#facc15",
        "theme_label": meta.get("label") or "",
        "theme_category": meta.get("category") or "school",
        "theme_design": design,
        "theme_content": content,
        "is_published": True,
    }
    return {
        "theme": meta,
        "website": w,
        "category": site_categories.CATEGORY_BY_KEY.get(meta.get("category") or "school"),
    }


def _theme_module_toggle(db: Session, key: str, enabled: bool) -> None:
    """Keep the website module's enabled-theme list in sync with the registry."""
    try:
        from app.api.v1.features import _module_config

        mod = db.query(FeatureModule).filter(FeatureModule.module_key == "website").first()
        if not mod:
            return
        cfg = _module_config(mod)
        current = cfg.get("themes")
        if not isinstance(current, list) or not current:
            # Empty list means "all active themes" — nothing to sync.
            return
        picked = {str(x).strip().lower() for x in current}
        changed = False
        if enabled and key not in picked:
            current = list(current) + [key]
            changed = True
        elif not enabled and key in picked:
            current = [x for x in current if str(x).strip().lower() != key]
            changed = True
        if changed and current:
            cfg["themes"] = current
            mod.config_json = json.dumps(cfg, ensure_ascii=False)
            db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()


class WebsiteThemeIn(BaseModel):
    key: Optional[str] = None
    label: str
    tag: Optional[str] = ""
    layout: Optional[str] = "emerald"
    swatch: Optional[str] = "#00703c"
    accent: Optional[str] = "#facc15"
    image: Optional[str] = ""
    description: Optional[str] = ""
    category: Optional[str] = "school"
    source: Optional[str] = "manual"
    design: Optional[Dict[str, Any]] = None
    content: Optional[Dict[str, Any]] = None
    is_active: Optional[bool] = True
    sort_order: Optional[int] = None


class WebsiteThemeUpdateIn(BaseModel):
    label: Optional[str] = None
    tag: Optional[str] = None
    layout: Optional[str] = None
    swatch: Optional[str] = None
    accent: Optional[str] = None
    image: Optional[str] = None
    description: Optional[str] = None
    category: Optional[str] = None
    design: Optional[Dict[str, Any]] = None
    content: Optional[Dict[str, Any]] = None
    is_active: Optional[bool] = None
    sort_order: Optional[int] = None


class AiThemeDraftIn(BaseModel):
    category: str = "school"
    brand_name: Optional[str] = ""
    notes: Optional[str] = ""
    language: Optional[str] = "English"
    base_layout: Optional[str] = ""
    label: Optional[str] = ""


class WebsiteThemeOrderIn(BaseModel):
    order: List[str]


def _theme_hex(value: Optional[str], fallback: str) -> str:
    raw = (value or "").strip()
    return raw.lower() if _HEX_COLOR_RE.match(raw) else fallback


def _theme_layout(value: Optional[str]) -> str:
    raw = (value or "").strip().lower()
    return raw if raw in THEME_LAYOUTS else "emerald"


def _theme_key_from(label: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (label or "").strip().lower()).strip("-")[:32] or "theme"
    if not base[0].isalpha():
        base = f"theme-{base}"[:38]
    key = base
    i = 2
    while key in taken:
        key = f"{base}-{i}"[:38]
        i += 1
    return key


@router.post("/website/admin/themes/ai-draft")
async def admin_ai_theme_draft(
    body: AiThemeDraftIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """AI designs a brand-new theme (layout spec + colour tokens + full copy).

    Nothing is persisted — Super Admin reviews/edits the draft, then saves it as a
    real registry theme so every client surface picks it up instantly.
    """
    api_key, base_url, model = _resolve_ai_call(_get_ai_config(db))
    category = (body.category or "school").strip().lower()
    if category not in AI_THEME_CATEGORY_LABELS:
        category = "school"
    try:
        result = await generate_theme_design(
            api_key,
            base_url,
            model,
            category,
            (body.brand_name or "").strip()[:80],
            (body.notes or "").strip()[:600],
            (body.language or "English").strip()[:40],
            _theme_layout(body.base_layout) if (body.base_layout or "").strip() else "",
        )
    except Exception as exc:  # noqa: BLE001 — surface provider/auth errors to the UI
        raise HTTPException(status_code=400, detail=str(exc)[:400]) from exc

    design = result.get("design") if isinstance(result.get("design"), dict) else {}
    colors = result.get("colors") if isinstance(result.get("colors"), dict) else {}
    content = result.get("content") if isinstance(result.get("content"), dict) else {}
    sections = [
        str(s).strip().lower()
        for s in (design.get("sections") or [])
        if str(s).strip().lower() in AI_THEME_SECTIONS
    ]
    spec = {
        "hero_style": _pick(design.get("hero_style"), ["split", "full-image", "gradient", "minimal"], "split"),
        "nav_style": _pick(design.get("nav_style"), ["topbar", "pill", "centered"], "topbar"),
        "card_style": _pick(design.get("card_style"), ["soft", "sharp", "glass"], "soft"),
        "density": _pick(design.get("density"), ["airy", "balanced", "compact"], "balanced"),
        "font_pair": _pick(design.get("font_pair"), ["modern", "classic", "editorial", "geometric"], "modern"),
        "radius": max(6, min(int(design.get("radius") or 16), 28)),
        "sections": sections or ["hero", "about", "programmes", "gallery", "faq", "contact"],
        "colors": {
            "primary": _theme_hex(colors.get("primary"), "#0f766e"),
            "accent": _theme_hex(colors.get("accent"), "#f59e0b"),
            "surface": _theme_hex(colors.get("surface"), "#f8fafc"),
            "ink": _theme_hex(colors.get("ink"), "#0f172a"),
        },
    }

    label = (body.label or "").strip() or str(result.get("label") or "").strip() or "AI Theme"
    used = {t.theme_key for t in db.query(WebsiteTheme).all()}
    # Normalise "Theme 4 · X" numbering so the registry reads in creation order.
    next_no = int(db.query(func.count(WebsiteTheme.id)).scalar() or 0) + 1
    clean = re.sub(r"^theme\s*\d+\s*[·:\-–]*\s*", "", label, flags=re.I).strip() or "Custom Design"
    label = f"Theme {next_no} · {clean}"[:80]
    tag = re.sub(r"^theme\s*\d+\s*[·:\-–]*\s*", "", str(result.get("tag") or ""), flags=re.I).strip()
    return {
        "draft": {
            "key": _theme_key_from(label, used),
            "label": label,
            "tag": (tag or f"{category.title()} · AI")[:80],
            "category": category or "school",
            "layout": _theme_layout(design.get("layout") or body.base_layout),
            "swatch": spec["colors"]["primary"],
            "accent": spec["colors"]["accent"],
            "image": "",
            "description": str(content.get("tagline") or "").strip()[:300],
            "design": spec,
            "content": content,
            "is_active": True,
            "source": "ai",
        },
        "categories": [{"id": k, "label": v["label"]} for k, v in AI_THEME_CATEGORY_LABELS.items()],
    }


@router.get("/website/admin/themes")
def admin_list_website_themes(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    rows = _theme_rows(db)
    usage = dict(
        db.query(SchoolWebsite.theme_color, func.count(SchoolWebsite.id))
        .group_by(SchoolWebsite.theme_color)
        .all()
    )
    themes = []
    for row in rows:
        item = _theme_out(row)
        item["in_use"] = int(usage.get(row.theme_key, 0))
        themes.append(item)
    return {"themes": themes, "layouts": list(THEME_LAYOUTS)}


@router.post("/website/admin/themes")
def admin_create_website_theme(
    body: WebsiteThemeIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    label = (body.label or "").strip()[:80]
    if not label:
        raise HTTPException(status_code=400, detail="Theme name is required.")
    seed_website_themes(db)
    taken = {t.theme_key for t in db.query(WebsiteTheme).all()}
    key = (body.key or "").strip().lower()
    if key and not THEME_KEY_RE.match(key):
        raise HTTPException(status_code=400, detail="Theme key must be lowercase letters, numbers or dashes.")
    if not key:
        key = _theme_key_from(label, taken)
    if key in taken:
        raise HTTPException(status_code=409, detail="A theme with this key already exists.")
    max_order = db.query(func.max(WebsiteTheme.sort_order)).scalar() or 0
    row = WebsiteTheme(
        theme_key=key,
        label=label,
        tag=(body.tag or "").strip()[:80],
        layout=_theme_layout(body.layout),
        swatch=_theme_hex(body.swatch, "#00703c"),
        accent=_theme_hex(body.accent, "#facc15"),
        image=(body.image or "").strip()[:300],
        description=(body.description or "").strip()[:300],
        category=(body.category or "school").strip().lower()[:40],
        source="ai" if (body.source or "").strip().lower() == "ai" else "manual",
        layout_spec_json=json.dumps(body.design or {}, ensure_ascii=False),
        content_json=json.dumps(body.content or {}, ensure_ascii=False),
        is_active=bool(body.is_active is not False),
        is_system=False,
        sort_order=int(body.sort_order) if body.sort_order is not None else int(max_order) + 10,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    _theme_module_toggle(db, row.theme_key, bool(row.is_active))
    return {"message": "Theme created.", "theme": _theme_out(row)}


@router.put("/website/admin/themes/{theme_id}")
def admin_update_website_theme(
    theme_id: int,
    body: WebsiteThemeUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    fields = body.model_fields_set
    if "label" in fields:
        label = (body.label or "").strip()[:80]
        if not label:
            raise HTTPException(status_code=400, detail="Theme name cannot be empty.")
        row.label = label
    if "tag" in fields:
        row.tag = (body.tag or "").strip()[:80]
    if "layout" in fields:
        row.layout = _theme_layout(body.layout)
    if "swatch" in fields:
        row.swatch = _theme_hex(body.swatch, row.swatch or "#00703c")
    if "accent" in fields:
        row.accent = _theme_hex(body.accent, row.accent or "#facc15")
    if "image" in fields:
        row.image = (body.image or "").strip()[:300]
    if "description" in fields:
        row.description = (body.description or "").strip()[:300]
    if "category" in fields:
        row.category = (body.category or "school").strip().lower()[:40]
    if "design" in fields and body.design is not None:
        row.layout_spec_json = json.dumps(body.design or {}, ensure_ascii=False)
    if "content" in fields and body.content is not None:
        row.content_json = json.dumps(body.content or {}, ensure_ascii=False)
    if "is_active" in fields and body.is_active is not None:
        row.is_active = bool(body.is_active)
    if "sort_order" in fields and body.sort_order is not None:
        row.sort_order = int(body.sort_order)
    db.commit()
    db.refresh(row)
    if "is_active" in fields:
        _theme_module_toggle(db, row.theme_key, bool(row.is_active))
    return {"message": "Theme updated.", "theme": _theme_out(row)}


@router.post("/website/admin/themes/reorder")
def admin_reorder_website_themes(
    body: WebsiteThemeOrderIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    seed_website_themes(db)
    rows = {t.theme_key: t for t in db.query(WebsiteTheme).all()}
    unknown = [k for k in body.order if k not in rows]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown theme(s): {', '.join(unknown[:5])}")
    for idx, key in enumerate(body.order):
        rows[key].sort_order = (idx + 1) * 10
    db.commit()
    return {"message": "Theme order saved.", "themes": [_theme_out(t) for t in _theme_rows(db)]}


@router.delete("/website/admin/themes/{theme_id}")
def admin_delete_website_theme(
    theme_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    if row.is_system:
        raise HTTPException(status_code=400, detail="Built-in themes cannot be deleted. Disable it instead.")
    in_use = db.query(SchoolWebsite).filter(SchoolWebsite.theme_color == row.theme_key).count()
    if in_use:
        raise HTTPException(
            status_code=409,
            detail=f"{in_use} school website(s) still use this theme. Switch them first or disable the theme.",
        )
    db.delete(row)
    db.commit()
    _theme_module_toggle(db, row.theme_key, False)
    return {"message": "Theme deleted."}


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
        "brand_name": str(brand.get("name") or "SmartWeb"),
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
        category=(body.category or "").strip()[:40],
        country=(body.country or "").strip()[:60],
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
                "category": getattr(r, "category", "") or "",
                "country": getattr(r, "country", "") or "",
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
        "websites": [_site_out(w, None, db) for w in db.query(SchoolWebsite).all()],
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
                    "category": (getattr(sch, "business_category", "") or "school"),
                    "is_active": bool(sch.is_active),
                    "status": tenant_status(sch),
                    "review_note": sch.review_note or "",
                    "approved_at": sch.approved_at.isoformat() if sch.approved_at else None,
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
                    "gallery_photo_limit": int(site.gallery_photo_limit or 50) if site else 50,
                    "gallery_video_limit": int(site.gallery_video_limit or 50) if site else 50,
                    "portfolio_visible": bool(site.portfolio_visible) if site else False,
                    "portfolio_theme": (site.portfolio_theme or "") if site else "",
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


@router.delete("/website/admin/clients/{school_id}")
def admin_delete_client_school(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Permanently remove a client school and every record that belongs to it."""
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    if (school.role or "") == "super_admin":
        raise HTTPException(status_code=400, detail="The platform account cannot be deleted.")

    name = school.school_name
    for model in (
        AttendanceRecord,
        FeePayment,
        AdmissionApplication,
        Student,
        SchoolNotice,
        WebsiteInquiry,
        AiWebsiteBuild,
        SchoolStaffMember,
        SchoolFeature,
    ):
        try:
            db.query(model).filter(model.school_id == school.id).delete(synchronize_session=False)
        except Exception:  # noqa: BLE001 — table may not exist yet
            db.rollback()

    # Auth logins, reminders, diary, materials, theme/domain row.
    for table in (
        "auth_users",
        "fee_reminder_settings",
        "fee_reminder_schedules",
        "fee_reminder_logs",
        "study_materials",
        "daily_diary_entries",
        "fee_configurations",
    ):
        try:
            db.execute(text(f"DELETE FROM {table} WHERE school_id = :sid"), {"sid": school.id})
        except Exception:  # noqa: BLE001
            db.rollback()

    db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).delete(synchronize_session=False)
    db.delete(school)
    db.commit()
    return {"deleted": True, "id": school_id, "school_name": name}


class ClientPortfolioIn(BaseModel):
    visible: bool = True
    theme_key: Optional[str] = ""


@router.put("/website/admin/clients/{school_id}/portfolio")
def admin_set_client_portfolio(
    school_id: int,
    body: ClientPortfolioIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Toggle a client in the public Design Portfolio and pick the previewed theme."""
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        seed_website_themes(db)
        desired = _slugify(school.school_name, f"school-{school.id}")
        site = SchoolWebsite(
            school_id=school.id,
            slug=_unique_slug(db, desired, school.id),
            brand_name=school.school_name,
            theme_color=_normalize_theme(body.theme_key or "emerald", db, include_inactive=True),
            board=(school.board or "CBSE").strip()[:80],
            city=(school.city or "").strip()[:100],
        )
        db.add(site)
        db.flush()

    site.portfolio_visible = bool(body.visible)
    if body.theme_key:
        site.portfolio_theme = _normalize_theme(body.theme_key, db, include_inactive=True)[:80]
    db.commit()
    return {
        "school_id": school.id,
        "slug": site.slug,
        "portfolio_visible": bool(site.portfolio_visible),
        "portfolio_theme": site.portfolio_theme or "",
    }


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
    category: Optional[str] = "school"
    # ── optional instant website provisioning ──
    slug: Optional[str] = None            # subdomain label, e.g. "gd-school"
    theme_key: Optional[str] = None       # registry theme, e.g. "emerald"
    publish: Optional[bool] = False       # publish on <slug>.<root_domain>
    brand_name: Optional[str] = ""
    tagline: Optional[str] = ""
    hero_title: Optional[str] = ""
    hero_subtitle: Optional[str] = ""
    logo_url: Optional[str] = ""
    admission_session: Optional[str] = ""
    classes_offered: Optional[str] = ""
    address: Optional[str] = ""
    school_hours: Optional[str] = ""
    whatsapp: Optional[str] = ""
    facebook_url: Optional[str] = ""
    instagram_url: Optional[str] = ""
    youtube_url: Optional[str] = ""


class AdminClientProfileIn(BaseModel):
    school_name: Optional[str] = None
    principal_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    board: Optional[str] = None
    affiliation_no: Optional[str] = None
    school_code: Optional[str] = None
    category: Optional[str] = None


class ClientPasswordResetIn(BaseModel):
    password: Optional[str] = None


class AdminClientWebsiteIn(BaseModel):
    is_published: Optional[bool] = None
    slug: Optional[str] = None
    custom_domain: Optional[str] = None
    domain_status: Optional[str] = None
    theme_color: Optional[str] = None
    theme_key: Optional[str] = None      # alias so the theme picker can post either field
    gallery_photo_limit: Optional[int] = None
    gallery_video_limit: Optional[int] = None


class AdminClientCredentialsIn(BaseModel):
    email: Optional[str] = None
    password: Optional[str] = None
    principal_name: Optional[str] = None


def _sync_identity_credentials(db: Session, school: School, email: Optional[str] = None, password: Optional[str] = None) -> dict:
    """Mirror a password/email change into the identity layer (Firebase or AuthUser)."""
    from app.core import firebase_auth as fb

    result = {"firebase": False, "auth_user": False}
    user = db.query(AuthUser).filter(AuthUser.school_id == school.id).first()
    if user is None and email:
        user = db.query(AuthUser).filter(AuthUser.email == email).first()
    if user is None:
        return result

    if email and user.email != email:
        user.email = email
        result["auth_user"] = True
        if user.firebase_uid and fb.is_configured():
            result["firebase"] = bool(fb.set_email(user.firebase_uid, email))
    if password:
        user.perms_version = (user.perms_version or 1) + 1
        result["auth_user"] = True
        if user.firebase_uid and fb.is_configured():
            result["firebase"] = bool(fb.set_password(user.firebase_uid, password))
    return result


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

    password = (body.password or "").strip() or f"SmartWeb@{_digits(6)}"
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    cat_key = (body.category or "school").strip().lower()
    if cat_key not in site_categories.CATEGORY_KEYS:
        cat_key = "school"

    school = School(
        school_name=name,
        principal_name=owner,
        email=email,
        password_hash=hash_password(password),
        phone=(body.phone or "").strip()[:40],
        city=(body.city or "").strip()[:100],
        board=(body.board or "CBSE").strip()[:60],
        role="school",
        business_category=cat_key,
        is_active=True,
    )
    db.add(school)
    db.commit()
    db.refresh(school)

    # ── Instant website: subdomain + theme + optional publish (demo hosting) ──
    wants_site = any(
        [
            (body.slug or "").strip(),
            (body.theme_key or "").strip(),
            bool(body.publish),
            (body.brand_name or "").strip(),
        ]
    )
    site = None
    if wants_site:
        seed_website_themes(db)
        brand = (body.brand_name or "").strip()[:180] or school.school_name
        desired = (body.slug or "").strip() or _slugify(brand, f"school-{school.id}")
        clean_slug = _unique_slug(db, desired, school.id)
        theme_key = _normalize_theme(body.theme_key or "emerald", db, include_inactive=True)
        board = (body.board or "CBSE").strip()[:80]
        city = (body.city or "").strip()[:100]
        classes = (body.classes_offered or "").strip()[:200] or "Playway to Class VIII"
        hours = (body.school_hours or "").strip()[:140] or "Mon – Sat · 8:00 AM – 2:30 PM"
        addr = (body.address or "").strip()[:300] or (body.city or "").strip()
        social = {
            k: v
            for k, v in {
                "facebook": (body.facebook_url or "").strip()[:300],
                "instagram": (body.instagram_url or "").strip()[:300],
                "youtube": (body.youtube_url or "").strip()[:300],
            }.items()
            if v
        }
        auto_tagline = (body.tagline or "").strip()[:220] or (
            f"{board}-affiliated campus in {city}" if city else f"{board}-affiliated campus"
        )
        cat_copy = site_categories.CATEGORY_COPY.get(cat_key, {})
        is_senior = any(k in classes.upper() for k in ("XII", "XI", "SENIOR"))
        programs = [
            {
                "title": "Pre-Primary & Foundational Wing (Nursery – KG)",
                "description": "Activity-based Montessori learning, phonics, storytelling, safe play arenas, and dedicated early-childhood educators.",
            },
            {
                "title": "Primary School (Classes I – V)",
                "description": "Strong foundations in English, Mathematics, EVS, art, and joyful project-based assessments.",
            },
            {
                "title": "Middle School (Classes VI – VIII)",
                "description": "Experiential STEM labs, coding basics, Olympiad preparation, public speaking, and inter-school sports coaching.",
            },
        ]
        if is_senior:
            programs.append(
                {
                    "title": "Senior Secondary (Classes IX – XII)",
                    "description": "Science, Commerce & Humanities streams with competitive-exam mentorship and a strong board-exam track record.",
                }
            )
        if cat_key != "school" and cat_copy:
            auto_tagline = (body.tagline or "").strip()[:220] or cat_copy["tagline"]
            programs = [dict(p) for p in cat_copy["programmes"]]
            classes = classes or cat_copy["programmes"][0]["meta"]
        site = SchoolWebsite(
            school_id=school.id,
            slug=clean_slug,
            brand_name=brand,
            theme_color=theme_key,
            tagline=auto_tagline,
            hero_title=(body.hero_title or "").strip()[:240] or f"Shaping Bright Futures at {brand}",
            hero_subtitle=(body.hero_subtitle or "").strip()
            or f"{board}-affiliated campus{(' in ' + city) if city else ''} offering smart classrooms, holistic academics, sports & online admissions for Session "
            f"{(body.admission_session or current_session())}.",
            logo_url=(body.logo_url or "").strip()[:300],
            board=(body.board or "CBSE").strip()[:80],
            admission_session=(body.admission_session or current_session()).strip()[:40],
            classes_offered=classes,
            phone=(body.phone or "").strip()[:40],
            whatsapp=(body.whatsapp or body.phone or "").strip()[:40],
            email=email,
            city=city,
            address=addr,
            school_hours=hours,
            social_json=json.dumps(social),
            programs_json=json.dumps(programs),
            about_title=f"About {brand}",
            about_description=(
                f"{brand}{(' in ' + city) if city else ''} delivers strong academic foundations, modern classrooms, "
                "dedicated mentorship, and all-round student development."
            ),
            principal_message="",
            is_published=bool(body.publish),
            request_status="published" if body.publish else "not_requested",
            requested_theme=theme_key,
        )
        db.add(site)
        db.commit()
        db.refresh(site)

    data = {
        "school": {
            "id": school.id,
            "school_name": school.school_name,
            "principal_name": school.principal_name,
            "email": school.email,
            "phone": school.phone or "",
            "city": school.city or "",
            "board": (school.board or "CBSE"),
            "category": (school.business_category or "school"),
            "is_active": bool(school.is_active),
            "student_count": 0,
            "admission_count": 0,
        },
        "login_email": email,
        "temp_password": password,
        "message": f"{school.school_name} created. Share the login credentials with the school.",
    }
    if site is not None:
        data["website"] = _site_out(site, school, db)
        data["subdomain"] = site.slug
        data["subdomain_url"] = _subdomain_url(site.slug)
        data["hosted_url"] = _hosted_url(site.slug)
        data["is_published"] = bool(site.is_published)
        data["message"] = (
            f"{school.school_name} created"
            + (f" and published at {_subdomain_url(site.slug)}" if site.is_published else " with a draft website")
            + ". Share the login credentials with the school."
        )
    return data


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
    if body.category is not None:
        cat = (body.category or "").strip().lower()
        school.business_category = cat if cat in site_categories.CATEGORY_KEYS else "school"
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
        "category": school.business_category or "school",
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
    password = (body.password or "").strip() or f"SmartWeb@{_digits(6)}"
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    school.password_hash = hash_password(password)
    sync = _sync_identity_credentials(db, school, password=password)
    db.commit()
    return {
        "school_id": school.id,
        "login_email": school.email,
        "temp_password": password,
        "identity_synced": sync,
        "message": "Owner password reset. Share the new credentials securely.",
    }


@router.post("/website/admin/clients/{school_id}/credentials")
def admin_set_client_credentials(
    school_id: int,
    body: AdminClientCredentialsIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Set the client owner's login email and/or password from the admin panel."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    new_email = (body.email or "").strip().lower()[:160]
    if new_email:
        if "@" not in new_email or "." not in new_email.split("@")[-1]:
            raise HTTPException(status_code=400, detail="Enter a valid login email address.")
        if new_email != school.email and _email_taken(db, new_email):
            raise HTTPException(status_code=409, detail="This email is already used by another account.")
        school.email = new_email

    password = (body.password or "").strip()
    if password and len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    if password:
        school.password_hash = hash_password(password)

    if body.principal_name is not None and body.principal_name.strip():
        school.principal_name = body.principal_name.strip()[:120]

    # Keep the public website contact email in sync with the login email.
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if site is not None and new_email:
        site.email = new_email

    sync = _sync_identity_credentials(
        db, school, email=new_email or None, password=password or None
    )
    db.commit()
    db.refresh(school)
    return {
        "school_id": school.id,
        "login_email": school.email,
        "temp_password": password or "",
        "password_changed": bool(password),
        "email_changed": bool(new_email),
        "login_url": f"{_hosting_base_url()}/login",
        "identity_synced": sync,
        "message": "Client login credentials updated." if password else "Client login email updated.",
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
        new_domain = _normalize_client_domain(body.custom_domain)
        if new_domain:
            owner = _domain_in_use(db, new_domain, school.id)
            if owner:
                raise HTTPException(status_code=409, detail=f"{new_domain} is already mapped to {owner}.")
        site.custom_domain = new_domain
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
    if body.theme_color is not None or body.theme_key is not None:
        site.theme_color = _normalize_theme(body.theme_color or body.theme_key, db, include_inactive=True)
        site.requested_theme = site.theme_color
    if body.gallery_photo_limit is not None:
        site.gallery_photo_limit = _clamp_limit(body.gallery_photo_limit, MAX_GALLERY_PHOTOS)
    if body.gallery_video_limit is not None:
        site.gallery_video_limit = _clamp_limit(body.gallery_video_limit, MAX_GALLERY_VIDEOS)

    db.commit()
    db.refresh(site)
    applied_theme = _theme_by_key(db, site.theme_color)
    return {
        "school_id": school.id,
        "slug": site.slug,
        "is_published": bool(site.is_published),
        "request_status": site.request_status,
        "custom_domain": site.custom_domain or "",
        "domain_status": site.domain_status or "none",
        "theme_color": site.theme_color or "royal",
        "theme_key": (applied_theme.theme_key if applied_theme else site.theme_color) or "royal",
        "theme_label": (applied_theme.label if applied_theme else "") or "",
        "theme_layout": (applied_theme.layout if applied_theme else "") or "",
        "theme_swatch": (applied_theme.swatch if applied_theme else "") or "",
        "theme_accent": (applied_theme.accent if applied_theme else "") or "",
        "theme_preview_url": f"/school/{site.slug}?preview_theme={site.theme_color}&own=1",
        "gallery_photo_limit": _gallery_limits(site)[0],
        "gallery_video_limit": _gallery_limits(site)[1],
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


@router.put("/website/admin/clients/{school_id}/videos")
def admin_update_client_videos(
    school_id: int,
    body: GalleryVideosIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Super Admin control of a client's video gallery (same rules as the client endpoint)."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = SchoolWebsite(
            school_id=school.id,
            slug=_unique_slug(db, school.school_name or f"school-{school.id}", school.id),
            brand_name=school.school_name,
            request_status="not_requested",
        )
        db.add(site)
        db.flush()
    cleaned = _clean_videos(body.videos, _gallery_limits(site)[1])
    site.videos_json = json.dumps(cleaned, ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {"message": "Video gallery updated.", "videos": cleaned, "website": _site_out(site, school, db)}


class ThemeControlsIn(BaseModel):
    theme_controls: Dict[str, Any] = {}


class AdminSiteContentIn(BaseModel):
    """Partial website content update — every page of the theme, lists allow empty (= delete all)."""

    # Home / brand
    brand_name: Optional[str] = None
    tagline: Optional[str] = None
    logo_url: Optional[str] = None
    hero_title: Optional[str] = None
    hero_subtitle: Optional[str] = None
    board: Optional[str] = None
    # Admissions
    admissions_open: Optional[bool] = None
    admission_session: Optional[str] = None
    admission_notice: Optional[str] = None
    classes_offered: Optional[str] = None
    admission_fee_note: Optional[str] = None
    # About
    about_title: Optional[str] = None
    about_description: Optional[str] = None
    principal_message: Optional[str] = None
    years_excellence: Optional[str] = None
    affiliation_no: Optional[str] = None
    school_code: Optional[str] = None
    # Contact & footer
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    school_hours: Optional[str] = None
    transport_available: Optional[bool] = None
    transport_note: Optional[str] = None
    google_maps_url: Optional[str] = None
    social: Optional[Dict[str, str]] = None
    # Lists
    programs: Optional[List[ProgramItemIn]] = None
    gallery: Optional[List[GalleryItemIn]] = None
    photos: Optional[List[Dict[str, Any]]] = None
    videos: Optional[List[Dict[str, Any]]] = None
    faqs: Optional[List[Dict[str, Any]]] = None
    theme_images: Optional[Dict[str, str]] = None
    theme_controls: Optional[Dict[str, Any]] = None


_SITE_TEXT_FIELDS = {
    "brand_name": 180,
    "tagline": 220,
    "logo_url": 300,
    "hero_title": 240,
    "hero_subtitle": 1200,
    "board": 80,
    "admission_session": 40,
    "admission_notice": 1200,
    "classes_offered": 200,
    "admission_fee_note": 240,
    "about_title": 200,
    "about_description": 4000,
    "principal_message": 2000,
    "years_excellence": 80,
    "affiliation_no": 80,
    "school_code": 60,
    "phone": 40,
    "whatsapp": 40,
    "email": 160,
    "address": 300,
    "city": 100,
    "school_hours": 140,
    "transport_note": 240,
    "google_maps_url": 400,
}


def _apply_site_content(site: SchoolWebsite, body: "AdminSiteContentIn") -> None:
    """Shared writer for every editable page field (Super Admin + client self-service)."""
    for field, max_len in _SITE_TEXT_FIELDS.items():
        val = getattr(body, field, None)
        if val is not None:
            setattr(site, field, str(val).strip()[:max_len])

    if body.admissions_open is not None:
        site.admissions_open = bool(body.admissions_open)
    if body.transport_available is not None:
        site.transport_available = bool(body.transport_available)

    if body.social is not None:
        cleaned_social = {
            k: str(body.social.get(k, "") or "").strip()[:300]
            for k in ("facebook", "instagram", "youtube", "twitter", "linkedin", "whatsapp")
            if str(body.social.get(k, "") or "").strip()
        }
        site.social_json = json.dumps(cleaned_social, ensure_ascii=False)

    if body.programs is not None:
        site.programs_json = json.dumps(
            [
                {"title": (p.title or "").strip()[:140], "description": (p.description or "").strip()[:400]}
                for p in body.programs
                if (p.title or "").strip()
            ],
            ensure_ascii=False,
        )

    if body.gallery is not None:
        site.gallery_json = json.dumps(
            [
                {
                    "student_name": (g.student_name or "").strip()[:120],
                    "class_or_batch": (g.class_or_batch or "").strip()[:120],
                    "achievement": (g.achievement or "").strip()[:180],
                    "category": (g.category or "").strip()[:60],
                    "quote": (g.quote or "").strip()[:500],
                    "photo_url": (g.photo_url or "").strip()[:300],
                }
                for g in body.gallery
                if (g.student_name or "").strip()
            ],
            ensure_ascii=False,
        )

    photo_limit, video_limit = _gallery_limits(site)

    if body.photos is not None:
        photos_clean: list[dict] = []
        for row in body.photos:
            if not isinstance(row, dict):
                continue
            url = str(row.get("url", "") or "").strip()[:300]
            if not url:
                continue
            photos_clean.append({"url": url, "caption": str(row.get("caption", "") or "").strip()[:120]})
            if len(photos_clean) >= photo_limit:
                break
        site.photos_json = json.dumps(photos_clean, ensure_ascii=False)

    if body.videos is not None:
        site.videos_json = json.dumps(_clean_videos(body.videos, video_limit), ensure_ascii=False)

    if body.faqs is not None:
        faqs_clean: list[dict] = []
        for row in body.faqs:
            if not isinstance(row, dict):
                continue
            q = str(row.get("question", "") or "").strip()[:240]
            a = str(row.get("answer", "") or "").strip()[:1200]
            if q:
                faqs_clean.append({"question": q, "answer": a})
            if len(faqs_clean) >= 30:
                break
        site.faqs_json = json.dumps(faqs_clean, ensure_ascii=False)

    if body.theme_images is not None:
        site.theme_images_json = json.dumps(_clean_theme_images(body.theme_images), ensure_ascii=False)
    if body.theme_controls is not None:
        site.theme_controls_json = json.dumps(_clean_theme_controls(body.theme_controls), ensure_ascii=False)


@router.get("/website/admin/clients/{school_id}/site-content")
def admin_get_client_site_content(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Every editable page field for one client (used by the Super Admin page editor)."""
    school = _lock_target_school(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = _admin_ensure_site(db, school)
        db.commit()
        db.refresh(site)
    return {"website": _site_out(site, school, db), "theme_controls": _clean_theme_controls(_json_safe(site.theme_controls_json))}


@router.put("/website/admin/clients/{school_id}/site-content")
def admin_save_client_site_content(
    school_id: int,
    body: AdminSiteContentIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Full content control: home, about, academics, admissions, gallery, contact & footer."""
    school = _lock_target_school(db, school_id)
    site = _admin_ensure_site(db, school)
    _apply_site_content(site, body)

    db.commit()
    db.refresh(site)
    return {
        "message": "Website content saved.",
        "website": _site_out(site, school, db),
    }


@router.get("/website/admin/clients/{school_id}/theme-controls")
def admin_get_client_theme_controls(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    school = _lock_target_school(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    controls = _clean_theme_controls(_json_safe(site.theme_controls_json)) if site else _clean_theme_controls({})
    return {
        "school_id": school.id,
        "theme": (site.theme_color if site else "") or "",
        "theme_controls": controls,
        "available": {
            "sections": THEME_CONTROL_SECTIONS,
            "labels": THEME_CONTROL_LABELS,
            "nav": THEME_CONTROL_NAV_IDS,
        },
    }


@router.put("/website/admin/clients/{school_id}/theme-controls")
def admin_save_client_theme_controls(
    school_id: int,
    body: ThemeControlsIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Super Admin controls any theme's nav labels, hidden sections and gallery style."""
    school = _lock_target_school(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = _admin_ensure_site(db, school)
    site.theme_controls_json = json.dumps(_clean_theme_controls(body.theme_controls), ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {
        "message": "Theme content controls saved.",
        "theme_controls": _clean_theme_controls(_json_safe(site.theme_controls_json)),
        "website": _site_out(site, school, db),
    }


# ---------------------------------------------------------------------------
# Client self-service (tenant scoped): same full-control studio as Super Admin,
# but every read/write is locked to the caller's own school from the token.
# ---------------------------------------------------------------------------
def _my_site(db: Session, current: School, create: bool = False) -> Optional[SchoolWebsite]:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if site or not create:
        return site
    site = _admin_ensure_site(db, current)
    db.commit()
    db.refresh(site)
    return site


@router.get("/website/me/site-content", dependencies=[Depends(require_feature("website"))])
def get_my_site_content(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Client's own full website payload (used by My Website → full editor)."""
    site = _my_site(db, current, create=True)
    return {
        "website": _site_out(site, current, db),
        "theme_controls": _clean_theme_controls(_json_safe(site.theme_controls_json)),
    }


@router.put("/website/me/site-content", dependencies=[Depends(require_feature("website"))])
def save_my_site_content(
    body: AdminSiteContentIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Client edits every page field of their own website — no school_id in the body."""
    site = _my_site(db, current, create=True)
    _apply_site_content(site, body)
    if not site.is_published:
        site.request_status = "requested"
    db.commit()
    db.refresh(site)
    return {"message": "Website content saved.", "website": _site_out(site, current, db)}


@router.get("/website/me/theme-controls", dependencies=[Depends(require_feature("website"))])
def get_my_theme_controls(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    site = _my_site(db, current)
    return {
        "school_id": current.id,
        "theme": (site.theme_color if site else "") or "",
        "theme_controls": _clean_theme_controls(_json_safe(site.theme_controls_json)) if site else _clean_theme_controls({}),
        "available": {
            "sections": THEME_CONTROL_SECTIONS,
            "labels": THEME_CONTROL_LABELS,
            "nav": THEME_CONTROL_NAV_IDS,
        },
    }


@router.put("/website/me/theme-controls", dependencies=[Depends(require_feature("website"))])
def save_my_theme_controls(
    body: ThemeControlsIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    site = _my_site(db, current, create=True)
    site.theme_controls_json = json.dumps(_clean_theme_controls(body.theme_controls), ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {
        "message": "Theme content controls saved.",
        "theme_controls": _clean_theme_controls(_json_safe(site.theme_controls_json)),
        "website": _site_out(site, current, db),
    }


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

    raw_domain = body.custom_domain if body.custom_domain is not None else site.custom_domain
    domain = _normalize_client_domain(raw_domain)
    if domain:
        owner = _domain_in_use(db, domain, school.id)
        if owner:
            raise HTTPException(status_code=409, detail=f"{domain} is already mapped to {owner}.")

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
        "dns": _dns_instructions(site, school),
        "message": "DNS configuration saved." if domain else "Custom domain removed.",
    }


@router.get("/website/admin/clients/{school_id}/dns")
def admin_get_client_dns(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Read the current domain mapping plus the exact DNS records to share with the client."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=404, detail="This client has no website yet.")

    return {
        "school_id": school.id,
        "school_name": school.school_name,
        "subdomain": site.slug,
        "subdomain_url": _subdomain_url(site.slug),
        "is_published": bool(site.is_published),
        "custom_domain": site.custom_domain or "",
        "domain_status": site.domain_status or "none",
        "dns": _dns_instructions(site, school),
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
            "DNS is correctly mapped and pointing to SmartWeb."
            if ok
            else "DNS not mapped yet — records are missing or still propagating."
        ),
    }
    site.dns_last_check_json = json.dumps(result, ensure_ascii=False)
    site.domain_status = "verified_ssl" if ok else "pending_dns"
    site.dns_verified_at = now if ok else None
    if ok and not site.is_published:
        site.is_published = True
        site.request_status = "published"
    db.commit()

    return {
        **result,
        "domain_status": site.domain_status,
        "is_published": bool(site.is_published),
        "live_url": f"https://{site.custom_domain}" if site.domain_status == "verified_ssl" else "",
        "dns": _dns_instructions(site, school),
    }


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
        site_data = _site_out(s, sch, db) if s else _default_payload(sch)
        items.append({
            "school": {
                "id": sch.id,
                "school_name": sch.school_name,
                "principal_name": sch.principal_name,
                "email": sch.email,
                "phone": sch.phone or "",
                "city": sch.city or "",
                "board": sch.board or "CBSE",
                "category": (getattr(sch, "business_category", "") or "school"),
                "student_count": int(student_counts.get(sch.id, 0)),
                "admission_count": int(adm_counts.get(sch.id, 0)),
                "status": tenant_status(sch),
                "review_note": sch.review_note or "",
                "created_at": sch.created_at.isoformat() if sch.created_at else None,
                "is_active": bool(sch.is_active),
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
    site.admission_session = (body.admission_session or current_session()).strip()
    site.admission_notice = (body.admission_notice or "").strip()
    site.classes_offered = (body.classes_offered or "").strip()
    site.admission_fee_note = (body.admission_fee_note or "").strip()
    site.programs_json = json.dumps(programs_clean, ensure_ascii=False)
    site.gallery_json = json.dumps(gallery_clean, ensure_ascii=False)
    if body.theme_images is not None:
        site.theme_images_json = json.dumps(_clean_theme_images(body.theme_images), ensure_ascii=False)
    if body.theme_controls is not None:
        site.theme_controls_json = json.dumps(_clean_theme_controls(body.theme_controls), ensure_ascii=False)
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
    return _site_out(site, school, db)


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
    extra_note = f"\n\nNote from SmartWeb Team:\n{body.custom_message.strip()}" if (body.custom_message or "").strip() else ""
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
        f"Warm regards,\nSmartWeb AI Team"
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

@router.get("/public/hosting-settings")
def public_hosting_settings():
    """Root domain + list of live subdomains (used by the SPA host router)."""
    return {
        "root_domain": _root_domain(),
        "scheme": _public_scheme(),
        "base_url": _hosting_base_url(),
    }


@router.get("/public/resolve-host")
def public_resolve_host(request: Request, host: Optional[str] = Query(None), db: Session = Depends(get_db)):
    """Map a request host (subdomain or custom domain) to a published school slug."""
    raw_host = (host or request.headers.get("host") or "").strip().lower()
    if not raw_host:
        raise HTTPException(status_code=400, detail="Host is required.")

    bare = _clean_domain(raw_host)

    # 1) Subdomain of the SaaS root domain  →  <slug>.<root>
    label = _subdomain_from_host(bare)
    if label:
        site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == label).first()
        if site and site.is_published:
            return {"matched": True, "slug": site.slug, "kind": "subdomain", "root_domain": _root_domain()}
        return {"matched": False, "slug": "", "kind": "subdomain", "root_domain": _root_domain()}

    # 2) Verified custom domain (with or without www)
    bare = _clean_domain(raw_host)
    candidates = {bare}
    if bare.startswith("www."):
        candidates.add(bare[4:])
    else:
        candidates.add(f"www.{bare}")
    site = (
        db.query(SchoolWebsite)
        .filter(func.lower(SchoolWebsite.custom_domain).in_(list(candidates)), SchoolWebsite.is_published.is_(True))
        .first()
    )
    if site:
        return {"matched": True, "slug": site.slug, "kind": "custom_domain", "root_domain": _root_domain()}

    return {"matched": False, "slug": "", "kind": "none", "root_domain": _root_domain()}


@router.get("/public/school-by-host")
def get_public_school_by_host(
    request: Request,
    host: Optional[str] = Query(None),
    preview_theme: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Serve the full public payload straight from the Host header (wildcard subdomains)."""
    raw_host = (host or request.headers.get("host") or "").strip().lower()
    label = _subdomain_from_host(raw_host)
    site = None
    if label:
        site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == label).first()
    if not site:
        bare = _clean_domain(raw_host)
        candidates = {bare, bare[4:] if bare.startswith("www.") else f"www.{bare}"}
        site = (
            db.query(SchoolWebsite)
            .filter(func.lower(SchoolWebsite.custom_domain).in_(list(candidates)))
            .first()
        )
    if not site or not site.is_published:
        raise HTTPException(status_code=404, detail="No website is hosted on this domain.")

    school = db.query(School).filter(School.id == site.school_id).first()
    notices = (
        db.query(SchoolNotice)
        .filter(SchoolNotice.school_id == site.school_id, SchoolNotice.is_public.is_(True))
        .order_by(SchoolNotice.is_pinned.desc(), SchoolNotice.created_at.desc())
        .limit(40)
        .all()
    )
    site_payload = _site_out(site, school, db)
    if preview_theme:
        preview_key = _normalize_theme(preview_theme, db)
        preview_row = _theme_by_key(db, preview_key)
        site_payload["theme_color"] = preview_key
        site_payload["theme_layout"] = (preview_row.layout if preview_row else preview_key) or "emerald"
        site_payload["theme_swatch"] = (preview_row.swatch if preview_row else "") or ""
        site_payload["theme_accent"] = (preview_row.accent if preview_row else "") or ""
        site_payload["theme_label"] = (preview_row.label if preview_row else "") or ""
        site_payload["theme_design"] = _localize_stock_media(_safe_json_obj(preview_row.layout_spec_json)) if preview_row else {}
        site_payload["theme_content"] = _safe_json_obj(preview_row.content_json) if preview_row else {}

    return {
        "website": site_payload,
        "notices": [
            {
                "id": n.id,
                "title": n.title,
                "category": n.category or "General",
                "body": n.body or "",
                "is_pinned": bool(n.is_pinned),
                "event_date": n.event_date or "",
                "image_url": n.image_url or "",
                "attachment_url": n.attachment_url or "",
                "attachment_name": n.attachment_name or "",
                "created_at": n.created_at.isoformat() if n.created_at else None,
                "updated_at": n.updated_at.isoformat() if getattr(n, "updated_at", None) else None,
                "is_default": bool(getattr(n, "is_default", False)),
            }
            for n in notices
        ],
        "stats": {"students": db.query(Student).filter(Student.school_id == site.school_id).count()},
    }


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
        .order_by(SchoolNotice.is_pinned.desc(), SchoolNotice.created_at.desc())
        .limit(40)
        .all()
    )
    student_count = db.query(Student).filter(Student.school_id == site.school_id).count()

    site_payload = _site_out(site, school, db)
    if preview_theme:
        preview_key = _normalize_theme(preview_theme, db)
        preview_row = _theme_by_key(db, preview_key)
        site_payload["theme_color"] = preview_key
        site_payload["theme_layout"] = (preview_row.layout if preview_row else preview_key) or "emerald"
        site_payload["theme_swatch"] = (preview_row.swatch if preview_row else "") or ""
        site_payload["theme_accent"] = (preview_row.accent if preview_row else "") or ""
        site_payload["theme_label"] = (preview_row.label if preview_row else "") or ""
        site_payload["theme_category"] = (preview_row.category if preview_row else "") or ""
        site_payload["theme_design"] = _localize_stock_media(_safe_json_obj(preview_row.layout_spec_json)) if preview_row else {}
        site_payload["theme_content"] = _safe_json_obj(preview_row.content_json) if preview_row else {}
    if preview_school_id:
        build = db.query(AiWebsiteBuild).filter(AiWebsiteBuild.school_id == preview_school_id).first()
        if build and (build.status or "") == "draft":
            site_payload = _overlay_preview(site_payload, _builder_preview(build, site, school, db))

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
                "is_pinned": bool(n.is_pinned),
                "event_date": n.event_date or "",
                "image_url": n.image_url or "",
                "attachment_url": n.attachment_url or "",
                "attachment_name": n.attachment_name or "",
                "created_at": n.created_at.isoformat() if n.created_at else None,
                "updated_at": n.updated_at.isoformat() if getattr(n, "updated_at", None) else None,
                "is_default": bool(getattr(n, "is_default", False)),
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
        academic_session=site.admission_session or current_session(),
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

    # Persist every enquiry so the school sees it in its dashboard inbox.
    row = WebsiteInquiry(
        school_id=site.school_id,
        website_id=site.id,
        theme_key=(site.theme_color or "")[:60],
        name=body.name.strip()[:140],
        phone=body.phone.strip()[:40],
        email=(body.email or "").strip()[:160],
        message=(body.message or "").strip(),
        source_page=(body.source_page or "school_website").strip()[:60] or "school_website",
        status="new",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "status": "received",
        "inquiry_id": row.id,
        "message": f"Thank you {body.name.strip()}! {site.brand_name} will call you on {body.phone.strip()} shortly.",
    }


# ================= CLIENT INQUIRY INBOX =================

class InquiryUpdateIn(BaseModel):
    status: Optional[str] = None
    follow_up_notes: Optional[str] = None
    name: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    message: Optional[str] = None


class InquiryConvertIn(BaseModel):
    student_name: Optional[str] = None
    applying_class: Optional[str] = None
    parent_name: Optional[str] = None
    phone: Optional[str] = None


INQUIRY_STATUSES = {"new", "contacted", "admitted", "closed"}


def _inquiry_out(r: WebsiteInquiry, site: Optional[SchoolWebsite] = None) -> dict:
    return {
        "id": r.id,
        "name": r.name or "",
        "phone": r.phone or "",
        "email": r.email or "",
        "message": r.message or "",
        "status": r.status or "new",
        "source_page": r.source_page or "school_website",
        "theme_key": r.theme_key or (site.theme_color if site else "") or "",
        "follow_up_notes": r.follow_up_notes or "",
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


@router.get("/website/inquiries", dependencies=[Depends(require_feature("inquiries"))])
def list_my_website_inquiries(
    q: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=5, le=100),
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Website enquiry inbox — every lead captured from any theme's enquiry form."""
    rows = (
        db.query(WebsiteInquiry)
        .filter(WebsiteInquiry.school_id == current.id)
        .order_by(WebsiteInquiry.created_at.desc())
        .all()
    )
    out = [_inquiry_out(r) for r in rows]
    summary = {
        "total": len(out),
        "new": sum(1 for x in out if x["status"] == "new"),
        "contacted": sum(1 for x in out if x["status"] == "contacted"),
        "admitted": sum(1 for x in out if x["status"] == "admitted"),
        "closed": sum(1 for x in out if x["status"] == "closed"),
        "today": sum(1 for x in out if (x["created_at"] or "")[:10] == datetime.now(timezone.utc).date().isoformat()),
    }

    filtered = out
    if status and status != "all":
        filtered = [x for x in filtered if x["status"] == status]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = [
            x
            for x in filtered
            if needle in x["name"].lower()
            or needle in x["phone"].lower()
            or needle in x["email"].lower()
            or needle in x["message"].lower()
        ]

    total = len(filtered)
    total_pages = max(1, -(-total // page_size))
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size
    return {
        "summary": summary,
        "items": filtered[start:start + page_size],
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.put("/website/inquiries/{inquiry_id}", dependencies=[Depends(require_feature("inquiries"))])
def update_my_website_inquiry(
    inquiry_id: int,
    body: InquiryUpdateIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    row = (
        db.query(WebsiteInquiry)
        .filter(WebsiteInquiry.id == inquiry_id, WebsiteInquiry.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Enquiry not found.")
    if body.status is not None and body.status.strip():
        if body.status.strip() not in INQUIRY_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid enquiry status.")
        row.status = body.status.strip()
    if body.follow_up_notes is not None:
        row.follow_up_notes = body.follow_up_notes.strip()
    if body.name is not None and body.name.strip():
        row.name = body.name.strip()[:140]
    if body.phone is not None and body.phone.strip():
        row.phone = body.phone.strip()[:40]
    if body.email is not None:
        row.email = body.email.strip()[:160]
    if body.message is not None:
        row.message = body.message.strip()
    db.commit()
    db.refresh(row)
    return {"message": "Enquiry updated.", "inquiry": _inquiry_out(row)}


@router.delete("/website/inquiries/{inquiry_id}", dependencies=[Depends(require_feature("inquiries"))])
def delete_my_website_inquiry(
    inquiry_id: int,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    row = (
        db.query(WebsiteInquiry)
        .filter(WebsiteInquiry.id == inquiry_id, WebsiteInquiry.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Enquiry not found.")
    db.delete(row)
    db.commit()
    return {"message": "Enquiry removed."}


@router.post("/website/inquiries/{inquiry_id}/convert", dependencies=[Depends(require_feature("inquiries"))])
def convert_my_website_inquiry(
    inquiry_id: int,
    body: Optional[InquiryConvertIn] = None,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """One-click: turn a website enquiry into an admission application."""
    row = (
        db.query(WebsiteInquiry)
        .filter(WebsiteInquiry.id == inquiry_id, WebsiteInquiry.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Enquiry not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    student_name = ((body.student_name if body else "") or row.name).strip()[:140]
    applying_class = ((body.applying_class if body else "") or "Not specified").strip()[:50]
    parent_name = ((body.parent_name if body else "") or row.name).strip()[:140]
    phone = ((body.phone if body else "") or row.phone).strip()[:40]
    app_no = f"ADM-2026-{uuid.uuid4().hex[:5].upper()}"
    adm = AdmissionApplication(
        school_id=current.id,
        application_no=app_no,
        student_name=student_name,
        applying_class=applying_class,
        academic_session=(site.admission_session if site else "") or current_session(),
        parent_name=parent_name,
        phone=phone,
        email=row.email or "",
        source="school_website",
        status="new",
        notes=(row.message or "")[:2000],
    )
    db.add(adm)
    row.status = "admitted"
    db.commit()
    return {
        "message": f"Enquiry converted to admission application {app_no}.",
        "application_no": app_no,
        "inquiry": _inquiry_out(row),
    }
