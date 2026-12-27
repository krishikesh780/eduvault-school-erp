from __future__ import annotations

import base64
import copy
import hashlib
import hmac
import json
import logging
import os
import random
import re
import time
import uuid
from datetime import datetime, timezone
from html import escape as html_escape
from html.parser import HTMLParser
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple
from urllib.parse import quote

from app.api.v1.features import require_feature
from app.core import plans as _P
from app.core import platform_theme, site_categories
from app.core.ai_site import (
    PRESETS,
    PROVIDER_DEFAULTS,
    PROVIDER_LABELS,
    build_quick_prompt,
    compose_field_copy,
    default_endpoint,
    generate_site_content,
    generate_theme_design,
    normalize_site_content,
    rewrite_section,
    stream_site_content,
)
from app.core.audit import write_audit
from app.core.auth import (
    ALL_ADMIN_PERMS,
    ROLE_PERM_PRESETS,
    get_current_school,
    hash_password,
    parse_permissions,
    require_admin_any,
    require_admin_perm,
    require_school_perm,
    require_school_perm_school,
    require_website_reviews,
    school_staff_access,
    tenant_status,
)
from app.core.brand_color import brand_from_image
from app.core.config import get_settings
from app.core.mailer import current_settings, is_configured
from app.core.mailer import send_email as send_mail
from app.core.perm_codes import tenant_designations, tenant_role_presets
from app.core.storage import read_bytes, repair_media_list, repair_media_url
from app.core.theme_looks import PREVIOUS_SHIPPED
from app.db.database import DEFAULT_GALLERY, DEFAULT_PROGRAMS, engine, get_db
from app.models.auth_models import AuthUser, Role, RolePermission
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
    SchoolNotice,
    SchoolStaffMember,
    SchoolWebsite,
    Student,
    WebsiteDesignRequest,
    WebsiteInquiry,
    WebsiteReview,
    WebsiteTheme,
    current_session,
)
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

router = APIRouter(tags=["School Website Builder"])

logger = logging.getLogger("eduvault.website")


def _client_ip(request: Optional[Request]) -> str:
    """Caller IP for the audit trail (proxy-aware, never trusted for auth)."""
    if request is None:
        return ""
    ip = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if not ip and getattr(request, "client", None):
        ip = request.client.host or ""
    return ip[:60]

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
# Client-uploaded logos / icons / extra photos on top of the stock slots.
THEME_IMAGE_EXTRA_RE = re.compile(r"^(icon|logo|photo|image|banner)_[a-z0-9_]{1,32}$")
# Theme-specific slots (leader_photo, footer_card, gallery_3, sip_1, AI-theme
# slots…). Without this every click-to-replace upload outside the six school
# slots was dropped on save and the page never changed.
THEME_IMAGE_SLOT_RE = re.compile(r"^[a-z0-9_]{1,40}$")


def _is_theme_image_key(raw: Any) -> bool:
    key = str(raw or "").strip().lower()
    if not key:
        return False
    return key in THEME_IMAGE_KEYS or bool(THEME_IMAGE_EXTRA_RE.match(key)) or bool(THEME_IMAGE_SLOT_RE.match(key))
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

# ---------------------------------------------------------------------------
# Custom-theme starter kit
# ---------------------------------------------------------------------------
# Every theme renders through `GenericThemeView`, driven purely by a `design`
# spec. These templates are the "pre-built layouts" a designer picks when adding
# a theme: each one is already 100% schema-compliant (all copy goes through
# `ed` / `et`, every image through `edImg`), so a brand-new theme is editable in
# the visual editor from the first save — no React changes required.
#
# Keep DESIGN_SECTIONS in sync with SECTION_SCHEMA (frontend themeSchema.js).
DESIGN_SECTIONS: List[Dict[str, str]] = [
    {"id": "hero", "label": "Hero", "kind": "text", "note": "Headline, subtitle + 2 CTAs, hero image"},
    {"id": "trust-stats", "label": "Stats", "kind": "text", "note": "3–4 proof numbers"},
    {"id": "about", "label": "About & Leadership", "kind": "text", "note": "About copy + leader name/message/photo"},
    {"id": "programmes", "label": "Programmes / Services", "kind": "list", "note": "Repeatable cards (title, description, meta)"},
    {"id": "gallery", "label": "Gallery", "kind": "image", "note": "Photo grid — every tile uploadable"},
    {"id": "testimonials", "label": "Reviews", "kind": "list", "note": "Customer quotes with name + rating"},
    {"id": "faq", "label": "FAQs", "kind": "list", "note": "Question / answer rows"},
    {"id": "admissions", "label": "Admissions / Enquiry", "kind": "form", "note": "Lead form + intro copy"},
    {"id": "contact", "label": "Contact", "kind": "form", "note": "Address, phone, email, map"},
]
DESIGN_SECTION_IDS = [s["id"] for s in DESIGN_SECTIONS]

DESIGN_TOKENS = {
    "hero_style": ["split", "full-image", "gradient", "minimal"],
    "font_pair": ["modern", "classic", "editorial", "geometric"],
    "density": ["airy", "balanced", "compact"],
    "card_style": ["soft", "sharp", "glass"],
    "nav_style": ["topbar", "centered", "minimal"],
}

THEME_LAYOUT_TEMPLATES: List[Dict[str, Any]] = [
    {
        "id": "classic-split",
        "label": "Classic Split",
        "hint": "Photo beside the headline. The safest all-round layout.",
        "design": {
            "hero_style": "split",
            "font_pair": "modern",
            "density": "balanced",
            "card_style": "soft",
            "nav_style": "topbar",
            "sections": ["hero", "trust-stats", "about", "programmes", "gallery", "testimonials", "faq", "contact"],
        },
    },
    {
        "id": "hero-led",
        "label": "Hero Led",
        "hint": "Full-bleed image hero, then proof, then programmes.",
        "design": {
            "hero_style": "full-image",
            "font_pair": "editorial",
            "density": "airy",
            "card_style": "soft",
            "nav_style": "centered",
            "sections": ["hero", "about", "programmes", "trust-stats", "gallery", "testimonials", "faq", "contact"],
        },
    },
    {
        "id": "conversion",
        "label": "Conversion First",
        "hint": "Enquiry form high on the page — best for lead-gen sites.",
        "design": {
            "hero_style": "gradient",
            "font_pair": "geometric",
            "density": "compact",
            "card_style": "sharp",
            "nav_style": "topbar",
            "sections": ["hero", "admissions", "trust-stats", "programmes", "about", "testimonials", "faq", "contact"],
        },
    },
    {
        "id": "catalogue",
        "label": "Catalogue / Portfolio",
        "hint": "Services and photos lead; copy follows.",
        "design": {
            "hero_style": "minimal",
            "font_pair": "modern",
            "density": "balanced",
            "card_style": "glass",
            "nav_style": "minimal",
            "sections": ["hero", "programmes", "gallery", "about", "trust-stats", "testimonials", "faq", "contact"],
        },
    },
    {
        "id": "trust-first",
        "label": "Trust First",
        "hint": "Reviews and FAQs right after the hero — services and clinics.",
        "design": {
            "hero_style": "split",
            "font_pair": "classic",
            "density": "balanced",
            "card_style": "soft",
            "nav_style": "topbar",
            "sections": ["hero", "testimonials", "trust-stats", "about", "programmes", "faq", "gallery", "contact"],
        },
    },
    {
        "id": "long-story",
        "label": "Long Story",
        "hint": "Full narrative page — every schema section, in order.",
        "design": {
            "hero_style": "full-image",
            "font_pair": "editorial",
            "density": "airy",
            "card_style": "soft",
            "nav_style": "centered",
            "sections": ["hero", "trust-stats", "about", "programmes", "gallery", "testimonials", "admissions", "faq", "contact"],
        },
    },
]


# Why each vertical starts from a given blueprint. Kept server-side so the
# console, the AI studio and any future client share one recommendation source.
THEME_BLUEPRINT_RECOMMENDATIONS: Dict[str, Dict[str, str]] = {
    "school": {"template": "classic-split", "reason": "Parents scan results -> facilities -> admission route. Split hero + stats + programmes follows that order."},
    "coaching": {"template": "conversion", "reason": "Lead-gen vertical: the enquiry form must be reachable within the first scroll."},
    "university": {"template": "hero-led", "reason": "Campus imagery and editorial type sell prestige before anyone reads copy."},
    "digital_marketing": {"template": "catalogue", "reason": "Agencies win on case studies and service grids, not long intros."},
    "real_estate": {"template": "catalogue", "reason": "Listings and property photos lead; brochures and forms follow."},
    "pharmacy": {"template": "trust-first", "reason": "Genuineness doubts dominate - licence and review proof must come first."},
    "pathology": {"template": "trust-first", "reason": "The real question is 'can I trust this report?' - reviews + FAQs answer it."},
    "tax": {"template": "trust-first", "reason": "Credentials and client quotes outperform decorative hero art."},
    "gym": {"template": "hero-led", "reason": "Bold transformation imagery plus programme cards drive trial sign-ups."},
    "hospital": {"template": "trust-first", "reason": "Specialities and doctor credibility come before appointment forms."},
    "factory": {"template": "catalogue", "reason": "Buyers scan the catalogue, certifications and a bulk-quote form before a long intro."},
    "local_service": {"template": "conversion", "reason": "Rates, a gallery and a booking slot matter more than a long introduction."},
    "pg": {"template": "conversion", "reason": "Rooms, rent and a visit form matter more than a long introduction."},
    "food": {"template": "conversion", "reason": "The weekly menu, meal plans and a delivery form matter more than a long introduction."},
    "professional": {"template": "catalogue", "reason": "Packages and project photos lead; the consultation form follows."},
    "local": {"template": "trust-first", "reason": "For a local business, proof and a way to call or book within one scroll matter more than a long intro."},
}
DEFAULT_BLUEPRINT_RECOMMENDATION = {
    "template": "classic-split",
    "reason": "Complete, safe page: hero, proof, services, reviews, contact - works for any vertical.",
}

# Deterministic palette per vertical, used when AI is unavailable so a generated
# draft is still on-brand instead of falling back to a random colour.
CATEGORY_PALETTES: Dict[str, Dict[str, str]] = {
    "school": {"primary": "#00703c", "accent": "#facc15"},
    "coaching": {"primary": "#7c2d12", "accent": "#f59e0b"},
    "university": {"primary": "#1e3a8a", "accent": "#fbbf24"},
    "digital_marketing": {"primary": "#312e81", "accent": "#22d3ee"},
    "real_estate": {"primary": "#0f172a", "accent": "#d4af37"},
    "pharmacy": {"primary": "#065f46", "accent": "#34d399"},
    "pathology": {"primary": "#0e7490", "accent": "#fbbf24"},
    "tax": {"primary": "#1f2937", "accent": "#38bdf8"},
    "gym": {"primary": "#111827", "accent": "#f97316"},
    "hospital": {"primary": "#0f766e", "accent": "#fb7185"},
    "factory": {"primary": "#1f2933", "accent": "#f59e0b"},
    "local_service": {"primary": "#6b2148", "accent": "#f0b429"},
    "pg": {"primary": "#1e3a5f", "accent": "#c2410c"},
    "food": {"primary": "#14532d", "accent": "#ea580c"},
    "professional": {"primary": "#1e293b", "accent": "#38bdf8"},
    "local": {"primary": "#1f2937", "accent": "#f59e0b"},
}


def _fallback_theme_result(category: str, brand: str = "", notes: str = "") -> Dict[str, Any]:
    """Compose a complete, schema-compliant theme without calling a model.

    AI is an accelerator, never a single point of failure: if the provider is
    down, rate-limited or returns unparseable JSON, the wizard still gets a
    publishable draft built from the industry blueprint + demo copy.
    """
    cat = (category or "school").strip().lower()
    reco = recommend_blueprint(cat)
    tpl = next(
        (t for t in THEME_LAYOUT_TEMPLATES if t["id"] == reco["template"]),
        THEME_LAYOUT_TEMPLATES[0],
    )
    demo = site_categories.CATEGORY_COPY.get(cat) or site_categories.CATEGORY_COPY.get("school") or {}
    palette = CATEGORY_PALETTES.get(cat) or CATEGORY_PALETTES["school"]
    brand_name = (brand or "").strip() or str(demo.get("brand") or "Your Brand")
    notes_clean = re.sub(r"\s+", " ", (notes or "").strip())[:240]
    about = str(demo.get("about") or "")
    if notes_clean:
        about = f"{notes_clean}. {about}".strip()[:600]
    noun = THEME_NAME_NOUNS.get(cat) or cat.replace("_", " ").title()
    design = dict(tpl.get("design") or {})
    design["sections"] = [s for s in design.get("sections") or [] if s in DESIGN_SECTION_IDS]
    return {
        "label": f"{brand_name.split()[0] if brand_name else ''} {noun}".strip() or f"{noun} Theme",
        "tag": f"{noun} · Blueprint",
        "design": design,
        "colors": {**palette, "surface": "#ffffff", "ink": "#0f172a"},
        "content": {
            "brand_name": brand_name,
            "tagline": demo.get("tagline") or "",
            "hero_title": demo.get("hero_title") or "",
            "hero_subtitle": demo.get("hero_subtitle") or "",
            "about_title": demo.get("about_title") or "",
            "about": about,
            "stats": demo.get("stats") or [],
            "programmes": demo.get("programmes") or [],
            "faqs": demo.get("faqs") or [],
            "contact": demo.get("contact") or {},
        },
    }


def recommend_blueprint(category: Optional[str]) -> Dict[str, Any]:
    key = str(category or "").strip().lower()
    hit = THEME_BLUEPRINT_RECOMMENDATIONS.get(key)
    if hit:
        return {**hit, "known": True}
    return {**DEFAULT_BLUEPRINT_RECOMMENDATION, "known": False}


def schema_contract() -> Dict[str, Any]:
    """What a designer must follow to add a custom theme."""
    return {
        "sections": DESIGN_SECTIONS,
        "section_ids": DESIGN_SECTION_IDS,
        "tokens": DESIGN_TOKENS,
        "recommendations": THEME_BLUEPRINT_RECOMMENDATIONS,
        "recommendation_default": DEFAULT_BLUEPRINT_RECOMMENDATION,
        "rules": [
            "design.sections may only use section_ids, in any order (duplicates ignored).",
            "Every visible string must be wrapped in ed() / et() / t() — never hardcoded.",
            "Every <img> must spread edImg('theme_images.<slot>') and read the slot back into src.",
            "Derived values (initials, counters) must be wrapped in data-schema-skip.",
            "A theme can only go Live once the runtime scan reports 100% editable.",
        ],
        "templates": THEME_LAYOUT_TEMPLATES,
    }

# Seeded demo tenants all live on this domain. Only these accounts may ever be
# advertised with the shared demo password by the public samples endpoint.
DEMO_ACCOUNT_DOMAIN = "@eduvault.in"

# Seeded once, then fully managed from Super Admin → Website Themes.
SEED_WEBSITE_THEMES: List[Dict[str, Any]] = [
    {
        "theme_key": "emerald",
        "label": "Emerald Classic",
        "tag": "CBSE · heritage green",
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
        "label": "Crimson Classic",
        "tag": "ICSE · bold crimson",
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
        "label": "Royal Classic",
        "tag": "CBSE · institutional navy",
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
        "label": "Indigo Classic",
        "tag": "IB · campus portal",
        "layout": "indigo",
        "swatch": "#0b3c63",
        "accent": "#b91c1c",
        "image": "/samples/school-indigo.png",
        "description": "Prussian navy & crimson campus portal with enquiry form, vision grid, circulars and achievers.",
        "is_system": True,
        "sort_order": 40,
    },
]


# Theme-content keys owned by the visual editor, not the landing-page form.
PLATFORM_THEME_OVERLAY_KEYS = (
    "texts",
    "labels",
    "lists",
    "icons",
    "images",
    "section_style",
    "field_styles",
    "custom_nav",
    "pages",
    "blocks",
    "hidden_tiles",
    "hidden_gallery",
    "font",
    "brand_color",
)


def _ensure_platform_theme(db: Session) -> Optional[WebsiteTheme]:
    """Register the SaaS landing page as a theme once; never overwrite edits."""
    row = (
        db.query(WebsiteTheme)
        .filter(WebsiteTheme.theme_key == platform_theme.PLATFORM_THEME_KEY)
        .first()
    )
    if row:
        # Additive upgrade: rows created before the platform theme shipped its
        # explicit copy overrides get refreshed once (never overwrites edits
        # made after that).
        try:
            existing = _safe_json_obj(row.content_json)
            if existing and (not existing.get("headline_parts") or not existing.get("texts")):
                _, saas = _load_saas_site_row(db)
                _sync_platform_theme_from_saas(db, saas)
                db.commit()
                db.refresh(row)
        except Exception:  # noqa: BLE001
            db.rollback()
        return row
    try:
        _, saas = _load_saas_site_row(db)
        payload = platform_theme.platform_theme_row(saas)
    except Exception:  # noqa: BLE001 — registry must never break a page load
        return None
    design = payload.pop("layout_spec_json", {})
    content = payload.pop("content_json", {})
    row = WebsiteTheme(
        **payload,
        layout_spec_json=json.dumps(design, ensure_ascii=False),
        content_json=json.dumps(content, ensure_ascii=False),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _sync_platform_theme_from_saas(db: Session, saas: Dict[str, Any]) -> Optional[WebsiteTheme]:
    """My Website -> theme: mirror the landing-page copy into the theme record.

    Visual-editor overlays (per-field text overrides, uploaded images, custom
    nav/pages/blocks, section skins) are preserved, so a marketing save never
    wipes a designer's inline edits.
    """
    row = (
        db.query(WebsiteTheme)
        .filter(WebsiteTheme.theme_key == platform_theme.PLATFORM_THEME_KEY)
        .first()
    )
    if not row:
        return None
    fresh = platform_theme.saas_to_theme_content(saas)
    try:
        existing = json.loads(row.content_json or "{}")
    except Exception:
        existing = {}
    if isinstance(existing, dict):
        # Editor-owned overlays survive a marketing save…
        for key in PLATFORM_THEME_OVERLAY_KEYS:
            if key == "texts":
                continue
            if key in existing:
                fresh[key] = existing[key]
        # …but the copy that My Website actually edits is authoritative.
        existing_texts = existing.get("texts") if isinstance(existing.get("texts"), dict) else {}
        fresh_texts = fresh.get("texts") if isinstance(fresh.get("texts"), dict) else {}
        if existing_texts or fresh_texts:
            fresh["texts"] = {**existing_texts, **fresh_texts}
    row.content_json = json.dumps(fresh, ensure_ascii=False)
    return row


def _apply_platform_theme_to_saas(
    db: Session, theme_content: Dict[str, Any], commit: bool = True
) -> None:
    """Theme -> My Website: a theme edit immediately drives the live landing page."""
    patch = platform_theme.theme_to_saas_patch(theme_content)
    if not patch:
        return
    row, current = _load_saas_site_row(db)
    for section_key, section in patch.items():
        target = current.get(section_key)
        if isinstance(target, dict):
            target.update(section)
        else:
            current[section_key] = section
    serialized = json.dumps(current, ensure_ascii=False)
    if not row:
        row = SaasSiteContent(site_key="main", content_json=serialized)
        db.add(row)
    else:
        row.content_json = serialized
    if commit:
        db.commit()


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
        # Reassign the three specialised local themes only while the row is still
        # the shipped local seed. Super Admin category edits stay untouched.
        recategorize = {
            "local-factory": "factory",
            "local-salon": "local_service",
            "local-practice": "professional",
        }
        stale_brands = {
            "local-factory": "Shakti Precision Works",
            "local-salon": "Nira Salon & Boutique",
            "local-practice": "Aarav Consult & Projects",
        }
        demos = site_categories.theme_demo_payloads()
        for key, new_cat in recategorize.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual" or row.category != "local":
                continue
            row.category = new_cat
            demo = demos.get(key) or {}
            if row.tag in ("", "Local Business", "Local & Professional"):
                row.tag = str(demo.get("tag") or row.tag or "")
            changed = True
        # Refresh moved demo copy only while the brand is still the previous seed.
        for key, old_brand in stale_brands.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual":
                continue
            try:
                saved = json.loads(row.content_json or "{}")
            except Exception:
                saved = {}
            if not isinstance(saved, dict) or str(saved.get("brand_name") or "") != old_brand:
                continue
            demo = demos.get(key) or {}
            demo_content = demo.get("content") or {}
            if demo_content:
                row.content_json = json.dumps(demo_content, ensure_ascii=False)
                if demo.get("design"):
                    row.layout_spec_json = json.dumps(demo.get("design") or {}, ensure_ascii=False)
                changed = True
        # Refresh the five factory demos only while the brand is still the
        # previously shipped seed name. Super Admin edits stay untouched.
        factory_shipped = {
            "local-factory": "Shree Balaji Transformers & Industrial Works",
            "factory-industrial": "Surat Switchgear Works",
            "factory-mill": "Kanpur Ply & Boards",
            "factory-precision": "Nashik Precision Auto Components",
            "factory-works": "Ludhiana Steel Fabricators",
        }
        for key, shipped_brand in factory_shipped.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual":
                continue
            try:
                saved = json.loads(row.content_json or "{}")
            except Exception:
                saved = {}
            if not isinstance(saved, dict) or str(saved.get("brand_name") or "") != shipped_brand:
                continue
            demo = demos.get(key) or {}
            demo_content = demo.get("content") or {}
            if not demo_content:
                continue
            row.label = str(demo.get("label") or row.label or key)
            row.layout = str(demo.get("layout") or row.layout or "")
            row.swatch = str(demo.get("swatch") or row.swatch or "")
            row.accent = str(demo.get("accent") or row.accent or "")
            images = demo_content.get("images") if isinstance(demo_content.get("images"), dict) else {}
            row.image = str(images.get("hero_campus") or "")
            row.content_json = json.dumps(demo_content, ensure_ascii=False)
            if demo.get("design"):
                row.layout_spec_json = json.dumps(demo.get("design") or {}, ensure_ascii=False)
            changed = True
        # Refresh the first PG demo only while it still carries the Gorakhpur seed brand.
        pg_row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == "pg-rooms").first()
        if pg_row and pg_row.source == "manual":
            try:
                saved_pg = json.loads(pg_row.content_json or "{}")
            except Exception:
                saved_pg = {}
            if isinstance(saved_pg, dict) and str(saved_pg.get("brand_name") or "") == "Ganga Kanya PG, Gorakhpur":
                demo = demos.get("pg-rooms") or {}
                demo_content = demo.get("content") or {}
                if demo_content:
                    pg_row.label = str(demo.get("label") or pg_row.label or "pg-rooms")
                    pg_row.description = str(demo.get("description") or pg_row.description or "")
                    pg_row.layout = str(demo.get("layout") or pg_row.layout or "")
                    pg_row.swatch = str(demo.get("swatch") or pg_row.swatch or "")
                    pg_row.accent = str(demo.get("accent") or pg_row.accent or "")
                    images = demo_content.get("images") if isinstance(demo_content.get("images"), dict) else {}
                    pg_row.image = str(images.get("hero_campus") or "")
                    pg_row.content_json = json.dumps(demo_content, ensure_ascii=False)
                    if demo.get("design"):
                        pg_row.layout_spec_json = json.dumps(demo.get("design") or {}, ensure_ascii=False)
                    changed = True
        # Replace the first shipped food-gallery photos on the new NCR demos.
        food_image_refresh = {
            "food-gurgaon": "/stock/pexels-1640772.webp",
            "food-delhi": "/stock/pexels-1279330.webp",
        }
        for key, old_image in food_image_refresh.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual" or str(row.image or "") != old_image:
                continue
            demo = demos.get(key) or {}
            demo_content = demo.get("content") or {}
            if not demo_content:
                continue
            images = demo_content.get("images") if isinstance(demo_content.get("images"), dict) else {}
            row.image = str(images.get("hero_campus") or "")
            row.content_json = json.dumps(demo_content, ensure_ascii=False)
            if demo.get("design"):
                row.layout_spec_json = json.dumps(demo.get("design") or {}, ensure_ascii=False)
            changed = True
        # Uniqueness pass: rewrite a catalog theme only while its saved headline
        # still matches the previous shipped seed. Super Admin copy stays put.
        demos = site_categories.theme_demo_payloads()
        for key, previous in PREVIOUS_SHIPPED.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual":
                continue
            try:
                saved = json.loads(row.content_json or "{}")
            except Exception:
                saved = {}
            if not isinstance(saved, dict):
                continue
            if str(saved.get("hero_title") or "") != str(previous.get("title") or ""):
                continue
            try:
                saved_design = json.loads(row.layout_spec_json or "{}")
            except Exception:
                saved_design = {}
            if isinstance(saved_design, dict) and saved_design.get("programme_layout"):
                continue
            demo = demos.get(key) or {}
            demo_content = demo.get("content") or {}
            if not demo_content or not demo.get("design"):
                continue
            row.label = str(demo.get("label") or row.label or key)
            row.description = str(demo.get("description") or row.description or "")
            row.layout = str(demo.get("layout") or row.layout or "")
            row.swatch = str(demo.get("swatch") or row.swatch or "")
            row.accent = str(demo.get("accent") or row.accent or "")
            images = demo_content.get("images") if isinstance(demo_content.get("images"), dict) else {}
            row.image = str(images.get("hero_campus") or row.image or "")
            row.content_json = json.dumps(demo_content, ensure_ascii=False)
            row.layout_spec_json = json.dumps(demo.get("design") or {}, ensure_ascii=False)
            changed = True
        # Local catalog photos were briefly taken from the tax stock set.
        # Replace them only while the uniqueness headline is still the live copy.
        local_old_images = {
            "/stock/pexels-8068654.webp",
            "/stock/pexels-7821551.webp",
            "/stock/pexels-210990.webp",
            "/stock/pexels-6963053.webp",
        }
        for key in ("local-highstreet", "local-warmth", "local-craft", "local-fresh"):
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual" or str(row.image or "") not in local_old_images:
                continue
            demo = demos.get(key) or {}
            demo_content = demo.get("content") or {}
            try:
                saved = json.loads(row.content_json or "{}")
            except Exception:
                saved = {}
            if not isinstance(saved, dict) or str(saved.get("hero_title") or "") != str(demo_content.get("hero_title") or ""):
                continue
            images = demo_content.get("images") if isinstance(demo_content.get("images"), dict) else {}
            if not images:
                continue
            saved["images"] = images
            row.image = str(images.get("hero_campus") or "")
            row.content_json = json.dumps(saved, ensure_ascii=False)
            changed = True
        if changed:
            db.commit()
        # Additive refresh: earlier seeded rows get the newer category headings,
        # leader message and reviews without overwriting any Super Admin edits.
        demos = site_categories.theme_demo_payloads()
        for key, demo in demos.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row or row.source != "manual":
                continue
            try:
                saved = json.loads(row.content_json or "{}")
            except Exception:
                saved = {}
            if not isinstance(saved, dict):
                saved = {}
            demo_content = demo.get("content") or {}
            titles = saved.get("section_titles")
            needs_leader = not isinstance(saved.get("leader"), dict) or not saved.get("leader")
            needs_reviews = not saved.get("reviews")
            needs_label = not saved.get("review_label")
            needs_titles = not (isinstance(titles, dict) and titles.get("contact"))
            if needs_titles:
                saved["section_titles"] = dict(demo_content.get("section_titles") or {})
            if needs_leader:
                saved["leader"] = dict(demo_content.get("leader") or {})
            if needs_reviews:
                saved["reviews"] = list(demo_content.get("reviews") or [])
            if needs_label:
                saved["review_label"] = demo_content.get("review_label") or ""
            if needs_titles or needs_leader or needs_reviews or needs_label:
                row.content_json = json.dumps(saved, ensure_ascii=False)
                changed = True
            # Guarantee every shipped theme renders About (leader) + Reviews.
            try:
                spec = json.loads(row.layout_spec_json or "{}")
            except Exception:
                spec = {}
            sections = spec.get("sections") if isinstance(spec, dict) else None
            if isinstance(sections, list) and sections:
                updated = site_categories._ordered_sections(sections)
                if updated != sections:
                    spec["sections"] = updated
                    row.layout_spec_json = json.dumps(spec, ensure_ascii=False)
                    changed = True
        # Rename the old placeholder rows in place. Only labels that are still the
        # seeded `Theme N` are touched, so a Super Admin's own name always wins.
        legacy_names = {
            "emerald": ("Emerald Classic", "CBSE · heritage green"),
            "crimson": ("Crimson Classic", "ICSE · bold crimson"),
            "royal": ("Royal Classic", "CBSE · institutional navy"),
            "indigo": ("Indigo Classic", "IB · campus portal"),
        }
        for key, (label, tag) in legacy_names.items():
            row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == key).first()
            if not row:
                continue
            row_tag = str(row.tag or "")
            if _LEGACY_THEME_LABEL.match(str(row.label or "")):
                row.label = label
                changed = True
            # The old tag was "Theme 1 · CBSE", so match the prefix, not the whole
            # string — otherwise the chip keeps advertising a placeholder.
            if not row_tag.strip() or re.match(r"^Theme\s*\d+", row_tag, re.IGNORECASE):
                row.tag = tag
                changed = True
        if changed:
            db.commit()
        # School (system) themes ship 100%-editable and pre-verified. The checker
        # gate only allows `verified` themes to go Live, so the built-in school
        # set must never start as 0% Draft after the schema columns are added.
        try:
            sys_rows = db.query(WebsiteTheme).filter(WebsiteTheme.is_system.is_(True)).all()
            for r in sys_rows:
                if int(r.schema_score or 0) == 0:
                    r.schema_score = 100
                    r.schema_status = "verified"
                    changed = True
            if changed:
                db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
        # The public SaaS landing page is itself a registered theme, so one
        # record drives both Super Admin -> My Website and Website Themes.
        _ensure_platform_theme(db)
        # Stable public numbers ("theme #37") for every design, once.
        _assign_missing_theme_numbers(db)
        _THEMES_SEEDED = True
    except Exception:  # noqa: BLE001 — registry must never break a page load
        db.rollback()


def _theme_rows(db: Session, active_only: bool = False) -> List[WebsiteTheme]:
    seed_website_themes(db)
    q = db.query(WebsiteTheme)
    if active_only:
        q = q.filter(WebsiteTheme.is_active.is_(True))
    return q.order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc()).all()


def _assign_missing_theme_numbers(db: Session) -> int:
    """Give every design a stable human-facing number ("theme #37").

    Numbers are assigned once, in catalogue order, and never renumbered: a
    client's request and the printed number in a brochure must keep pointing at
    the same design even after the team re-orders the gallery. Additive and safe
    to run on every boot.
    """
    try:
        rows = (
            db.query(WebsiteTheme)
            .order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc())
            .all()
        )
        if not rows:
            return 0
        highest = max([int(r.theme_no or 0) for r in rows] or [0])
        changed = 0
        for row in rows:
            if row.theme_no:
                continue
            highest += 1
            row.theme_no = highest
            changed += 1
        if changed:
            db.commit()
        return changed
    except Exception as exc:  # noqa: BLE001 - numbering must never break a page
        db.rollback()
        logger.warning("could not assign theme numbers: %s", exc)
        return 0


def _theme_no_map(db: Session) -> Dict[str, int]:
    """theme_key -> theme_no, for payloads built outside the registry helper."""
    try:
        return {
            str(t.theme_key): int(t.theme_no or 0)
            for t in db.query(WebsiteTheme).filter(WebsiteTheme.theme_no.isnot(None)).all()
        }
    except Exception:  # noqa: BLE001
        return {}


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
        "theme_no": int(t.theme_no or 0),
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
        "created_at": t.created_at.isoformat() if getattr(t, "created_at", None) else None,
        "sort_order": int(t.sort_order or 100),
        "schema_score": int(t.schema_score or 0),
        "schema_status": t.schema_status or "draft",
        "schema_checked_at": t.schema_checked_at.isoformat() if t.schema_checked_at else None,
    }


def _sample_payload(t: WebsiteTheme) -> Dict[str, Any]:
    """Shape consumed by /public/website-samples + the client theme step."""
    design = _safe_json_obj(t.layout_spec_json)
    content = _safe_json_obj(t.content_json)
    return {
        "id": t.theme_key,
        "theme_no": int(t.theme_no or 0),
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


MAX_REQUESTED_DESIGNS = 3


def _resolve_theme_refs(db: Session, refs) -> List[WebsiteTheme]:
    """Turn client-friendly design references into catalogue rows, in order.

    A client says "theme #37, #3, #10" — so a reference may be `#37`, `37` or a
    raw `theme_key` (older clients / API callers). Order is preserved because
    rank matters: index 0 is the first choice. Unknown numbers and duplicates are
    rejected with a message a non-technical user can act on.
    """
    if not isinstance(refs, (list, tuple)):
        raise HTTPException(status_code=400, detail="Pick at least one design for your website.")
    cleaned: List[str] = []
    for raw in refs:
        token = str(raw or "").strip().lower().lstrip("#").strip()
        if token and token not in cleaned:
            cleaned.append(token)
    if not cleaned:
        raise HTTPException(status_code=400, detail="Pick at least one design for your website.")
    if len(cleaned) > MAX_REQUESTED_DESIGNS:
        raise HTTPException(
            status_code=400,
            detail=f"Choose up to {MAX_REQUESTED_DESIGNS} designs, in order of preference.",
        )

    seed_website_themes(db)
    rows = db.query(WebsiteTheme).filter(WebsiteTheme.is_active.is_(True)).all()
    by_key = {str(t.theme_key).lower(): t for t in rows}
    by_no = {int(t.theme_no): t for t in rows if t.theme_no}
    picked: List[WebsiteTheme] = []
    for token in cleaned:
        row = by_key.get(token)
        if row is None and token.isdigit():
            row = by_no.get(int(token))
        if row is None:
            raise HTTPException(
                status_code=404,
                detail=f"Design #{token} was not found. Check the design number and try again.",
            )
        if row not in picked:
            picked.append(row)
    return picked


def _theme_refs_payload(db: Session, keys: List[str]) -> List[Dict[str, Any]]:
    """Resolved design cards for a stored request (labels, numbers, swatch)."""
    if not keys:
        return []
    rows = {
        str(t.theme_key).lower(): t
        for t in db.query(WebsiteTheme).all()
    }
    out: List[Dict[str, Any]] = []
    for idx, key in enumerate(keys):
        row = rows.get(str(key or "").strip().lower())
        out.append(
            {
                "rank": idx + 1,
                "key": str(key or ""),
                "theme_no": int(row.theme_no or 0) if row else 0,
                "label": (row.label if row else str(key or "")) or str(key or ""),
                "swatch": (row.swatch if row else "") or "",
                "accent": (row.accent if row else "") or "",
                "image": (row.image if row else "") or "",
                "category": (row.category if row else "") or "",
                "is_active": bool(row.is_active) if row else False,
            }
        )
    return out


def _default_theme_for_category(db: Optional[Session], category: str) -> str:
    """First active theme shipped for a business category (never a school theme)."""
    if db is None:
        return ""
    key = (category or "school").strip().lower()
    for row in _theme_rows(db, active_only=True):
        if (row.category or "school") == key:
            return row.theme_key
    return ""


def _parse_theme_images(raw: Optional[str]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not raw:
        return out
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            for k, v in data.items():
                key = str(k or "").strip().lower()
                if not _is_theme_image_key(key):
                    continue
                val = _localize_stock_url(str(v or "").strip()[:400])
                if val:
                    out[key] = val
    except Exception:
        pass
    return out


def _clean_theme_images(incoming: Optional[Dict[str, str]]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not isinstance(incoming, dict):
        return out
    for k, val in list(incoming.items())[:120]:
        clean_key = str(k or "").strip().lower()
        if not _is_theme_image_key(clean_key):
            continue
        url = str(val or "").strip()[:400]
        if url:
            out[clean_key] = url
    return out


THEME_CONTROL_SECTIONS = [
    "header_bar",
    "notice_bar",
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
THEME_CONTROL_NAV_IDS = [
    "home", "about", "academics", "gallery", "admissions", "contact", "notices",
    # category sites map their theme menu onto rendered section ids
    "programmes", "faq", "reviews", "testimonials", "services", "pricing",
]
# Elementor-style custom menu rows the client adds themselves (footer / navbar).
THEME_CUSTOM_NAV_RE = re.compile(r"^nav_custom_[0-9]{1,3}$")
# Any rendered section id a theme may put in its own menu (`process`, `team`,
# `cat-tax`, `courses`…). Slug-shaped only: no spaces, no HTML, no URLs.
THEME_NAV_ID_RE = re.compile(r"^[a-z][a-z0-9_-]{1,39}$")
# Repeatable bullet / link lists stored under `theme_controls.lists`.
THEME_LIST_KEY_RE = re.compile(r"^[a-z0-9_]{2,40}$")
# Repeatable groups (cards, FAQs, stats, highlights, reviews) stored under
# `theme_controls.collections.<group>` and mirrored in theme content. The value
# is the row's field whitelist, or "strings" for plain-string groups.
THEME_COLLECTION_GROUPS: Dict[str, Any] = {
    "programmes": ("title", "description", "category", "meta", "image_url"),
    "faqs": ("question", "answer"),
    "stats": ("value", "label"),
    "reviews": ("name", "role", "rating", "message", "photo_url"),
    "team": ("name", "role", "photo_url"),
    "features": "strings",
    "highlights": "strings",
}
# Custom sections the client adds from the visual editor (`theme_controls.blocks`).
# Grouped like an Elementor widget library: basic blocks, content blocks,
# marketing blocks and a utility map. Adding a kind here is all the backend needs
# — every block stores the same flat JSON, so new widgets need no new column.
THEME_BLOCK_KINDS = {
    # basic
    "text", "heading", "split", "button", "image", "divider", "spacer",
    # content
    "list", "cards", "carousel", "icons", "slider", "gallery", "video",
    "table", "quote", "accordion", "tabs", "steps", "pricing", "stats",
    "testimonials", "team", "logos", "progress", "links",
    # marketing
    "cta", "banner", "form", "newsletter", "social", "download", "countdown",
    # utility
    "map",
}
# One optional photo per row (testimonials, team, gallery rows): kept aligned
# with `items` so a deleted card never shifts another card's picture.
THEME_BLOCK_ROW_IMAGES = {"testimonials", "team", "pricing", "logos"}
# Widgets whose rows can carry a chosen icon name (no upload, catalogue only).
THEME_BLOCK_ICON_KINDS = {"cards", "carousel", "icons", "social", "team"}
# Widgets whose rows are paired arrays (title + text + value + photo). Blank
# entries are preserved so clearing one row never misaligns the others.
THEME_BLOCK_PAIRED_KINDS = {
    "accordion", "tabs", "steps", "pricing", "testimonials", "team",
    "progress", "social", "logos", "links",
}
# Link lists can render as a table, a plain list or buttons; `auto` lets the
# theme pick. Stored on the block so a client's choice survives a save.
THEME_LINK_LAYOUTS = {"auto", "table", "list", "buttons"}
# Kinds that put a human sentence (not a number) in the row-aligned
# `item_values` array, so their copy keeps its full length.
THEME_BLOCK_DESCRIPTIVE_VALUE_KINDS = {"links"}
# Icons are stored as NAMES from a curated catalogue (`megaphone`, `bar-chart`…),
# never as SVG/HTML, so the client can change them without any upload.
THEME_ICON_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,29}$")
THEME_BLOCK_ALIGNS = {"left", "center"}
# Per-section styling is deliberately token-based (never free hex) so a
# non-technical client cannot break the theme's contrast or hierarchy.
THEME_BLOCK_FONTS = {"inherit", "theme", "heading", "body", "serif", "mono"}
THEME_BLOCK_COLORS = {"inherit", "accent", "dark", "muted", "light"}
# Per-section look: a curated background tone + a font token (never free hex).
THEME_SECTION_TONES = {"inherit", "tint", "dark", "bold"}
# Free-form text overrides for hardcoded theme labels (headings, CTAs, card titles...).
# Any `snake.case` key the theme looks up may be overridden from Super Admin.
THEME_TEXT_KEY_RE = re.compile(r"^[a-z0-9_]{2,48}$")
# Rich-text field overrides keyed by inline edit key (`about_title`, `hero_sub`…).
THEME_FIELD_KEY_RE = re.compile(r"^[a-zA-Z0-9_.\-]{2,120}$")
THEME_FIELD_SIZES = {11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48}
THEME_FIELD_ALIGNS = {"left", "center", "right"}
# Client-selectable typography (all themes / all categories).
THEME_FONT_IDS = {
    "default", "inter", "arial", "helvetica", "poppins", "roboto", "lato",
    "montserrat", "source-sans", "verdana", "georgia", "playfair",
    "merriweather", "times", "courier",
}
THEME_FONT_SCOPES = {"all", "heading", "body"}
THEME_FONT_WEIGHTS = {"regular", "medium", "semibold", "bold"}


def _clean_font(raw: Any) -> Dict[str, Any]:
    """Normalise the typography override; empty family = theme default."""
    out: Dict[str, Any] = {"family": "", "scope": "all", "weight": "regular"}
    if not isinstance(raw, dict):
        return out
    family = str(raw.get("family", "") or "").strip().lower()[:32]
    if family in THEME_FONT_IDS and family != "default":
        out["family"] = family
    scope = str(raw.get("scope", "") or "").strip().lower()
    if scope in THEME_FONT_SCOPES:
        out["scope"] = scope
    weight = str(raw.get("weight", "") or "").strip().lower()
    if weight in THEME_FONT_WEIGHTS:
        out["weight"] = weight
    return out



def _clean_blocks(raw: Any) -> List[Dict[str, Any]]:
    """Sanitise Elementor-style custom sections (shared by the site and by pages)."""
    out: List[Dict[str, Any]] = []
    if not isinstance(raw, list):
        return out
    for idx, row in enumerate(raw[:24]):
        if not isinstance(row, dict):
            continue
        kind = str(row.get("kind", "") or "").strip().lower()
        if kind not in THEME_BLOCK_KINDS:
            continue

        def _txt(key: str, limit: int = 600) -> str:
            return str(row.get(key, "") or "").strip()[:limit]

        items = []
        # Paired widgets (FAQ, tabs, steps, pricing, reviews, team, progress,
        # social, logos) keep a blank row in place — otherwise clearing one
        # question would slide the next answer onto it.
        pad_rows = kind in THEME_BLOCK_PAIRED_KINDS
        for item in (row.get("items") or [])[:16]:
            text = str(item or "").strip()[:300]
            if text or pad_rows:
                items.append(text)
        # Secondary, row-aligned copy: the FAQ answer, the tab panel, the step
        # description, the testimonial quote, the team member's role. Kept as a
        # parallel array so adding a row never needs a second nested object.
        item_texts = []
        for text in (row.get("item_texts") or [])[:16]:
            item_texts.append(str(text or "").strip()[:600])
        # Row-aligned numbers as text: price, progress percent, star rating.
        # A link list also uses this array for its one-line description, so the
        # cap follows the kind — a sentence must not be cut at 24 characters.
        value_limit = 200 if kind in THEME_BLOCK_DESCRIPTIVE_VALUE_KINDS else 24
        item_values = []
        for value in (row.get("item_values") or [])[:16]:
            item_values.append(str(value or "").strip()[:value_limit])
        # One optional icon per row (cards/carousel/icons): kept index-aligned.
        item_icons = []
        for icon in (row.get("item_icons") or [])[:16]:
            name = str(icon or "").strip().lower()
            item_icons.append(name if THEME_ICON_NAME_RE.match(name) else "")
        # Photos for sliders / photo grids — site-relative or https URLs only.
        images = []
        for photo in (row.get("images") or [])[:20]:
            url = str(photo or "").strip()[:400]
            images.append(url if url and re.match(r"^(/(?!/)|https?://)", url) else "")
        # Video blocks store one embeddable link (YouTube / Vimeo / direct file).
        video_url = _txt("video_url", 400)
        if video_url and not re.match(r"^https?://", video_url):
            video_url = ""
        # Which theme section this block sits above (`""` = end of page).
        before = str(row.get("before", "") or "").strip().lower()
        if before and not THEME_NAV_ID_RE.match(before):
            before = ""
        image = _txt("image", 400)
        if image and not re.match(r"^(/(?!/)|https?://)", image):
            image = ""
        align = _txt("align", 12).lower()
        font = _txt("font", 16).lower()
        color = _txt("color", 16).lower()
        out.append(
            {
                "id": str(row.get("id", "") or f"block_{idx + 1}")[:40],
                "kind": kind,
                "kicker": _txt("kicker", 120),
                "title": _txt("title", 200),
                "body": _txt("body", 2000),
                "image": image,
                "items": items,
                "item_texts": item_texts,
                "item_values": item_values,
                "item_icons": item_icons,
                "images": images,
                "video_url": video_url,
                # Countdown target / map address / download label, per widget.
                "date": _txt("date", 40),
                "before": before,
                "cta_label": _txt("cta_label", 60),
                "cta_href": _txt("cta_href", 200),
                "align": align if align in THEME_BLOCK_ALIGNS else "left",
                "tone": _txt("tone", 20).lower(),
                # Per-section style tokens: "inherit" keeps the theme look.
                "font": font if font in THEME_BLOCK_FONTS else "inherit",
                "color": color if color in THEME_BLOCK_COLORS else "inherit",
                **(
                    {
                        # Table blocks: one header row + a list of body rows of cells.
                        "headers": [
                            str(cell or "").strip()[:120]
                            for cell in (row.get("headers") or [])[:8]
                        ],
                        "rows": [
                            [
                                str(cell or "").strip()[:300]
                                for cell in (line or [])[:8]
                            ]
                            for line in (row.get("rows") or [])[:20]
                            if isinstance(line, list)
                        ],
                    }
                    if kind == "table"
                    else {}
                ),
                **(
                    {
                        # Link list: `auto` (theme decides) / table / list / buttons.
                        "layout": (
                            _txt("layout", 12).lower()
                            if _txt("layout", 12).lower() in THEME_LINK_LAYOUTS
                            else "auto"
                        ),
                    }
                    if kind == "links"
                    else {}
                ),
            }
        )
    return out


REMOVAL_KINDS = {
    "element",
    "image",
    "icon",
    "row",
    "section",
    "photo",
    "tile",
    "list_item",
    "block",
    "page",
    "nav",
}
# Cap on the recovery ledger: the last 30 removals are restorable. A ledger is a
# convenience, not an audit trail, and it lives in the same JSON the editor PUTs
# on every save — so it has to stay small.
REMOVAL_CAP = 30
# Kinds that need the removed value to come back at all (a deleted photo or
# section has no other copy). Element kinds only need their path.
REMOVAL_VALUE_KINDS = {"photo", "tile", "list_item", "block", "page", "nav"}
REMOVAL_ID_RE = re.compile(r"^rm_[0-9]{6,20}_[a-z0-9]{1,12}$")


def _clean_removed(raw: Any) -> List[Dict[str, Any]]:
    """Sanitise the removal ledger (newest first, capped).

    One row per element the client removed, carrying just enough to put it back:
    the logical path, where it sat in an array, and the removed value itself.
    Without the payload a deleted photo or section could never come back — the
    renderer only knows what is still in the site JSON.
    """
    out: List[Dict[str, Any]] = []
    if not isinstance(raw, list):
        return out
    seen: set = set()
    for row in raw:
        if not isinstance(row, dict) or len(out) >= REMOVAL_CAP:
            continue
        kind = str(row.get("kind", "") or "").strip().lower()
        if kind not in REMOVAL_KINDS:
            continue
        path = str(row.get("path", "") or "").strip()[:120]
        if path and (".." in path or not re.match(r"^[a-zA-Z0-9_.\-]{1,120}$", path)):
            path = ""
        # A row with neither a path nor a value cannot be restored — skip it
        # instead of showing a dead "Restore" button in the panel.
        payload = row.get("payload")
        if not path and payload in (None, "", [], {}):
            continue
        try:
            if len(json.dumps(payload, ensure_ascii=False)) > 4000:
                payload = None
        except (TypeError, ValueError):
            payload = None
        # A row that lost its value cannot be restored — listing it would only
        # offer a Restore button that does nothing.
        if kind in REMOVAL_VALUE_KINDS and payload in (None, "", [], {}):
            continue
        try:
            index = max(0, int(row.get("index", 0) or 0))
        except (TypeError, ValueError):
            index = 0
        entry_id = str(row.get("id", "") or "").strip()[:40]
        if not REMOVAL_ID_RE.match(entry_id):
            entry_id = ""
        dedupe = f"{kind}|{path}|{index}"
        if dedupe in seen:
            continue
        seen.add(dedupe)
        out.append(
            {
                "id": entry_id,
                "kind": kind,
                "label": str(row.get("label", "") or "").strip()[:80],
                "section": str(row.get("section", "") or "").strip()[:40],
                "page": str(row.get("page", "") or "").strip().lower()[:40],
                "path": path,
                "index": index if index <= 400 else 0,
                "payload": payload,
                "at": str(row.get("at", "") or "").strip()[:40],
            }
        )
    return out


RICH_TAGS_OPEN = {"b": "b", "strong": "b", "i": "i", "em": "i", "u": "u", "br": "br", "span": "span"}
RICH_STYLE_RE = {
    "color": re.compile(r"^#[0-9a-f]{6}$"),
    "font-size": re.compile(r"^\d{1,2}(\.\d+)?px$"),
    "font-weight": re.compile(r"^(400|700)$"),
    "font-style": re.compile(r"^(normal|italic)$"),
    "text-decoration": re.compile(r"^(none|underline)$"),
}


class _RichFilter(HTMLParser):
    """Keep only the inline tags/attrs the WYSIWYG toolbar can produce."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: List[str] = []
        self.stack: List[str] = []
        self.skip = 0

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in ("script", "style"):
            self.skip += 1
            return
        name = RICH_TAGS_OPEN.get(tag)
        if not name:
            return
        if tag == "br":
            self.parts.append("<br>")
            return
        style = ""
        for key, val in attrs:
            if key == "style" and val:
                kept = []
                for chunk in str(val).split(";"):
                    prop, _, raw_value = chunk.partition(":")
                    prop = prop.strip().lower()
                    raw_value = raw_value.strip()
                    pattern = RICH_STYLE_RE.get(prop)
                    if pattern and pattern.match(raw_value.lower() if prop == "color" else raw_value):
                        kept.append(f"{prop}:{raw_value.lower() if prop == 'color' else raw_value}")
                style = ";".join(kept)
        self.stack.append(name)
        self.parts.append(f'<span style="{style}">' if style else f"<{name}>")

    def handle_startendtag(self, tag: str, attrs) -> None:
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
            return
        name = RICH_TAGS_OPEN.get(tag)
        if not name or tag == "br" or not self.stack:
            return
        if name not in self.stack:
            return
        while self.stack:
            open_name = self.stack.pop()
            self.parts.append(f"</{open_name}>")
            if open_name == name:
                break

    def handle_data(self, data: str) -> None:
        if self.skip:
            return
        self.parts.append(html_escape(str(data), quote=False))

    def result(self) -> str:
        while self.stack:
            self.parts.append(f"</{self.stack.pop()}>")
        return "".join(self.parts)


def _clean_rich_html(value: Any) -> str:
    """Selection-level formatting (Word style) → a small, safe HTML subset."""
    raw = str(value or "").strip()
    if not raw:
        return ""
    if "<" not in raw:
        return ""
    if len(raw) > 4000:
        raw = raw[:4000]
    parser = _RichFilter()
    try:
        parser.feed(raw)
        parser.close()
        cleaned = parser.result()
    except Exception:  # noqa: BLE001 - malformed markup must never break a save
        return ""
    text = re.sub(r"<[^>]*>", "", cleaned).replace("&nbsp;", " ").strip()
    if not text:
        return ""
    # Plain text needs no markup stored at all.
    plain = html_escape(text, quote=False)
    stripped = cleaned.replace("<br>", "").replace("<br/>", "").strip()
    return "" if stripped == plain else cleaned


def _clean_collection_row(fields: tuple, row: Any) -> Optional[Dict[str, Any]]:
    """One card / FAQ / stat / review row, field-whitelisted and length-capped."""
    if not isinstance(row, dict):
        return None
    clean: Dict[str, Any] = {}
    for field in fields:
        val = row.get(field)
        if field == "rating":
            try:
                rating = int(val)
            except (TypeError, ValueError):
                rating = 5
            clean["rating"] = min(5, max(1, rating))
            continue
        if val is None:
            continue
        # A blank string is kept on purpose: a card the client just added must
        # survive a reload so they can type into it.
        cap = 1500 if field == "answer" else 300
        clean[field] = str(val).strip()[:cap]
    return clean


def _clean_collections(incoming: Any) -> Dict[str, Any]:
    """Repeatable groups owned by the site (stats, highlights, reviews).

    The tenant columns (`programs`, `faqs`, `photos`) already have their own
    routes; this is the escape hatch for groups with no column, and it uses the
    exact same array shape the theme content uses so one editor handles both.
    """
    out: Dict[str, Any] = {}
    if not isinstance(incoming, dict):
        return out
    for raw_group, rows in list(incoming.items())[:24]:
        group = str(raw_group or "").strip().lower()
        fields = THEME_COLLECTION_GROUPS.get(group)
        if fields is None or not isinstance(rows, list):
            continue
        # An empty array is meaningful — the client removed every row — so it is
        # stored rather than dropped (the renderer then shows the defaults-free
        # group plus its Add tile).
        if not rows:
            out[group] = []
            continue
        if fields == "strings":
            out[group] = [str(row or "").strip()[:300] for row in rows[:16] if str(row or "").strip()]
            continue
        cleaned: List[Dict[str, Any]] = []
        for row in rows[:16]:
            value = _clean_collection_row(fields, row)
            if value is not None:
                cleaned.append(value)
        out[group] = cleaned
    return out


def _clean_collections_removed(incoming: Any) -> Dict[str, Any]:
    """Rows the client deleted from a group (`collections_removed.<group>`)."""
    out: Dict[str, Any] = {}
    if not isinstance(incoming, dict):
        return out
    for raw_group, ids in list(incoming.items())[:24]:
        group = str(raw_group or "").strip().lower()
        if group not in THEME_COLLECTION_GROUPS or not isinstance(ids, list):
            continue
        values = []
        for raw_id in ids[:60]:
            text = str(raw_id or "").strip()[:60]
            if text:
                values.append(text)
        if values:
            out[group] = values
    return out


def _clean_theme_controls(incoming: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Normalise per-theme content controls (nav labels, section toggles, gallery mode)."""
    out: Dict[str, Any] = {"sections": {}, "labels": {}, "texts": {}, "nav": [], "gallery_mode": "grid", "hidden_gallery": [], "hidden_tiles": [], "hidden_items": [], "removed_items": [], "lists": {}, "icons": {}, "section_style": {}, "field_styles": {}, "blocks": [], "page_blocks": {}, "pages": [], "collections": {}, "collections_removed": {}, "brand_color": "", "font": {"family": "", "scope": "all", "weight": "regular"}}
    if not isinstance(incoming, dict):
        return out

    sections = incoming.get("sections")
    if isinstance(sections, dict):
        for key in THEME_CONTROL_SECTIONS:
            if key in sections:
                out["sections"][key] = bool(sections.get(key))

    labels = incoming.get("labels")
    if isinstance(labels, dict):
        for key, val in list(labels.items()):
            clean_key = str(key or "").strip().lower()
            if not THEME_TEXT_KEY_RE.match(clean_key):
                continue
            clean_val = str(val or "").strip()[:300]
            if clean_val:
                out["labels"][clean_key] = clean_val

    texts = incoming.get("texts")
    if isinstance(texts, dict):
        for key, val in list(texts.items())[:600]:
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
            custom = bool(THEME_CUSTOM_NAV_RE.match(nav_id))
            # A theme menu row may be any rendered section id (`process`, `team`,
            # `cat-tax`…). Unknown ids are simply ignored by the renderer, so a
            # slug-shaped id is safe to keep — that is what makes drag-reorder
            # work for every industry theme, not just the school six.
            if not custom and nav_id not in THEME_CONTROL_NAV_IDS and not THEME_NAV_ID_RE.match(nav_id):
                continue
            if nav_id in seen:
                continue
            seen.add(nav_id)
            href = str(row.get("href", "") or "").strip()[:120]
            if href and not re.match(r"^(/(?!/)|https?://|mailto:|tel:|#)", href):
                href = ""
            out["nav"].append(
                {
                    "id": nav_id,
                    "label": str(row.get("label", "") or "").strip()[:30],
                    "visible": bool(row.get("visible", True)),
                    "order": int(row.get("order", len(out["nav"]))) if str(row.get("order", "")).strip() else len(out["nav"]),
                    **({"custom": True} if custom else {}),
                    **({"href": href} if custom and href else {}),
                }
            )
        out["nav"].sort(key=lambda r: r["order"])

    # Repeatable lists (bullet points, footer/quick links, feature ticks…).
    lists = incoming.get("lists")
    if isinstance(lists, dict):
        for key, val in list(lists.items())[:60]:
            clean_key = str(key or "").strip().lower()
            if not THEME_LIST_KEY_RE.match(clean_key) or not isinstance(val, list):
                continue
            items = []
            for item in val[:40]:
                if isinstance(item, dict):
                    item = item.get("text", "")
                text = str(item or "").strip()[:300]
                if text:
                    items.append(text)
            if items:
                out["lists"][clean_key] = items

    # Client-chosen icons for repeatable rows (`programme_0`: "megaphone").
    icons = incoming.get("icons")
    if isinstance(icons, dict):
        for key, val in list(icons.items())[:400]:
            clean_key = str(key or "").strip().lower()
            if not THEME_LIST_KEY_RE.match(clean_key):
                continue
            name = str(val or "").strip().lower()
            if THEME_ICON_NAME_RE.match(name):
                out["icons"][clean_key] = name

    # Per-section look (`section_style.<section>`), token-based only.
    section_style = incoming.get("section_style")
    if isinstance(section_style, dict):
        for key, val in list(section_style.items())[:60]:
            clean_key = str(key or "").strip().lower()
            if not THEME_LIST_KEY_RE.match(clean_key) or not isinstance(val, dict):
                continue
            # Partial rows are meaningful now: a client can set ONLY a custom
            # background or text colour and keep the theme's own tone/font.
            row: Dict[str, Any] = {}
            tone = str(val.get("tone", "") or "").strip().lower()
            font = str(val.get("font", "") or "").strip().lower()
            if tone in THEME_SECTION_TONES and tone != "inherit":
                row["tone"] = tone
            if font in THEME_BLOCK_FONTS and font != "inherit":
                row["font"] = font
            for flag in ("bg", "ink"):
                hexval = str(val.get(flag, "") or "").strip().lower()
                if re.match(r"^#[0-9a-f]{6}$", hexval):
                    row[flag] = hexval
            if row:
                out["section_style"][clean_key] = row

    # Per-field rich text (`field_styles.<edit key>`): bold / italic / size /
    # colour / alignment. Token-whitelisted so nothing arbitrary is stored.
    field_styles = incoming.get("field_styles")
    if isinstance(field_styles, dict):
        for key, val in list(field_styles.items())[:800]:
            clean_key = str(key or "").strip()
            if not THEME_FIELD_KEY_RE.match(clean_key) or not isinstance(val, dict):
                continue
            row: Dict[str, Any] = {}
            for flag in ("b", "i"):
                raw = val.get(flag)
                if isinstance(raw, bool):
                    row[flag] = 1 if raw else 0
                elif isinstance(raw, int) and raw in (0, 1):
                    row[flag] = raw
            try:
                size = int(val.get("size"))
            except (TypeError, ValueError):
                size = 0
            if size in THEME_FIELD_SIZES:
                row["size"] = size
            color = str(val.get("color", "") or "").strip().lower()
            if re.match(r"^#[0-9a-f]{6}$", color):
                row["color"] = color
            align = str(val.get("align", "") or "").strip().lower()
            if align in THEME_FIELD_ALIGNS:
                row["align"] = align
            rich = _clean_rich_html(val.get("html"))
            if rich:
                row["html"] = rich
            if row:
                out["field_styles"][clean_key] = row

    # Custom sections (Elementor-style blocks) added by the client.
    out["blocks"] = _clean_blocks(incoming.get("blocks"))

    # Repeatable groups the client added / removed (cards, stats, highlights,
    # FAQs, reviews) — same array shape as theme content, so one renderer and one
    # editor handle both a theme template and a live site.
    out["collections"] = _clean_collections(incoming.get("collections"))
    out["collections_removed"] = _clean_collections_removed(incoming.get("collections_removed"))

    # Custom sections attached to one built-in page (`page_blocks.about`), so a
    # section added on About never leaks onto Home or Admissions. Home keeps
    # `blocks` for sites created before pages were editable.
    raw_page_blocks = incoming.get("page_blocks")
    if isinstance(raw_page_blocks, dict):
        for key, rows in list(raw_page_blocks.items())[:12]:
            page_key = str(key or "").strip().lower()
            if not THEME_LIST_KEY_RE.match(page_key):
                continue
            cleaned_rows = _clean_blocks(rows)
            if cleaned_rows:
                out["page_blocks"][page_key] = cleaned_rows

    # Client-chosen brand colour (`#RRGGBB`) — "" keeps the theme's own swatch.
    brand = str(incoming.get("brand_color", "") or "").strip().lower()
    out["brand_color"] = brand if re.match(r"^#[0-9a-f]{6}$", brand) else ""

    mode = str(incoming.get("gallery_mode", "") or "").strip().lower()
    out["gallery_mode"] = "plain" if mode == "plain" else "grid"

    hidden = incoming.get("hidden_gallery")
    if isinstance(hidden, list):
        for idx in hidden[:60]:
            try:
                out["hidden_gallery"].append(int(idx))
            except (TypeError, ValueError):
                continue
    # Photo tiles the client deleted from the theme's own gallery grid (by index,
    # so 5 tiles → delete 2 → 3 really stick instead of snapping back to stock).
    hidden_tiles = incoming.get("hidden_tiles")
    if isinstance(hidden_tiles, list):
        for idx in hidden_tiles[:80]:
            try:
                tile_idx = int(idx)
            except (TypeError, ValueError):
                continue
            if 0 <= tile_idx <= 200 and tile_idx not in out["hidden_tiles"]:
                out["hidden_tiles"].append(tile_idx)
    out["font"] = _clean_font(incoming.get("font"))

    # Elements the client removed from the page (Edit Theme → Remove). Logical
    # paths like `stats.1`, `hero_title` or `theme_controls.texts.hero_subtitle`;
    # the removal ledger below brings them back. The pattern must accept the
    # prefixed form too, otherwise every `t()`/`et()`/`ts()` removal (all
    # theme copy) was silently dropped and reappeared on reload.
    hidden_items = incoming.get("hidden_items")
    if isinstance(hidden_items, list):
        for raw in hidden_items[:200]:
            path = str(raw or "").strip()[:120]
            if not path or not re.match(r"^[a-zA-Z0-9_.\-]{1,120}$", path) or ".." in path:
                continue
            if path not in out["hidden_items"]:
                out["hidden_items"].append(path)

    # Removal ledger: one row per element the client removed, newest first, so a
    # deleted text, photo, section or page can be restored after a refresh (the
    # element itself is gone, so it cannot offer its own "Original" button).
    out["removed_items"] = _clean_removed(incoming.get("removed_items"))

    # Client-added pages (WordPress-style): real URLs, id-addressed so rename and
    # reorder never break a link. `id` = page_<slug>, slug stays stable forever.
    pages = incoming.get("pages")
    if isinstance(pages, list):
        seen_ids = set()
        seen_slugs = set()
        for idx, row in enumerate(pages[:24]):
            if not isinstance(row, dict):
                continue
            slug = re.sub(r"[^a-z0-9]+", "-", str(row.get("slug", "") or "").strip().lower()).strip("-")[:40]
            if not slug or slug in seen_slugs:
                continue
            page_id = str(row.get("id", "") or "").strip().lower()[:48]
            if not re.match(r"^page_[a-z0-9_-]{1,40}$", page_id) or page_id in seen_ids:
                page_id = f"page_{slug}"
            if page_id in seen_ids:
                continue
            seen_ids.add(page_id)
            seen_slugs.add(slug)
            try:
                order = int(row.get("order", idx))
            except (TypeError, ValueError):
                order = idx
            image = str(row.get("image", "") or "").strip()[:400]
            if image and not re.match(r"^(/(?!/)|https?://)", image):
                image = ""
            items: list[str] = []
            raw_items = row.get("items")
            if isinstance(raw_items, list):
                for item in raw_items[:24]:
                    text = str(item or "").strip()[:200]
                    if text:
                        items.append(text)
            out["pages"].append(
                {
                    "id": page_id,
                    "slug": slug,
                    "label": str(row.get("label", "") or slug.replace("-", " ")).strip()[:60] or slug,
                    "title": str(row.get("title", "") or "").strip()[:120],
                    "body": str(row.get("body", "") or "").strip()[:4000],
                    "items": items,
                    "blocks": _clean_blocks(row.get("blocks")),
                    "image": image,
                    "visible": row.get("visible", True) is not False,
                    "order": order,
                }
            )
        out["pages"].sort(key=lambda p: (p["order"], p["slug"]))
        for pos, page in enumerate(out["pages"]):
            page["order"] = pos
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


# Hosts that always serve the platform app itself, never a tenant website.
_PLATFORM_HOST_SUFFIXES = (
    ".run.app",
    ".web.app",
    ".firebaseapp.com",
    ".onrender.com",
    ".ngrok-free.app",
    ".ngrok.io",
    ".vercel.app",
    ".netlify.app",
)


def _request_public_host(request: Request, override: Optional[str] = None) -> str:
    """The hostname the visitor actually typed, even behind a proxying edge.

    Firebase Hosting rewrites `/api/**` to Cloud Run, which replaces `Host` with
    the service URL — so a request for `livicafe.in` arrives looking like
    `eduvault-api-xxxx.run.app`. The original name survives in `X-Forwarded-Host`
    (and, for browser fetches, `Origin`/`Referer`), so those are tried first and
    platform hosts are skipped. Without this every custom domain resolved to
    "no match" and the marketing page rendered instead of the client's site.
    """
    candidates: list[str] = []
    if override:
        candidates.append(override)
    for header in ("x-forwarded-host", "x-original-host", "x-forwarded-server"):
        value = request.headers.get(header)
        if value:
            candidates.append(value.split(",")[0])
    forwarded = request.headers.get("forwarded") or ""
    for part in forwarded.split(";"):
        key, _, val = part.partition("=")
        if key.strip().lower() == "host" and val:
            candidates.append(val.strip().strip('"'))
    for header in ("origin", "referer"):
        value = request.headers.get(header)
        if value:
            candidates.append(value)

    hosts: list[str] = []
    for raw in candidates:
        host = re.sub(r"^[a-z]+://", "", (raw or "").strip().lower())
        host = host.split("/")[0].split(",")[0].strip().strip(".")
        if host and not host.startswith("[") and ":" in host:
            host = host.split(":")[0]
        if host:
            hosts.append(host)
    hosts.append(_clean_domain(request.headers.get("host") or ""))

    for host in hosts:
        if not host or host == "localhost":
            continue
        if any(host.endswith(suffix) for suffix in _PLATFORM_HOST_SUFFIXES):
            continue
        return host
    return next((h for h in hosts if h), "")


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


def _public_prefix(category: Optional[str]) -> str:
    """URL namespace for a public site — `tax`, `gym`, `hospital`, `digital-marketing`…

    Derived from the tenant's business category, so every new industry gets its own
    readable URL (`/tax/kumar-tax`) with no route changes. School stays `school`.
    """
    key = re.sub(r"[^a-z0-9]+", "-", (category or "school").strip().lower()).strip("-")
    return key or "school"


def _public_site_path(category: Optional[str], slug: Optional[str]) -> str:
    s = (slug or "").strip().lower()
    if not s:
        return ""
    return f"/{_public_prefix(category)}/{s}"


def _hosted_url(slug: Optional[str], category: Optional[str] = None) -> str:
    path = _public_site_path(category, slug)
    return f"{_hosting_base_url()}{path}" if path else ""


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


def _record_host_label(name: str, domain: str) -> str:
    """'www.school.edu.in' -> 'www', 'school.edu.in' -> '@', other -> the full name."""
    clean = (name or "").strip().lower().rstrip(".")
    if not clean:
        return ""
    if clean == domain:
        return "@"
    if clean.endswith(f".{domain}"):
        return clean[: -len(domain) - 1]
    return clean


def _provider_key() -> str:
    """Active hosting provider id (`firebase` / `cloud_run`)."""
    try:
        from app.core import domains as _domains

        return _domains.provider()
    except Exception:  # noqa: BLE001 - a broken module must not break the panel
        return "firebase"


def _mapping_is_stale(mapping: dict) -> bool:
    """True when a stored snapshot came from another hosting provider.

    `domain_mapping_json` survives provider switches, so an old Cloud Run
    snapshot (`ghs.googlehosted.com`, `216.239.x.x`) used to be echoed as
    "provider truth" — every row then reported Invalid on a domain that worked.
    """
    if not mapping or not mapping.get("records"):
        return False
    provided = str(mapping.get("provider") or "").strip().lower()
    active = _provider_key().lower()
    if provided and provided.replace("_", "") != active.replace("_", ""):
        return True
    if active == "firebase":
        values = " ".join(str(r.get("value") or "") for r in mapping.get("records") or [])
        if "ghs.googlehosted.com" in values or "216.239." in values:
            return True
    return False


def _mapping_is_conflict(mapping: dict) -> bool:
    """True when the hosting provider says another project owns this hostname.

    Google reports that as `HOST_CONFLICT` (while ownership can still read
    ACTIVE), so the explicit flag and the message are both checked.
    """
    if not mapping or str(mapping.get("state") or "").lower() == "active":
        return False
    if mapping.get("conflict") is True:
        return True
    if str(mapping.get("host_state") or mapping.get("hostState") or "").upper() == "HOST_CONFLICT":
        return True
    return "another Firebase project" in str(mapping.get("message") or "")


def _record_purpose(rtype: str, host: str) -> str:
    if rtype in ("A", "AAAA", "ALIAS"):
        return "Apex domain" if host == "@" else f"{host} subdomain"
    if rtype == "CNAME":
        return "www subdomain" if host == "www" else "Provider verification"
    if rtype == "TXT":
        return "Ownership proof"
    return "Provider verification"


_REGISTRAR_TTL = 600.0
_REGISTRAR_CACHE: dict[str, tuple[float, dict]] = {}


def _registrar_info(domain: str, allow_network: bool = True) -> dict:
    """Detect the client's DNS provider (cached: the panel is opened often).

    `allow_network=False` uses the cache only, so a list payload never pays for
    a DNS lookup per client.
    """
    import time as _time

    fallback = {
        "id": "other", "label": "", "panel_url": "", "docs_url": "",
        "note": "", "auto": False, "nameservers": [],
    }
    if not domain:
        return fallback
    cached = _REGISTRAR_CACHE.get(domain)
    if cached and (_time.time() - cached[0]) < _REGISTRAR_TTL:
        return cached[1]
    if not allow_network:
        return fallback
    try:
        from app.core import dns_providers

        info = dns_providers.detect_for(domain) or dict(fallback)
    except Exception as exc:  # noqa: BLE001 - DNS must never 500 the panel
        logger.warning("registrar detection failed for %s: %s", domain, exc)
        return fallback
    _REGISTRAR_CACHE[domain] = (_time.time(), info)
    return info


def _can_auto_apply(registrar: dict) -> bool:
    if str(registrar.get("id") or "") != "hostinger":
        return False
    try:
        from app.core import hostinger_dns as _hostinger

        return bool(_hostinger.enabled())
    except Exception:  # noqa: BLE001
        return False


def _auto_apply_reason(registrar: dict) -> str:
    """Why the one-click write is unavailable ('' when it can run)."""
    if str(registrar.get("id") or "") != "hostinger":
        return ""
    try:
        from app.core import hostinger_dns as _hostinger

        return "" if _hostinger.enabled() else (_hostinger.problem() or "Automatic DNS writes are off.")
    except Exception:  # noqa: BLE001
        return "Automatic DNS writes are off."


_CONNECTION_COPY = {
    "not_connected": ("Not connected", "gray"),
    "add_records": ("Add DNS records", "amber"),
    "propagating": ("Checking DNS", "amber"),
    "delegating": ("Nameservers pending", "amber"),
    "misconfigured": ("Wrong values", "rose"),
    "ssl_issuing": ("Issuing certificate", "amber"),
    "connected": ("Connected", "emerald"),
    "conflict": ("Owned by another project", "rose"),
    "error": ("Action needed", "rose"),
}


def _connection_state(
    site: SchoolWebsite,
    mapping: dict,
    registrar: dict,
    has_domain: bool,
    last: Optional[dict] = None,
) -> dict:
    """One honest label for the whole panel (Vercel's "Domain status")."""
    mapping_state = str((mapping or {}).get("state") or "none")
    if last is None:
        last = _json_safe(getattr(site, "dns_last_check_json", "") or "")
    last_status = str(last.get("status") or "")
    routing_ok = bool(last.get("routing_ok"))

    domain = str((mapping or {}).get("domain") or getattr(site, "custom_domain", "") or "").strip().lower()
    if domain.startswith("www."):
        domain = domain[4:]
    www = (mapping or {}).get("www") or None

    if not has_domain:
        state, detail = "not_connected", "Enter the domain the client owns to see the exact records."
    elif _mapping_is_conflict(mapping):
        state = "conflict"
        detail = (
            "This domain is still attached to another Firebase project. "
            "Remove it there first, then press Connect domain again."
        )
    elif mapping_state == "error":
        state = "error"
        detail = str((mapping or {}).get("message") or "The hosting provider refused this domain.")
    elif (mapping or {}).get("ready") or last.get("ok"):
        # `www` is a separate certificate. Claiming "Connected" while
        # https://www.<domain> has no certificate is the exact half-truth a
        # client notices first, so report it as its own state instead.
        if isinstance(www, dict) and www.get("ready") is False and www.get("state"):
            state = "ssl_issuing"
            detail = (
                f"Apex is live. The www certificate is still being issued — "
                f"https://www.{domain} starts working automatically."
                if domain
                else "Apex is live. The www certificate is still being issued."
            )
        else:
            state, detail = "connected", "Managed SSL is active — the domain serves the client website."
    elif last_status == "misconfigured":
        state, detail = "misconfigured", str(last.get("message") or "Some records do not match yet.")
    elif routing_ok:
        state, detail = "ssl_issuing", "DNS points at us — Google is issuing the certificate."
    elif last.get("checks"):
        state, detail = "propagating", str(last.get("message") or "Waiting for DNS propagation.")
    elif mapping_state == "provisioning":
        state, detail = "add_records", str((mapping or {}).get("message") or "Add the records below at the registrar.")
    else:
        state, detail = "add_records", "Add the records below at the registrar, then press Check now."

    label, tone = _CONNECTION_COPY.get(state, ("Unknown", "gray"))
    return {
        "state": state,
        "label": label,
        "detail": detail,
        "tone": tone,
        "can_auto_apply": _can_auto_apply(registrar) if has_domain else False,
        "auto_apply_reason": _auto_apply_reason(registrar) if has_domain else "",
    }


_DNS_ROW_PURPOSE = {
    "apex": "Apex domain",
    "www": "www subdomain",
    "platform": "Hosting ownership (Firebase)",
    "ownership": "Domain ownership (proves the domain is yours)",
}


def _expected_dns_rows(
    site: SchoolWebsite,
    domain: str,
    *,
    live: Optional[dict] = None,
    token: str = "",
) -> list[dict]:
    """The exact rows a client domain must publish — the same shape every time.

    Vercel-style contract: the provider's `requiredDnsUpdates` may refine the
    *values* (apex IPs, CNAME target) and may be missing entirely, but the
    *rows* are fixed — apex `A`, `www` `CNAME`, the `hosting-site` TXT and our
    own `_smartweb` ownership TXT. Nothing here depends on the domain's existing
    DNS, which is what used to make different domains show 3, 4 or 5 rows.
    """
    host = (domain or "").strip().lower()
    if host.startswith("www."):
        host = host[4:]
    if not host:
        return []

    live = live or {}
    live_records = [r for r in (live.get("records") or []) if r.get("type") and r.get("value")]

    target = _platform_cname()
    for rec in live_records:
        if str(rec.get("type")).upper() == "CNAME":
            target = str(rec.get("value")).rstrip(".") or target
            break
    apex_ips = [
        str(r.get("value")).rstrip(".")
        for r in live_records
        if str(r.get("type")).upper() in ("A", "AAAA")
    ]
    if not apex_ips:
        apex_ips = _platform_a_records()
    if not apex_ips:
        # Last line of defence: a provider outage must never drop the A row.
        apex_ips = _published_a_records()

    platform_txt = ""
    if _provider_key() == "firebase":
        platform_txt = str(_domains_summary().get("verify_txt") or "").strip()

    rows: list[dict] = []
    seen: set[tuple[str, str, str]] = set()

    def _row(rtype: str, row_host: str, value: str, key: str) -> None:
        clean_value = str(value or "").strip()
        if not clean_value:
            return
        sig = (rtype, row_host.lower(), clean_value.lower())
        if sig in seen:
            return
        seen.add(sig)
        rows.append({
            "type": rtype,
            "host": row_host,
            "value": clean_value,
            "key": key,
            "purpose": _DNS_ROW_PURPOSE.get(key) or _record_purpose(rtype, row_host),
        })

    for ip in apex_ips[:4]:
        _row("A", "@", ip, "apex")
    _row("CNAME", "www", target, "www")
    _row("TXT", "@", platform_txt, "platform")
    if token:
        _row("TXT", f"_smartweb.{host}", f"smartweb-verify={token}", "ownership")
    return rows


def _dns_instructions(
    site: SchoolWebsite,
    school: School,
    db: Optional[Session] = None,
    mapping: Optional[dict] = None,
    domain_override: Optional[str] = None,
    detect_registrar: bool = True,
) -> dict:
    """The exact record set the client must publish, plus how to publish it.

    Provider-issued records win (`requiredDnsUpdates`), a snapshot from a
    previous hosting provider is discarded instead of echoed, and the Firebase
    `hosting-site` TXT is always present so no required record is ever missing.

    `domain_override` previews the records for a typed-but-unsaved domain: it
    never writes a token, so nothing changes until the domain is added.
    """
    stored = (site.custom_domain or "").strip().lower()
    if stored.startswith("www."):
        stored = stored[4:]
    preview = (domain_override or "").strip().lower()
    if preview.startswith("www."):
        preview = preview[4:]
    domain = preview or stored
    is_preview = bool(preview and preview != stored)
    token = "" if is_preview else (_site_dns_token(site, commit=db is not None, db=db) if domain else "")
    txt_host = f"_smartweb.{domain}" if domain else ""
    record_type = (site.dns_record_type or "CNAME").upper()
    provider = _provider_key()

    live = mapping if mapping is not None else _site_mapping(site)
    if _mapping_is_stale(live):
        logger.info("ignoring stale domain mapping snapshot for %s", domain or "(no domain)")
        live = {}
    live = live or {}

    summary = _domains_summary()
    rows = _expected_dns_rows(site, domain, live=live, token=token)
    target = next((r["value"] for r in rows if r["key"] == "www"), _platform_cname())
    apex_ips = [r["value"] for r in rows if r["key"] == "apex"]
    platform_txt = next((r["value"] for r in rows if r["key"] == "platform"), "")
    records: list[dict] = [
        {
            "purpose": row["purpose"],
            "type": row["type"],
            "host": row["host"],
            "value": row["value"],
            "ttl": "3600",
            "required": True,
            "key": row["key"],
        }
        for row in rows
    ]

    registrar = _registrar_info(domain, allow_network=detect_registrar)
    steps: list[str] = []
    if domain:
        try:
            from app.core import dns_providers

            steps = dns_providers.instructions(
                str(registrar.get("id") or ""), domain, str(summary.get("site") or "")
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("dns instructions unavailable for %s: %s", domain, exc)

    # Nameserver delegation: one NS change at any registrar replaces every
    # record below with a zone we own. Only offered once a pair exists.
    mail = _mail_profile(domain, allow_network=detect_registrar) if domain else {
        "has_mail": False, "mx": [], "spf": "", "providers": [],
    }
    delegation: dict = {"available": False, "nameservers": [], "steps": [], "state": "disabled"}
    if domain:
        try:
            from app.core import dns_providers as _providers
            from app.core import zone_dns as _zone

            delegation = _zone.delegation(domain)
            if delegation.get("available"):
                delegation["steps"] = _providers.ns_steps(
                    str(registrar.get("id") or ""), domain, delegation.get("nameservers") or []
                )
                delegation["panel_url"] = registrar.get("ns_panel_url") or ""
                delegation["hint"] = registrar.get("ns_hint") or ""
        except Exception as exc:  # noqa: BLE001
            logger.warning("nameserver delegation unavailable for %s: %s", domain, exc)

    # Changing nameservers deletes the client's MX/SPF along with every other
    # record in the old zone, so the manual path is the default when mail exists
    # and the Easy tab has to be confirmed explicitly.
    delegation["blocked_by_mail"] = bool(mail.get("has_mail"))
    delegation["mail"] = mail

    last = {} if is_preview else _json_safe(getattr(site, "dns_last_check_json", "") or "")
    connection = _connection_state(site, live, registrar, bool(domain), {} if is_preview else last)
    # A zone that has not been created yet is not a delegation in progress: the
    # operator is pasting records at the registrar. Only a real pending zone
    # (nameservers staged, waiting for propagation) may relabel the connection.
    if delegation.get("state") == "pending" and connection.get("state") != "connected":
        connection = {
            **connection,
            "state": "delegating",
            "label": "Nameservers pending",
            "detail": "Waiting for the registrar's nameserver change — usually 1-24 h.",
            "tone": "amber",
        }
    # Keep only checks that still compare against the records we now show: a
    # check from before a provider/record change must not paint "Wrong" on a
    # live domain (its `expected` was a different target).
    checks: list[dict] = []
    for check in last.get("checks") or []:
        key = str(check.get("key") or "")
        expected = str(check.get("expected") or "")
        if key == "www" and target not in expected:
            continue
        if key == "apex" and not any(ip in expected for ip in apex_ips):
            continue
        if key == "platform" and platform_txt and platform_txt not in expected:
            continue
        checks.append(check)

    return {
        "domain": domain,
        "record_type": record_type,
        "host": "www",
        "target": target,
        "apex_ips": apex_ips,
        "verification_txt_host": txt_host,
        "verification_txt_value": f"smartweb-verify={token}" if (domain and token) else "",
        "platform_txt_host": "@" if (domain and platform_txt) else "",
        "platform_txt_value": platform_txt if domain else "",
        "records": records,
        "live_url": f"https://{domain}" if domain else "",
        "status": (site.domain_status or "none"),
        "message": str(last.get("message") or live.get("message") or ""),
        "provider": (live.get("provider") or summary.get("provider") or provider),
        "mapping_state": live.get("state") or "none",
        "host_state": live.get("host_state") or "",
        "ownership_state": live.get("ownership_state") or "",
        "conflict": bool(live.get("conflict")) or _mapping_is_conflict(live or {}),
        "registrar": {
            "id": registrar.get("id") or "other",
            "label": registrar.get("label") or "",
            "panel_url": registrar.get("panel_url") or "",
            "ns_panel_url": registrar.get("ns_panel_url") or "",
            "ns_hint": registrar.get("ns_hint") or "",
            "docs_url": registrar.get("docs_url") or "",
            "nameservers": registrar.get("nameservers") or [],
            "note": registrar.get("note") or "",
        },
        "steps": steps,
        "docs_url": registrar.get("docs_url") or summary.get("docs_url") or "",
        "delegation": delegation,
        "mail": mail,
        "connection": connection,
        "checks": checks,
        "proxied": bool(last.get("proxied")),
        "checked_at": last.get("checked_at") or "",
    }




def _parse_programs(raw: Optional[str]) -> list[dict]:
    if not raw:
        return list(DEFAULT_PROGRAMS)
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            # An explicit empty list means "no programmes" — never inject demo rows.
            return [
                {
                    "title": str(x.get("title", "")).strip()[:140],
                    "description": str(x.get("description", "")).strip()[:400],
                    "category": str(x.get("category", "")).strip()[:60],
                    "meta": str(x.get("meta", "")).strip()[:80],
                }
                for x in data
                if isinstance(x, dict) and str(x.get("title", "")).strip()
            ]
    except Exception:
        pass
    return list(DEFAULT_PROGRAMS)


def _is_empty_json_list(raw: Optional[str]) -> bool:
    """True when a stored JSON list is absent or has no rows ('', '[]', 'null')."""
    text = (raw or "").strip()
    if not text or text in ("[]", "null"):
        return True
    try:
        data = json.loads(text)
    except Exception:
        return False
    return isinstance(data, list) and not data


def _is_school_demo_gallery(rows: list) -> bool:
    """True when the stored cards are the seeded school achiever demo, not tenant copy."""
    demo_names = {str(row.get("student_name") or "").strip() for row in DEFAULT_GALLERY}
    names = {
        str(row.get("student_name") or "").strip()
        for row in rows
        if isinstance(row, dict) and str(row.get("student_name") or "").strip()
    }
    if not names or not names <= demo_names:
        return False
    return any("class " in str(row.get("class_or_batch") or "").lower() for row in rows if isinstance(row, dict))


def _parse_gallery(raw: Optional[str]) -> list[dict]:
    if not raw:
        return list(DEFAULT_GALLERY)
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            # Explicit empty list stays empty (no demo achiever rows injected).
            return [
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
        "leader_name": school.principal_name or "",
        "leader_designation": "Principal",
        "leader_photo_url": "",
        "leader_experience": "15+ years in education",
        "leader_quote": "Every learner deserves a mentor who believes in them.",
        "team": [],
        "review_label": "",
        "reviews": [],
        "review_summary": {"count": 0, "average": 0},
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
        "dns_target": _platform_cname(),
        "dns_verified_at": None,
        "dns_last_check": {},
        "dns_instructions": {
            "domain": "",
            "target": _platform_cname(),
            "apex_ips": [],
            "records": [],
            "steps": [],
        },
        "link_sent_at": None,
        "link_sent_to": "",
        "public_path": _public_site_path(getattr(school, "business_category", ""), slug),
        "subdomain": slug,
        "subdomain_url": _subdomain_url(slug),
        "hosted_url": _hosted_url(slug, getattr(school, "business_category", "")),
        "root_domain": _root_domain(),
    }


def _json_safe(raw: Optional[str]) -> dict:
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _review_out(row: "WebsiteReview") -> dict:
    """Serialise one customer review for the public website / dashboard."""
    return {
        "id": row.id,
        "name": row.name or "Customer",
        "role": row.role or "",
        "rating": max(1, min(5, int(row.rating or 5))),
        "message": row.message or "",
        "photo_url": repair_media_url(row.photo_url or ""),
        "is_featured": bool(row.is_featured),
        "status": row.status or "pending",
        "source": row.source or "public",
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _public_reviews(db: Optional[Session], site: "SchoolWebsite") -> List[dict]:
    """Approved reviews only — this is what renders on the live website."""
    if db is None:
        return []
    rows = (
        db.query(WebsiteReview)
        .filter(WebsiteReview.school_id == site.school_id, WebsiteReview.status == "approved")
        .order_by(WebsiteReview.is_featured.desc(), WebsiteReview.created_at.desc())
        .limit(60)
        .all()
    )
    return [_review_out(r) for r in rows]


def _review_summary(reviews: List[dict]) -> dict:
    if not reviews:
        return {"count": 0, "average": 0}
    total = sum(max(1, min(5, int(r.get("rating") or 5))) for r in reviews)
    return {"count": len(reviews), "average": round(total / len(reviews), 1)}


_CATEGORY_HINTS = (
    ("digital", "digital_marketing"),
    ("agency", "digital_marketing"),
    ("marketing", "digital_marketing"),
    ("estate", "real_estate"),
    ("property", "real_estate"),
    ("pharma", "pharmacy"),
    ("patho", "pathology"),
    ("lab", "pathology"),
    ("tax", "tax"),
    ("ledger", "tax"),
    ("account", "tax"),
    ("gym", "gym"),
    ("fitness", "gym"),
    ("hospital", "hospital"),
    ("clinic", "hospital"),
    ("university", "university"),
    ("college", "university"),
    ("coach", "coaching"),
    ("school", "school"),
)


def _category_key(raw: str) -> str:
    """Normalise a theme category/label/key into a site_categories key."""
    text = (raw or "").strip().lower().replace("-", " ").replace("_", " ")
    if not text:
        return ""
    for key in site_categories.CATEGORY_KEYS:
        if key.replace("_", " ") == text:
            return key
    for hint, key in _CATEGORY_HINTS:
        if hint in text:
            return key
    return ""


def notice_meta(db: Session, category: str) -> Dict[str, Any]:
    """Notice type list + wording for one vertical (catalog edit wins, built-in fallback)."""
    from app.core.notice_copy import notice_copy_for

    builtin = notice_copy_for(category)
    row = None
    try:
        from app.core.catalog import catalog_map

        row = catalog_map(db).get(str(category or "").strip().lower())
    except Exception:  # noqa: BLE001 - catalog is optional at render time
        row = None
    merged = {**builtin, **(row or {})}
    types = merged.get("types") if isinstance(merged.get("types"), list) else builtin["types"]
    key = str(category or "school").strip().lower() or "school"
    return {
        "category": key,
        "types": [str(t) for t in (types or builtin["types"])][:20],
        "copy": {
            key: str(merged.get(key) or builtin.get(key) or "")
            for key in ("board_label", "heading", "intro", "search_placeholder", "empty")
        },
    }


def _normalize_social_url(raw: Any) -> str:
    """Accept a pasted profile URL/handle and return a safe https link."""
    url = str(raw or "").strip()[:300]
    if not url:
        return ""
    if url.startswith(("http://", "https://")):
        return url
    if url.startswith("//"):
        return f"https:{url}"
    if "." in url.split("/")[0]:
        return f"https://{url.lstrip('/')}"
    return url  # bare handle → left as-is; the editor also shows the expected format


def _apply_category_defaults(
    site_payload: dict, category: str = "", force: bool = False
) -> dict:
    """Give every live category site an About leader block + reviews heading.

    Tenants that have not filled their own leader details still get a proper
    leader/leadership section (designation, experience, message) and the
    category-appropriate reviews label, so no public theme is ever missing them.
    """
    category = _category_key(
        category or site_payload.get("category") or site_payload.get("theme_category") or ""
    ) or _category_key(site_payload.get("theme_key") or site_payload.get("theme_color") or "")
    copy = site_categories.LEADER_COPY.get(category) or site_categories.LEADER_COPY.get("school") or {}
    leader_name = (site_payload.get("leader_name") or "").strip()
    if force:
        # Theme/category preview: show that industry's sample leader, not the tenant's.
        if copy.get("name"):
            site_payload["leader_name"] = copy["name"]
        site_payload["leader_designation"] = copy.get("designation", "")
        site_payload["leader_experience"] = copy.get("experience", "")
        site_payload["leader_quote"] = copy.get("message", "")
        site_payload["principal_message"] = copy.get("message", "")
        site_payload["review_label"] = site_categories.REVIEW_LABELS.get(category, "Customers")
        return site_payload
    if (not leader_name) or leader_name == copy.get("name"):
        # Never show a demo/placeholder person on a live tenant site.
        site_payload["leader_name"] = (site_payload.get("principal_name") or "").strip()
    # A gym or tax site must not keep another industry's sample leadership copy.
    borrowed = {
        (row.get("message") or "").strip()
        for key, row in site_categories.LEADER_COPY.items()
        if key != category and (row.get("message") or "").strip()
    }
    for field in ("principal_message", "leader_quote"):
        if (site_payload.get(field) or "").strip() in borrowed:
            site_payload[field] = ""
    if not (site_payload.get("review_label") or "").strip():
        site_payload["review_label"] = site_categories.REVIEW_LABELS.get(category, "Customers")
    return site_payload


def _years_excellence_out(site: SchoolWebsite, school: Optional[School] = None) -> str:
    """Drop the seeded school wording ("15+ Years of Academic Excellence") on
    non-education tenants so a gym/tax site never shows academic copy."""
    value = (getattr(site, "years_excellence", "") or "").strip()
    if not value:
        return ""
    cat = (getattr(school, "business_category", "") or "school") if school else "school"
    if cat not in ("school", "coaching", "university") and "academic" in value.lower():
        return ""
    return value


def _public_theme_content(theme: Optional[WebsiteTheme]) -> dict:
    """Nav plus optional hero marks. Live sites still render tenant copy for everything else."""
    if not theme:
        return {}
    raw = _safe_json_obj(theme.content_json) or {}
    out = {"nav": raw.get("nav") or []}
    for key in ("hero_badge", "hero_tag"):
        value = raw.get(key)
        if isinstance(value, str) and value.strip():
            out[key] = value.strip()
    return out


def _site_out(site: SchoolWebsite, school: Optional[School] = None, db: Optional[Session] = None) -> dict:
    theme = _theme_by_key(db, site.theme_color) if db is not None else None
    theme_key = theme.theme_key if theme else _normalize_theme(site.theme_color, db)
    layout = (theme.layout if theme else "") or (theme_key if theme_key in THEME_LAYOUTS else "emerald")
    site_category = (getattr(school, "business_category", "") or "school") if school else "school"
    is_edu_site = site_category in ("school", "coaching", "university")
    # Empty gallery on a non-education site must stay empty — never inherit the
    # school achiever demo cards (Class X topper, IIT alumni, parent quotes).
    gallery_out = _parse_gallery(site.gallery_json)
    if not is_edu_site and (
        _is_empty_json_list(site.gallery_json) or _is_school_demo_gallery(gallery_out)
    ):
        gallery_out = []
    programs_out = _parse_programs(site.programs_json)
    if not is_edu_site and _is_empty_json_list(site.programs_json):
        programs_out = []
    # Board/affiliation is education-only metadata.
    board_out = (site.board or "") if is_edu_site else ""
    data = {
        "exists": True,
        "id": site.id,
        "school_id": site.school_id,
        "slug": site.slug,
        "is_published": site.is_published,
        "category": (school.business_category if school else "") or "",
        "theme_color": theme_key,
        "theme_layout": layout,
        "theme_swatch": (theme.swatch if theme else "") or "",
        "theme_accent": (theme.accent if theme else "") or "",
        "theme_label": (theme.label if theme else "") or "",
        "theme_category": (theme.category if theme else "") or "",
        "theme_design": _localize_stock_media(_safe_json_obj(theme.layout_spec_json)) if theme else {},
        "theme_content": _public_theme_content(theme),
        "brand_name": site.brand_name,
        "tagline": site.tagline or "",
        "logo_url": site.logo_url or "",
        "hero_title": site.hero_title or "",
        "hero_subtitle": site.hero_subtitle or "",
        "board": board_out,
        "admissions_open": site.admissions_open,
        "admission_session": site.admission_session or current_session(),
        "admission_notice": site.admission_notice or "",
        "classes_offered": (
            ""
            if (not is_edu_site and (site.classes_offered or "").strip() == "Nursery to Class XII (Science, Commerce & Humanities)")
            else (site.classes_offered or "")
        ),
        "admission_fee_note": site.admission_fee_note or "",
        "programs": programs_out,
        "gallery": gallery_out,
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
        # Non-education tenants never inherit the school/board boilerplate.
        "years_excellence": _years_excellence_out(site, school),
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
        # About → leader / leadership message + team (works for every category).
        "leader_name": getattr(site, "leader_name", "") or "",
        "leader_designation": getattr(site, "leader_designation", "") or "",
        "leader_photo_url": repair_media_url(getattr(site, "leader_photo_url", "") or ""),
        "leader_experience": getattr(site, "leader_experience", "") or "",
        "leader_quote": getattr(site, "leader_quote", "") or "",
        "team": _list_from_json(getattr(site, "team_json", "[]")),
        # Customer reviews (approved) + the category term for the section heading.
        "review_label": getattr(site, "review_label", "") or "",
        "reviews": (reviews_out := _public_reviews(db, site)),
        "review_summary": _review_summary(reviews_out),
        "request_status": site.request_status or ("published" if site.is_published else "not_requested"),
        "requested_theme": site.requested_theme or _normalize_theme(site.theme_color),
        "requested_domain": site.requested_domain or "",
        "client_notes": site.client_notes or "",
        "custom_domain": site.custom_domain or "",
        "domain_status": site.domain_status or "none",
        "dns_record_type": site.dns_record_type or "CNAME",
        "dns_host": site.dns_host or "www",
        "dns_target": site.dns_target or _platform_cname(),
        "dns_verified_at": site.dns_verified_at.isoformat() if site.dns_verified_at else None,
        "dns_last_check": _json_safe(site.dns_last_check_json),
        "dns_instructions": _dns_instructions(site, school, db, detect_registrar=False) if school else {},
        "portfolio_visible": bool(getattr(site, "portfolio_visible", True)),
        "portfolio_theme": (getattr(site, "portfolio_theme", "") or ""),
        "link_sent_at": site.link_sent_at.isoformat() if site.link_sent_at else None,
        "link_sent_to": site.link_sent_to or "",
        "public_path": _public_site_path(site_category, site.slug),
        "subdomain": site.slug,
        "subdomain_url": _subdomain_url(site.slug),
        "hosted_url": _hosted_url(site.slug, site_category),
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
    category: str = ""
    meta: str = ""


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
        # No row yet (legacy/admin tenant): build the real one from the tenant's
        # own data instead of showing school-template boilerplate.
        try:
            site = build_website_for_school(db, current)
            db.commit()
            db.refresh(site)
        except Exception as exc:  # noqa: BLE001 - never block the panel on seeding
            db.rollback()
            logger.warning("website seed failed for school %s: %s", current.id, exc)
            return _default_payload(current)
    return _site_out(site, current, db)


class MyDomainIn(BaseModel):
    custom_domain: Optional[str] = ""


def _tenant_domain_used(db: Session, school_id: int) -> int:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school_id).first()
    return 1 if site and (site.custom_domain or "").strip() else 0


def _tenant_domain_payload(site: Optional[SchoolWebsite], school: School, db: Session) -> dict:
    quota = _P.quota_snapshot(db, school.id, "custom_domain", used=_tenant_domain_used(db, school.id))
    return {
        "subdomain": (site.slug if site else "") or "",
        "subdomain_url": _subdomain_url(site.slug) if site else "",
        "custom_domain": ((site.custom_domain if site else "") or ""),
        "domain_status": ((site.domain_status if site else "") or "none"),
        "is_published": bool(site.is_published) if site else False,
        "dns": _dns_instructions(site, school, db) if site else {
            "domain": "", "records": [], "target": _platform_cname(), "apex_ips": _platform_a_records(),
            "verification_txt_host": "", "verification_txt_value": "", "live_url": "", "status": "none", "steps": [],
        },
        "mapping": _site_mapping(site),
        "quota": quota,
        "category": (getattr(school, "business_category", "") or "local"),
        "live_url": f"https://{site.custom_domain}" if site and site.domain_status == "verified_ssl" else "",
    }


@router.get("/website/me/domain", dependencies=[Depends(require_feature("website"))])
def get_my_domain(
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("website.read")),
):
    """The client's own domain panel: current domain, DNS records and plan quota."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    return _tenant_domain_payload(site, current, db)


@router.put("/website/me/domain", dependencies=[Depends(require_feature("website"))])
def put_my_domain(
    body: MyDomainIn,
    request: Request,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("website.manage")),
):
    """Connect (or clear) a custom domain for any business category.

    The plan decides how many domains a tenant may own (`custom_domains`), so a
    Free tenant gets a 402 with an upgrade hint instead of a silent failure.
    """
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    domain = _normalize_client_domain(body.custom_domain)
    had_domain = bool(site and (site.custom_domain or "").strip())

    if domain:
        owner = _domain_in_use(db, domain, current.id)
        if owner:
            raise HTTPException(status_code=409, detail=f"{domain} is already mapped to {owner}.")
        if not had_domain:
            _P.consume(db, current.id, "custom_domain", used=_tenant_domain_used(db, current.id))

    if not site:
        slug = _slugify(current.school_name or "", f"school-{current.id}")
        site = SchoolWebsite(
            school_id=current.id,
            slug=_unique_slug(db, current.school_name or slug, current.id),
            brand_name=current.school_name,
            request_status="not_requested",
        )
        db.add(site)
        db.flush()

    previous_domain = (site.custom_domain or "").strip().lower()
    changed = previous_domain != domain
    site.custom_domain = domain
    site.dns_record_type = "CNAME"
    site.dns_host = "www"
    site.dns_target = _platform_cname()
    if changed:
        site.dns_verified_at = None
        site.dns_last_check_json = "{}"
    if not domain:
        site.domain_status = "none"
    elif changed or site.domain_status in (None, "", "none"):
        site.domain_status = "pending_dns"
    try:
        db.commit()
    except IntegrityError:
        # Same final guard as the staff path: one host, one tenant.
        db.rollback()
        raise HTTPException(status_code=409, detail=f"{domain} is already mapped to another client.")
    db.refresh(site)

    mapping = None
    try:
        from app.core import domains as _domains

        if _domains.enabled():
            if previous_domain and previous_domain != domain:
                _domains.delete_mapping(previous_domain)
            if domain and (changed or not (site.domain_mapping_json or "").strip() or site.domain_mapping_json == "{}"):
                mapping = _domains.ensure_mapping(domain)
            elif domain:
                mapping = _domains.get_mapping(domain)
        elif domain:
            mapping = _domains.get_mapping(domain)
    except Exception as exc:  # noqa: BLE001
        logger.warning("tenant domain mapping skipped for %s: %s", domain, exc)

    if mapping is not None:
        _store_mapping_result(site, mapping, db)

    write_audit(
        db,
        "website.domain.updated",
        school_id=current.id,
        target=domain or "(cleared)",
        ip=getattr(request.client, "host", "") if request.client else "",
        meta={"previous": previous_domain, "next": domain},
    )
    payload = _tenant_domain_payload(site, current, db)
    payload["message"] = "Domain saved. Add the records below, then re-check." if domain else "Custom domain removed."
    return payload


@router.post("/website/me/domain/verify", dependencies=[Depends(require_feature("website"))])
def verify_my_domain(
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("website.manage")),
):
    """Re-check the client's records and go live once ownership + routing match."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site or not (site.custom_domain or "").strip():
        raise HTTPException(status_code=400, detail="Connect a custom domain before verifying DNS.")

    result = _verify_site_dns_records(site, db)
    mapping = None
    try:
        from app.core import domains as _domains

        domain = (site.custom_domain or "").strip().lower()
        if _domains.enabled():
            mapping = _domains.ensure_mapping(domain, wait_seconds=4)
        else:
            mapping = _domains.get_mapping(domain)
    except Exception as exc:  # noqa: BLE001
        logger.warning("tenant domain verify skipped for %s: %s", site.custom_domain, exc)

    if mapping is not None:
        _store_mapping_result(site, mapping, db)
    write_audit(db, "website.domain.verified", school_id=current.id,
                target=(site.custom_domain or ""), meta={"status": result.get("status")})
    return {**result, **_tenant_domain_payload(site, current, db)}


@router.post("/website/request", dependencies=[Depends(require_feature("website"))])
def submit_school_website_request(
    body: SchoolWebsiteRequestIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_website")),
):
    brand = (body.brand_name or current.school_name or "").strip()
    if not brand:
        raise HTTPException(status_code=400, detail="School Name is required.")

    if (body.requested_domain or "").strip():
        snap = _P.quota_snapshot(db, current.id, "custom_domain", used=_tenant_domain_used(db, current.id))
        if not snap.get("allowed"):
            raise _P.entitlement_error(
                "Custom domains are not included in your plan. Upgrade to request one.",
                missing=["custom_domains"],
            )

    req_theme = _normalize_theme(body.requested_theme)
    allowed_themes = set(_client_allowed_themes(db, current))
    if allowed_themes and req_theme not in allowed_themes:
        raise HTTPException(
            status_code=403,
            detail="That design is not included in your plan. Upgrade to request it.",
        )
    programs_clean = [
        {
            "title": p.title.strip()[:140],
            "description": (p.description or "").strip()[:400],
            "category": (p.category or "").strip()[:60],
            "meta": (p.meta or "").strip()[:80],
        }
        for p in body.programs
        if p.title and p.title.strip()
    ]  # explicit list wins, including an empty one (no demo rows)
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
    ]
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


# ---------------------------------------------------------------------------
# Client design requests — "build my website in design #37, #3 or #10"
# ---------------------------------------------------------------------------

DESIGN_REQUEST_STATUSES = ("submitted", "in_review", "building", "delivered", "declined", "cancelled")
DESIGN_REQUEST_OPEN = ("submitted", "in_review", "building")


class DesignRequestIn(BaseModel):
    """Client ask. `theme_refs` accepts "#37", "37" or a theme key, ranked."""

    theme_refs: List[str] = []
    category: Optional[str] = None
    note: Optional[str] = None
    phone: Optional[str] = None
    requested_domain: Optional[str] = None


class DesignRequestAdminIn(BaseModel):
    status: Optional[str] = None
    admin_note: Optional[str] = None
    admin_theme_key: Optional[str] = None


def _design_request_keys(row: WebsiteDesignRequest) -> List[str]:
    try:
        data = json.loads(row.theme_keys_json or "[]")
    except Exception:
        return []
    if not isinstance(data, list):
        return []
    return [str(k) for k in data if str(k or "").strip()]


def _valid_categories() -> set:
    try:
        return set(site_categories.CATEGORY_COPY.keys())
    except Exception:  # noqa: BLE001
        return set()


def _design_request_out(db: Session, row: WebsiteDesignRequest, school: Optional[School] = None) -> Dict[str, Any]:
    keys = _design_request_keys(row)
    designs = _theme_refs_payload(db, keys)
    timeline = [
        {"status": "submitted", "at": row.created_at.isoformat() if row.created_at else None},
    ]
    if row.responded_at:
        timeline.append({"status": "in_review", "at": row.responded_at.isoformat()})
    if row.status == "building":
        timeline.append({"status": "building", "at": (row.updated_at or row.responded_at).isoformat()
                         if (row.updated_at or row.responded_at) else None})
    if row.delivered_at:
        timeline.append({"status": "delivered", "at": row.delivered_at.isoformat()})
    return {
        "id": row.id,
        "school_id": row.school_id,
        "school_name": (getattr(school, "school_name", "") or "") if school else "",
        "category": row.category or "school",
        "designs": designs,
        "theme_keys": keys,
        "note": row.note or "",
        "phone": row.phone or "",
        "requested_domain": row.requested_domain or "",
        "status": row.status or "submitted",
        "is_open": (row.status or "submitted") in DESIGN_REQUEST_OPEN,
        "admin_theme_key": row.admin_theme_key or "",
        "admin_note": row.admin_note or "",
        "build_id": row.build_id,
        "timeline": timeline,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "responded_at": row.responded_at.isoformat() if row.responded_at else None,
        "delivered_at": row.delivered_at.isoformat() if row.delivered_at else None,
    }


@router.post("/website/requests", dependencies=[Depends(require_feature("website"))])
def create_design_request(
    body: DesignRequestIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_school_perm("website.request")),
):
    """Record the client's ranked design ask (one open request per tenant).

    A second ask before the team responds updates the open row instead of
    stacking a queue of duplicates — the client's latest preference wins, and we
    say so via `updated: true` so the UI can explain it.
    """
    current: School = actor["school"]
    themes = _resolve_theme_refs(db, body.theme_refs)
    keys = [t.theme_key for t in themes]
    allowed = set(_client_allowed_themes(db, current))
    blocked = [key for key in keys if allowed and key not in allowed]
    if blocked:
        raise HTTPException(
            status_code=403,
            detail="That design is not included in your plan. Upgrade to request it.",
        )
    if (body.requested_domain or "").strip():
        snap = _P.quota_snapshot(db, current.id, "custom_domain", used=_tenant_domain_used(db, current.id))
        if not snap.get("allowed"):
            raise _P.entitlement_error(
                "Custom domains are not included in your plan. Upgrade to request one.",
                missing=["custom_domains"],
            )

    category = (body.category or getattr(current, "business_category", "") or "school").strip().lower()
    valid = _valid_categories()
    if valid and category not in valid:
        raise HTTPException(status_code=400, detail="Choose a valid business category for this request.")

    existing = (
        db.query(WebsiteDesignRequest)
        .filter(
            WebsiteDesignRequest.school_id == current.id,
            WebsiteDesignRequest.status.in_(DESIGN_REQUEST_OPEN),
        )
        .order_by(WebsiteDesignRequest.id.desc())
        .first()
    )
    now = datetime.now(timezone.utc)
    if existing:
        row = existing
        row.theme_keys_json = json.dumps(keys, ensure_ascii=False)
        row.category = category
        row.note = (body.note or "").strip()[:2000]
        row.phone = (body.phone or "").strip()[:40]
        row.requested_domain = _clean_domain(body.requested_domain) if body.requested_domain else row.requested_domain
        row.status = "submitted"
        row.responded_at = None
        row.updated_at = now
        updated = True
    else:
        row = WebsiteDesignRequest(
            school_id=current.id,
            requested_by_user_id=getattr(actor.get("user"), "id", None),
            category=category,
            theme_keys_json=json.dumps(keys, ensure_ascii=False),
            note=(body.note or "").strip()[:2000],
            phone=(body.phone or "").strip()[:40],
            requested_domain=_clean_domain(body.requested_domain) if body.requested_domain else "",
            status="submitted",
        )
        db.add(row)
        updated = False

    # Mirror the first choice onto the site so the admin pane already shows the
    # intended design, and raise the "request pending" flag (never downgrade a
    # published site back to "requested"). A brand-new tenant has no site row
    # yet, so create the shell here — the team's build fills it in.
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if site is None:
        brand = (current.school_name or "").strip()
        if brand:
            site = SchoolWebsite(
                school_id=current.id,
                slug=_unique_slug(db, brand, current.id),
                brand_name=brand,
                is_published=False,
                theme_color=keys[0] if keys else "royal",
                request_status="requested",
            )
            db.add(site)
    if site is not None:
        site.requested_theme = keys[0] if keys else site.requested_theme
        if not site.is_published:
            site.request_status = "requested"
        if row.requested_domain:
            site.requested_domain = row.requested_domain
    db.commit()
    db.refresh(row)

    write_audit(
        db,
        "website.request.updated" if updated else "website.request.created",
        school_id=current.id,
        actor_user_id=getattr(actor.get("user"), "id", None),
        target=f"design_request:{row.id}",
        ip=_client_ip(request),
        meta={"designs": keys, "category": category},
    )
    try:
        from app.core.jobs import send_platform_alert

        send_platform_alert(
            "website_request",
            {
                "school_name": current.school_name or "",
                "school_id": current.id,
                "request_id": row.id,
                "designs": ", ".join(f"#{t.theme_no}" for t in themes),
                "category": category,
                "email": getattr(current, "email", "") or "",
                "phone": row.phone or getattr(current, "phone", "") or "",
            },
        )
    except Exception as exc:  # noqa: BLE001 - alerting must never fail the request
        logger.warning("website_request alert failed: %s", exc)

    return {
        "updated": updated,
        "message": "Your design request was updated." if updated else "Design request sent to the team.",
        "request": _design_request_out(db, row, current),
    }


@router.get("/website/requests/mine", dependencies=[Depends(require_feature("website"))])
def list_my_design_requests(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """The tenant's own request history, newest first. Never leaks other tenants."""
    seed_website_themes(db)
    rows = (
        db.query(WebsiteDesignRequest)
        .filter(WebsiteDesignRequest.school_id == current.id)
        .order_by(WebsiteDesignRequest.created_at.desc(), WebsiteDesignRequest.id.desc())
        .limit(20)
        .all()
    )
    out = [_design_request_out(db, r, current) for r in rows]
    active = next((r for r in out if r["is_open"]), None)
    return {"active": active, "requests": out}


@router.delete("/website/requests/{request_id}", dependencies=[Depends(require_feature("website"))])
def cancel_design_request(
    request_id: int,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_school_perm("website.request")),
):
    """Owner may withdraw an ask only while nobody has started on it."""
    current: School = actor["school"]
    row = (
        db.query(WebsiteDesignRequest)
        .filter(
            WebsiteDesignRequest.id == request_id,
            WebsiteDesignRequest.school_id == current.id,  # tenant guard
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Request not found.")
    if (row.status or "") != "submitted":
        raise HTTPException(
            status_code=400,
            detail="The team has already picked this request up, so it can no longer be cancelled.",
        )
    row.status = "cancelled"
    db.commit()
    write_audit(
        db,
        "website.request.cancelled",
        school_id=current.id,
        actor_user_id=getattr(actor.get("user"), "id", None),
        target=f"design_request:{row.id}",
        ip=_client_ip(request),
    )
    return {"message": "Request cancelled.", "request": _design_request_out(db, row, current)}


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
    current: School = Depends(require_school_perm_school("manage_website")),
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
        wanted = body.theme_color.strip().lower()
        current_theme = (site.theme_color or "").strip().lower()
        # Switching to a new theme must sit inside the tenant's plan allowance.
        if wanted != current_theme:
            if wanted not in _client_allowed_themes(db, current):
                tier = _plan_theme_tier(db, current)
                raise HTTPException(
                    status_code=403,
                    detail=(
                        f"The theme '{wanted}' is not included in your plan "
                        f"({tier.get('plan', {}).get('name', 'current plan')}). "
                        "Upgrade to unlock more themes."
                    ),
                )
            from app.core import plans as _P0

            ok_switch, reason_switch, _u0 = _P0.theme_can_be_edited(db, current.id, wanted)
            if not ok_switch:
                raise HTTPException(status_code=402, detail=reason_switch)
            _P0.record_theme_edit(db, current.id, wanted)
        site.theme_color = wanted
    if body.theme_controls is not None:
        from app.core import plans as _P

        next_controls = _clean_theme_controls(body.theme_controls)
        stored_controls = _clean_theme_controls(_json_safe(getattr(site, "theme_controls_json", "{}")))
        if next_controls != stored_controls:
            target_theme = (body.theme_color or site.theme_color or "").strip().lower()
            ok, reason, _usage = _P.theme_can_be_edited(db, current.id, target_theme, require_editor=True)
            if not ok:
                raise HTTPException(status_code=402, detail=reason)
            _P.record_theme_edit(db, current.id, target_theme)
        site.theme_controls_json = json.dumps(next_controls, ensure_ascii=False)
    if not site.is_published:
        site.request_status = "requested"

    db.commit()
    db.refresh(site)
    return {"message": "Website details updated.", "website": _site_out(site, current, db)}


class ThemeImagesUpdateIn(BaseModel):
    theme_images: Dict[str, str] = {}


@router.put("/website/me/images", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("site_editor"))])
def update_my_school_theme_images(
    body: ThemeImagesUpdateIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_website")),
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


@router.put("/website/me/gallery", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("site_editor"))])
def update_my_school_gallery(
    body: GalleryPhotosIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_website")),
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


@router.put("/website/me/videos", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("site_editor"))])
def update_my_school_videos(
    body: GalleryVideosIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_website")),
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
    current: School = Depends(require_school_perm_school("manage_website")),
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
        "category": (school.business_category or "school"),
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


def _is_placeholder_principal(principal: str, school_name: str = "") -> bool:
    """True for seed junk like `<school> Admin` or a bare "admin"/"School Admin".

    A real principal name is a person; anything that is just the school name plus
    a role word is a placeholder the seeder wrote, not data the client entered.
    """
    value = str(principal or "").strip()
    if not value:
        return False
    low = value.lower()
    if low in {"admin", "school admin", "administrator", "principal", "owner", "test"}:
        return True
    school = str(school_name or "").strip().lower()
    if school:
        stripped = low.replace(school, "").strip(" :-–|,")
        if stripped in {"admin", "administrator", "owner", "principal", ""}:
            return True
    # "<something> admin" with no second name (e.g. "G.D National School Admin").
    return bool(re.fullmatch(r"[^,]{0,80}\badmin\b", low))


def _account_prefill(school: School, site: Optional[SchoolWebsite]) -> Dict[str, str]:
    """Registration data a client already entered — reused to prefill the AI builder."""
    name = ((site.brand_name if site and site.brand_name else school.school_name) or "").strip()
    principal = (school.principal_name or "").strip()
    if _is_placeholder_principal(principal, name):
        # The seeder wrote "<school> Admin" into `principal_name`. Showing that as
        # the site's leader is worse than showing nothing, so drop it here and let
        # the category's real leader profile be used.
        principal = ""
    return {
        "category": (school.business_category or "school"),
        "school_name": name,
        "principal_name": principal,
        "email": ((site.email if site and site.email else school.email) or "").strip(),
        "phone": ((site.phone if site and site.phone else school.phone) or "").strip(),
        "city": ((site.city if site and site.city else school.city) or "").strip(),
        "board": ((site.board if site and site.board else school.board) or "").strip(),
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


def _apply_ai_content(
    site: SchoolWebsite,
    data: Dict[str, Any],
    brief: Dict[str, Any],
    db: Optional[Session] = None,
) -> None:
    def pick(key: str, current: str = "") -> str:
        val = str(data.get(key, "") or "").strip()
        return val[:600] if val else current

    school_name = str(brief.get("school_name") or site.brand_name or "").strip()
    category = str(brief.get("category") or "school").strip().lower()
    # An unknown (DB-added) vertical must never inherit school copy. Use the
    # generic business shape instead, and only borrow category copy when it exists.
    cat_copy = site_categories.CATEGORY_COPY.get(category) or {}
    leader = site_categories.LEADER_COPY.get(category) or {}
    is_edu = category in ("school", "coaching", "university")
    if not is_edu:
        site.board = ""
    site.tagline = pick("tagline", site.tagline or cat_copy.get("tagline") or "")
    site.hero_title = pick("hero_title", site.hero_title or cat_copy.get("hero_title") or f"Welcome to {school_name}")
    site.hero_subtitle = pick("hero_subtitle", site.hero_subtitle or cat_copy.get("hero_subtitle") or "")
    site.board = pick("board", (site.board if is_edu else "") or "")
    # A gym/tax/local site quotes services and hours, not a class range.
    site.classes_offered = pick(
        "classes_offered", (site.classes_offered if is_edu else "") or ""
    )
    site.admission_notice = pick("admission_notice", site.admission_notice or "")
    site.admission_fee_note = pick("admission_fee_note", site.admission_fee_note or "")
    site.about_title = pick("about_title", site.about_title or cat_copy.get("about_title") or f"About {school_name}")
    site.about_description = pick("about_description", site.about_description or cat_copy.get("about") or "")
    site.principal_message = pick("principal_message", site.principal_message or leader.get("message") or "")
    site.leader_name = pick("leader_name", getattr(site, "leader_name", "") or brief.get("principal_name", "") or "")
    site.leader_designation = pick(
        "leader_designation",
        getattr(site, "leader_designation", "") or leader.get("designation") or "",
    )
    site.leader_experience = pick("leader_experience", getattr(site, "leader_experience", "") or "")
    site.leader_quote = pick("leader_quote", getattr(site, "leader_quote", "") or "")[:300]
    site.years_excellence = pick("years_excellence", site.years_excellence or "")
    site.transport_note = pick("transport_note", site.transport_note or "")
    # Review section wording follows the vertical ("Patients" for a hospital)
    # unless the client already set their own.
    review_wording = str(site_categories.REVIEW_LABELS.get(category) or "").strip()
    if review_wording and not (getattr(site, "review_label", "") or "").strip():
        site.review_label = review_wording[:60]

    programs = _clean_ai_list(data.get("programs"), ["title", "description", "category", "meta"], 12)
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
    # A generated design must be one the plan actually unlocks — the legacy four
    # keys are no longer the whole catalogue.
    allowed_theme_keys = {
        str(t).strip().lower() for t in (brief.get("allowed_themes") or []) if str(t).strip()
    }
    if not allowed_theme_keys:
        try:
            allowed_theme_keys = {str(k).lower() for k in _theme_keys(db)} if db is not None else set(AI_THEME_IDS)
        except Exception:  # noqa: BLE001
            allowed_theme_keys = set(AI_THEME_IDS)
    if suggested_theme in allowed_theme_keys and not str(brief.get("theme") or "").strip():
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
    build = _guard_generation(db, current, conf)
    _spend_plan_ai_build(db, current)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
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
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc)[:400])

    _apply_ai_content(site, data, brief, db)
    build.generations_used = int(build.generations_used or 0) + 1
    build.total_generations = int(build.total_generations or 0) + 1
    build.usage_date = _utc_day()
    build.status = "draft"
    build.last_generated_at = datetime.now(timezone.utc)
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


def _set_website_module_flag(db: Session, key: str, value: Any) -> None:
    """Merge one key into the Website module's config_json (keeps other flags)."""
    from app.api.v1.features import _module_config

    module = db.query(FeatureModule).filter(FeatureModule.module_key == "website").first()
    if not module:
        return
    config = _module_config(module)
    config[key] = value
    module.config_json = json.dumps(config, ensure_ascii=False)


def _allowed_themes(cfg: Optional[Dict[str, Any]], db: Optional[Session] = None) -> List[str]:
    """Active themes from the registry, narrowed by Super Admin module settings."""
    registry = _theme_keys(db) if db is not None else list(AI_THEME_ORDER)
    raw = (cfg or {}).get("themes")
    if not isinstance(raw, list) or not raw:
        return registry or list(AI_THEME_ORDER)
    picked = {str(x).strip().lower() for x in raw}
    allowed = [t for t in registry if t in picked]
    return allowed or registry or list(AI_THEME_ORDER)


def _plan_theme_tier(db: Session, school: School, category: str = "") -> Dict[str, Any]:
    """The plan's theme allowance for one tenant (catalogue order, capped)."""
    from app.core import plans as P

    rows = (
        db.query(WebsiteTheme)
        .filter(WebsiteTheme.is_active.is_(True))
        .order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc())
        .all()
    )
    category = (category or getattr(school, "business_category", "") or "school").strip().lower()
    keys = P.allowed_theme_keys(db, school.id, category, rows)
    limits, plan_meta = P.resolve_limits(db, school.id)
    return {
        "keys": keys,
        "limit": int(limits.get("themes_available") or 0),
        "plan": plan_meta,
        "category": category,
    }


def _client_allowed_themes(db: Session, school: School, category: str = "") -> List[str]:
    """Intersection of Super Admin module allowlist and the tenant's plan.

    `category` lets the AI studio gate against the vertical the client picked in
    this build, instead of only the stored one — a design the plan locks must
    never be generated or published.
    """
    platform = _allowed_themes(_website_module_cfg(db), db)
    tier = _plan_theme_tier(db, school, category).get("keys") or []
    if not tier:
        return platform
    picked = [key for key in platform if key in set(tier)]
    return picked or tier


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
# Owner previews live inside the client dashboard, not a one-off admin link, so
# the token must outlast a long editing session.
OWNER_PREVIEW_TOKEN_TTL = 86400
# Seeded placeholder labels (`Theme 1` … `Theme 4`) that must never outrank a named
# design for the client's own industry. Also drives the one-time rename in
# `seed_website_themes`; an admin-set label never matches this pattern.
_LEGACY_THEME_LABEL = re.compile(r"^Theme\s*\d+$", re.IGNORECASE)
# The four generic layout rows shipped with every tenant (emerald/crimson/royal/
# indigo). Named industry designs must be recommended before these.
_GENERIC_LAYOUT_KEYS = frozenset({"emerald", "crimson", "royal", "indigo"})


def _plan_ai_gate(db: Session, school: School) -> None:
    """Plan-level AI quota (per month) — 402 before any provider call is made.

    The daily provider limit above is a safety valve; this is the commercial
    limit the client actually pays for, so it must block first and speak the
    language of an upgrade, not a rate limit.
    """
    from app.core import plans as _P

    snap = _P.quota_snapshot(db, school.id, "ai_build")
    if not snap["assigned"]:
        raise HTTPException(
            status_code=402,
            detail={"code": "entitlement", "message": "No plan is assigned to this account. Ask the platform team to assign a plan."},
        )
    if not snap["allowed"]:
        raise HTTPException(
            status_code=402,
            detail={
                "code": "entitlement",
                "message": f"Monthly AI build limit reached ({snap['used']}/{snap['limit']}). Upgrade your plan for more builds.",
                "limit": snap["limit"],
                "used": snap["used"],
            },
        )


def _spend_plan_ai_build(db: Session, school: School, *, block: bool = True) -> None:
    """Record one consumed AI build against this month's plan quota.

    `block=False` is used by operator (Super Admin) builds: usage is still metered
    so the plan dashboard stays truthful, but a missing or spent plan never
    rejects work the platform team itself initiated.
    """
    from app.core import plans as _P

    try:
        _P.consume(db, school.id, "ai_build", block=block)
    except HTTPException:
        raise
    except Exception:  # metering must never lose a generated draft
        db.rollback()


def _refund_plan_ai_build(db: Session, school: School) -> None:
    """Give the monthly AI build back when the provider call failed.

    The quota was charged before the network call so the gate could speak first;
    a 502 from the provider must not cost the client one of their paid builds.
    """
    from app.core import plans as _P

    try:
        db.flush()
        _P.release_ai_build(db, school.id)
        db.commit()
    except Exception:  # noqa: BLE001 - a refund failure must not mask the 502
        db.rollback()


def _guard_generation(
    db: Session,
    current: School,
    conf: Optional[AiProviderConfig],
    *,
    enforce_plan: bool = True,
) -> AiWebsiteBuild:
    """Shared lock + daily-quota guard for every AI generation route.

    `enforce_plan=False` is used by the Super Admin console: the platform team
    may build on behalf of a tenant that has no plan (or a spent one) — the
    commercial quota is what the *client* pays for, not what the operator may do.
    The monthly meter is still incremented so plan usage stays truthful.
    """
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
    if enforce_plan:
        _plan_ai_gate(db, current)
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
    from app.core.secrets_store import active_secret

    return active_secret("token_signing").encode()


def _make_preview_token(school_id: int, ttl: int = PREVIEW_TOKEN_TTL) -> str:
    exp = int(time.time()) + ttl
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
        from app.core.secrets_store import verification_secrets

        valid = False
        for secret in verification_secrets("token_signing"):
            expected = hmac.new(secret.encode(), body.encode(), hashlib.sha256).hexdigest()[:32]
            if hmac.compare_digest(sig, expected):
                valid = True
                break
        if not valid:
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

    # The draft may target a different vertical than the stored account (the
    # studio's industry pick). Wording follows the draft; the URL never does.
    if preview.get("category"):
        out["category"] = preview["category"]

    out["brand_name"] = preview.get("brand_name") or out.get("brand_name")
    out["tagline"] = preview.get("tagline") or out.get("tagline")
    out["hero_title"] = preview.get("hero_title") or out.get("hero_title")
    out["hero_subtitle"] = preview.get("hero_subtitle") or out.get("hero_subtitle")
    out["board"] = preview.get("board") or out.get("board")
    out["theme_color"] = preview.get("theme") or out.get("theme_color")
    out["theme_layout"] = preview.get("theme_layout") or out.get("theme_layout")
    # The applied design spec must reach the preview, otherwise the renderer
    # falls back to a hardcoded school theme (DisEdge) and prints "Apply for
    # 2026–27" on a cafe draft. Same source the live payload uses.
    if isinstance(preview.get("theme_design"), dict) and preview["theme_design"]:
        out["theme_design"] = preview["theme_design"]
    out["theme_swatch"] = preview.get("theme_swatch") or out.get("theme_swatch")
    out["theme_accent"] = preview.get("theme_accent") or out.get("theme_accent")
    out["theme_label"] = preview.get("theme_label") or out.get("theme_label")
    out["about_title"] = about.get("title") or out.get("about_title")
    out["about_description"] = about.get("description") or out.get("about_description")
    out["principal_message"] = about.get("principal_message") or out.get("principal_message")
    out["leader_name"] = about.get("leader_name") or out.get("leader_name")
    out["leader_designation"] = about.get("leader_designation") or out.get("leader_designation")
    out["leader_photo_url"] = about.get("leader_photo_url") or out.get("leader_photo_url")
    out["leader_experience"] = about.get("leader_experience") or out.get("leader_experience")
    out["leader_quote"] = about.get("leader_quote") or out.get("leader_quote")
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
    # A non-education draft must not inherit the tenant's stored school metadata
    # (the live site keeps it; only this read-only preview blanks it).
    if str(out.get("category") or "school") not in ("school", "coaching", "university"):
        out["board"] = ""
        out["classes_offered"] = ""
        # No academic session / admission call to action on a shop or clinic.
        out["admission_session"] = ""
        out["admission_fee_note"] = ""
        out["admission_notice"] = admissions.get("admission_notice") or ""
        notices = out.get("notices")
        if isinstance(notices, list):
            out["notices"] = [
                n
                for n in notices
                if "admission" not in str((n or {}).get("title") or (n or {}).get("body") or "").lower()
            ]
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
    # Navbar/footer come from the vertical this build targets (or the theme it
    # applied), never a hardcoded school menu — a gym draft must not preview
    # "Academics / Admissions".
    category_key = str(
        brief.get("category") or (getattr(school, "business_category", "") if school else "") or "school"
    ).strip().lower()
    is_edu_key = category_key in ("school", "coaching", "university")
    cat_copy = site_categories.CATEGORY_COPY.get(category_key) or {}
    nav = [
        str(x)
        for x in (
            cat_copy.get("nav")
            or ["Home", "About", "Services", "Gallery", "Contact"]
        )
    ][:8]
    if theme_row is not None:
        theme_nav = (_safe_json_obj(theme_row.content_json) or {}).get("nav")
        if isinstance(theme_nav, list) and theme_nav:
            nav = [str(x) for x in theme_nav][:8]

    return {
        "brand_name": brand,
        "category": category_key,
        "tagline": pick("tagline", site.tagline if site else ""),
        "hero_title": pick("hero_title", site.hero_title if site else ""),
        "hero_subtitle": pick("hero_subtitle", site.hero_subtitle if site else ""),
        "board": pick(
            "board",
            (site.board if site and is_edu_key else "") or (name_board(school) if is_edu_key else ""),
        ),
        "theme": theme,
        "theme_layout": (theme_row.layout if theme_row else "") or (theme if theme in THEME_LAYOUTS else "emerald"),
        "theme_design": (_safe_json_obj(theme_row.layout_spec_json) if theme_row is not None else {}) or {},
        "theme_swatch": (theme_row.swatch if theme_row else "") or "",
        "theme_accent": (theme_row.accent if theme_row else "") or "",
        "theme_label": (theme_row.label if theme_row else "") or "",
        "header": {
            "brand": brand,
            "nav": nav,
        },
        "about": {
            "title": pick("about_title", site.about_title if site else ""),
            "description": pick("about_description", site.about_description if site else ""),
            "principal_message": pick("principal_message", site.principal_message if site else ""),
            "leader_name": pick("leader_name", getattr(site, "leader_name", "") if site else ""),
            "leader_designation": pick(
                "leader_designation", getattr(site, "leader_designation", "") if site else ""
            ),
            "leader_photo_url": getattr(site, "leader_photo_url", "") if site else "",
            "leader_experience": pick(
                "leader_experience", getattr(site, "leader_experience", "") if site else ""
            ),
            "leader_quote": pick("leader_quote", getattr(site, "leader_quote", "") if site else ""),
            "years_excellence": pick("years_excellence", site.years_excellence if site else ""),
        },
        "academics": {
            "classes_offered": pick("classes_offered", site.classes_offered if site else ""),
            "programs": programs[:8],
        },
        "admissions": {
            "admission_notice": pick(
                "admission_notice", (site.admission_notice if site and is_edu_key else "")
            ),
            "admission_fee_note": pick(
                "admission_fee_note", (site.admission_fee_note if site and is_edu_key else "")
            ),
            "session": ((site.admission_session if site else "") or current_session()) if is_edu_key else "",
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
                "school_hours",
                (site.school_hours if site else "")
                or ("Mon – Sat · 8:00 AM – 2:30 PM" if is_edu_key else "Mon – Sat · 9:00 AM – 7:00 PM"),
            ),
            "transport_note": pick("transport_note", site.transport_note if site else ""),
        },
        "footer": {
            "brand": brand,
            "note": pick("footer_note", f"{brand} · {cat_copy.get('footer_note') or 'Get in touch with our team.'}"),
            "links": nav[:6],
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
    # A draft is not enough: `rewrite-section` also needs the `ai_studio`
    # entitlement, so the studio must not advertise an edit it cannot perform.
    rewrite_entitled = True
    if db is not None and school is not None and (getattr(school, "role", "") or "") != "super_admin":
        try:
            _limits, _meta = _P.resolve_limits(db, int(school.id))
            rewrite_entitled = bool(_meta.get("assigned", True)) and bool(_limits.get("ai_studio"))
        except Exception:  # noqa: BLE001 - entitlement lookups must never break state
            rewrite_entitled = False
    # The commercial meter is a different quota from `daily_limit`: the plan is
    # what actually blocks a build (`_plan_ai_gate`), so the UI must be told about
    # it. Reporting only the daily safety valve is how "50 left" and "limit
    # reached" ended up on screen together.
    plan_quota: Dict[str, Any] = {
        "assigned": True,
        "allowed": True,
        "used": 0,
        "limit": 0,
        "unlimited": False,
        "name": "",
    }
    if db is not None and school is not None and (getattr(school, "role", "") or "") != "super_admin":
        try:
            snap = _P.quota_snapshot(db, int(school.id), "ai_build")
            plan_quota = {
                "assigned": bool(snap.get("assigned", True)),
                "allowed": bool(snap.get("allowed", True)),
                "used": int(snap.get("used") or 0),
                "limit": int(snap.get("limit") or 0),
                "unlimited": bool(snap.get("unlimited")),
                "name": str(snap.get("plan") or ""),
            }
        except Exception:  # noqa: BLE001 - never break the studio on a billing read
            pass
    daily_left = max(0, limit - used)
    can_generate = enabled and not locked and daily_left > 0 and plan_quota["allowed"]
    # One field, one sentence: the UI shows the first missing precondition instead
    # of guessing from four booleans (and inventing a quota it does not have).
    if not enabled:
        blocked_reason = "disabled"
    elif locked:
        blocked_reason = "locked"
    elif not plan_quota["assigned"]:
        blocked_reason = "no_plan"
    elif not plan_quota["allowed"]:
        blocked_reason = "plan_limit"
    elif daily_left <= 0:
        blocked_reason = "daily"
    else:
        blocked_reason = ""
    return {
        "enabled": enabled,
        "ai_lock": platform_ai_lock,
        "lock_after_publish": _lock_after_publish(cfg),
        "themes": _allowed_themes(cfg, db),
        "configured": bool(conf and conf.api_key),
        "provider_active": bool(conf.is_active) if conf else False,
        "daily_limit": limit,
        "used_today": used,
        "remaining": daily_left,
        "plan": plan_quota,
        "blocked_reason": blocked_reason,
        "is_locked": locked,
        "locked_by": (build.locked_by if build else "") or "",
        "unlock_requested_at": (
            build.unlock_requested_at.isoformat()
            if build and build.unlock_requested_at
            else None
        ),
        "unlock_request_note": (build.unlock_request_note if build else "") or "",
        "status": (build.status if build else "idle") or "idle",
        "can_generate": can_generate,
        "completeness": completeness,
        "missing": missing,
        "can_rewrite": enabled and not locked and has_draft and rewrite_entitled,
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
        "site_path": _public_site_path(getattr(school, "business_category", ""), site.slug) if site and site.slug else "",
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


class AiBuilderRecommendIn(BaseModel):
    description: Optional[str] = ""
    category: Optional[str] = ""


@router.post("/website/ai/builder/recommend", dependencies=[Depends(require_feature("website"))])
def client_ai_builder_recommend(
    body: AiBuilderRecommendIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Industry guess + the designs this tenant can actually publish.

    Deliberately AI-free: it powers the studio's empty state, so it must answer
    instantly and must not spend a generation (or fail when the provider is
    misconfigured). The category is a hint for the generated copy only — the
    stored `business_category` (and therefore the public URL) is never changed.
    """
    from app.core import category_detect

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    prefill = _account_prefill(current, site)
    known = category_detect.category_choices(db)
    known_keys = [c["key"] for c in known]

    stored = category_detect.valid_category(
        getattr(current, "business_category", "") or "school",
        "school",
        allowed=known_keys,
    )

    asked = str(body.category or "").strip().lower()
    if asked and asked in known_keys:
        detected = {
            "key": asked,
            "label": category_detect.label_for(asked, db),
            "confidence": 1.0,
            "alternatives": [],
            "confident": True,
            "evidence": [],
            "picked": True,
        }
    else:
        # What the client typed is the signal. Only fall back to the profile when
        # they have typed nothing yet (prefill keywords must not outvote them).
        typed = str(body.description or "").strip()
        described = typed or " ".join(
            part
            for part in (
                str(prefill.get("school_name") or ""),
                str(prefill.get("classes") or ""),
            )
            if str(part or "").strip()
        )
        # Never let a stale stored category masquerade as a detection: a tenant
        # with no description yet is told plainly that nothing is known.
        detected = category_detect.detect_category(
            described, current=stored if described else "", db=db
        )
        detected["picked"] = False

    category = detected["key"] or stored
    allowed = _client_allowed_themes(db, current, category)
    rows = (
        db.query(WebsiteTheme)
        .filter(WebsiteTheme.is_active.is_(True))
        .order_by(WebsiteTheme.sort_order.asc(), WebsiteTheme.id.asc())
        .all()
    )
    by_cat = [
        row
        for row in rows
        if str(getattr(row, "category", "") or "").strip().lower() == category
    ]
    allowed_set = set(allowed or [])

    def _legacy(row) -> bool:
        # The four seeded layout rows used to be called "Theme 1..4" and now carry
        # names like "Emerald Classic". They key off a generic layout, so a named
        # design for the client's own industry must still be offered first.
        return (
            str(getattr(row, "theme_key", "") or "") in _GENERIC_LAYOUT_KEYS
            or bool(_LEGACY_THEME_LABEL.match(str(getattr(row, "label", "") or "")))
        )

    # Named designs for this vertical first, then the generic layout rows.
    by_cat.sort(key=lambda r: (_legacy(r), int(getattr(r, "sort_order", 0) or 0)))
    cat_unlocked = [row for row in by_cat if row.theme_key in allowed_set]
    cat_locked = [row for row in by_cat if row.theme_key not in allowed_set]
    other_unlocked = [row for row in rows if row.theme_key in allowed_set and row not in by_cat]
    # Never offer three dead chips. This vertical's designs win when the plan
    # unlocks them; otherwise show what the client CAN publish and say so.
    fallback_designs = not cat_unlocked
    pool = cat_unlocked + other_unlocked + cat_locked + rows
    picked: List[Dict[str, Any]] = []
    seen = set()
    for row in pool:
        key = str(row.theme_key or "")
        if not key or key in seen:
            continue
        seen.add(key)
        picked.append(
            {
                "id": key,
                "key": key,
                "label": str(row.label or key),
                "tag": str(row.tag or ""),
                "hex": str(row.swatch or ""),
                "accent": str(row.accent or ""),
                "category": str(row.category or category),
                "locked": key not in allowed_set,
            }
        )
        if len(picked) >= 3:
            break

    blueprint = recommend_blueprint(category)
    # Suggested-first ordering for the picker: the detected vertical, then its
    # family (a school never has to scroll past Pharmacy to find Coaching), then
    # the rest of the catalogue. The public portfolio keeps catalogue order.
    from app.core.site_categories import category_group

    det_key = detected["key"] or stored
    det_group = category_group(det_key)
    categories_out = sorted(
        (
            {
                **c,
                "group": category_group(c["key"]),
                "detected": c["key"] == det_key,
                "suggested": c["key"] == det_key or category_group(c["key"]) == det_group,
            }
            for c in known
        ),
        key=lambda c: (
            0 if c["detected"] else 1 if c["suggested"] else 2,
            known_keys.index(c["key"]),
        ),
    )
    return {
        "detected": {
            **detected,
            "label": detected.get("label") or category_detect.label_for(category, db),
            "reason": str(blueprint.get("reason") or ""),
            "stored": stored,
            "stored_label": category_detect.label_for(stored, db),
            "fallback_designs": fallback_designs,
        },
        "categories": categories_out,
        "themes": picked,
        "prefill": prefill,
    }


@router.post("/website/ai/builder/generate", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_generate(
    body: AiBriefIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    build = _guard_generation(db, current, conf)
    _spend_plan_ai_build(db, current)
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
        _refund_plan_ai_build(db, current)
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
    # Category chosen (or detected) in the studio's empty state. It only steers
    # the copy/design of THIS build; the account's stored business category and
    # its public URL prefix are never rewritten from here.
    category: Optional[str] = ""
    # One-line differentiator the client picked or typed in the studio MCQ
    # ("board results", "same-day delivery"). Steers the hero + about promise.
    usp: Optional[str] = ""


class AiBuilderRewriteIn(BaseModel):
    section: str
    text: str
    tone: Optional[str] = ""


class AiBuilderDraftIn(BaseModel):
    brief: Optional[Dict[str, Any]] = None
    generated: Optional[Dict[str, Any]] = None
    # Partial draft update from the studio canvas: any subset of the generated
    # schema (`tagline`, `hero_title`, `programs`, `gallery`, `faqs`, `contact`,
    # `seo`, `theme`…). Used for progressive preview, canvas edits and design
    # swaps, so it must never charge the plan build quota.
    patch: Optional[Dict[str, Any]] = None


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


def _quick_site(db: Session, current: School, body: "AiBuilderQuickIn") -> SchoolWebsite:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if site:
        return site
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
    return site


def _quick_brief(
    current: School,
    site: SchoolWebsite,
    body: "AiBuilderQuickIn",
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    from app.core import category_detect

    brief = _brief_from_school(current, site)
    incoming = body.model_dump()
    provided = {k for k, v in incoming.items() if isinstance(v, str) and v.strip()}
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
        "usp",
    ):
        val = incoming.get(key)
        if isinstance(val, str) and val.strip():
            brief[key] = val.strip()
    # A category picked in the studio's empty state overrides the stored one for
    # this build only (the tenant's public URL prefix keeps its own category).
    known = [c["key"] for c in category_detect.category_choices(db)]
    picked = str(incoming.get("category") or "").strip().lower()
    if picked:
        brief["category"] = category_detect.valid_category(
            picked, brief.get("category") or "school", allowed=known
        )
    else:
        # No chip picked: read the one-liner instead of silently keeping the
        # signup category (a "restaurant in Indore" must not become a school).
        guess = category_detect.detect_category(
            str(body.one_liner or ""),
            current=str(brief.get("category") or "school"),
            db=db,
        )
        if guess.get("confident"):
            brief["category"] = guess["key"]
    brief = build_quick_prompt(body.one_liner or "", body.preset or "", brief)
    brief["language"] = (body.language or "English").strip() or "English"
    brief["tone"] = (body.tone or "warm").strip() or "warm"
    if not (brief.get("school_name") or "").strip():
        brief["school_name"] = current.school_name
    # School-only facts must not follow a gym / salon / law-firm build.
    if str(brief.get("category") or "school") not in ("school", "coaching", "university"):
        for key in ("board", "classes", "subjects", "principal_name"):
            brief.pop(key, None)
        brief["board"] = ""
        brief["classes"] = ""
        brief["subjects"] = ""
        brief["principal_name"] = ""
        # ...and neither must the stored site's academic tagline ("Inspiring
        # Excellence in Education"). Only a tagline typed for this build survives.
        if "tagline" not in provided:
            brief["tagline"] = ""
    return brief


def _pre_quick_theme(
    brief: Dict[str, Any], body: "AiBuilderQuickIn", site: Optional[SchoolWebsite], allowed: List[str]
) -> None:
    # The prompt must only ever offer designs this tenant can actually publish.
    brief["allowed_themes"] = list(allowed or [])
    picked_theme = str(brief.get("theme") or "").strip().lower()
    if bool(body.auto_theme):
        brief["theme"] = ""
    elif picked_theme not in allowed:
        brief["theme"] = allowed[0]
        if site:
            site.theme_color = allowed[0]


def _category_theme_pick(
    db: Session, allowed: List[str], category: str, seed: str
) -> str:
    """Deterministic industry design for a client when the AI only suggested a base layout."""
    cat = (category or "").strip().lower()
    if not cat:
        return ""
    picks: List[str] = []
    for key in allowed:
        row = _theme_by_key(db, key)
        if row is None:
            continue
        row_cat = str(getattr(row, "category", "") or "").strip().lower()
        if row_cat == cat:
            picks.append(key)
    if not picks:
        return ""
    score = sum((i + 1) * ord(ch) for i, ch in enumerate(str(seed or "")))
    return picks[score % len(picks)]


def _resolve_quick_theme(
    brief: Dict[str, Any],
    site: Optional[SchoolWebsite],
    data: Any,
    db: Session,
    allowed: List[str],
    category: str = "",
    auto: bool = False,
) -> str:
    resolved_theme = ""
    if isinstance(data, dict):
        resolved_theme = _normalize_theme(str(data.get("theme") or ""), db)
    if resolved_theme not in allowed:
        picked = str(brief.get("theme") or "").strip().lower()
        resolved_theme = picked if picked in allowed else ""
    if resolved_theme not in allowed:
        current_theme = (site.theme_color or "").strip().lower() if site else ""
        resolved_theme = current_theme if current_theme in allowed else allowed[0]
    # Auto mode: swap a bare base layout for a design made for this industry.
    if auto and resolved_theme in ("royal", "emerald", "crimson", "indigo"):
        better = _category_theme_pick(
            db, allowed, category, brief.get("school_name") or brief.get("brand_name") or ""
        )
        if better:
            resolved_theme = better
    brief["theme"] = resolved_theme
    if site:
        site.theme_color = resolved_theme
    return resolved_theme


def _brief_theme_keys(brief: Dict[str, Any]) -> Optional[List[str]]:
    """Allowed theme keys carried on the brief (None = legacy defaults)."""
    keys = [str(t).strip() for t in (brief.get("allowed_themes") or []) if str(t).strip()]
    return keys or None


def _store_quick_draft(
    db: Session,
    current: School,
    site: Optional[SchoolWebsite],
    build: "AiWebsiteBuild",
    brief: Dict[str, Any],
    data: Dict[str, Any],
    body: "AiBuilderQuickIn",
    resolved_theme: str,
) -> None:
    if isinstance(data, dict):
        data["theme"] = resolved_theme
        contact = data.get("contact")
        if not isinstance(contact, dict):
            contact = {}
            data["contact"] = contact
        for key in ("phone", "email", "address", "city"):
            if not str(contact.get(key) or "").strip():
                contact[key] = str(brief.get(key) or "").strip()
        if not str(data.get("tagline") or "").strip() and str(brief.get("tagline") or "").strip():
            data["tagline"] = str(brief["tagline"]).strip()
        data = normalize_site_content(data, brief, _brief_theme_keys(brief))
        data["theme"] = resolved_theme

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


def _seed_streaming_draft(
    db: Session,
    current: School,
    site: Optional[SchoolWebsite],
    build: "AiWebsiteBuild",
    brief: Dict[str, Any],
    allowed: List[str],
) -> None:
    """Publish an empty-but-valid draft so the canvas exists before the first token.

    The studio renders the public page with a preview token, and that overlay only
    applies to `status == "draft"`. Seeding here means the client watches their own
    site fill in as the model writes, instead of staring at a blank panel.
    """
    theme = str(brief.get("theme") or "").strip().lower()
    if theme not in allowed:
        theme = str((allowed or ["royal"])[0])
    brand = (
        str(brief.get("school_name") or brief.get("brand_name") or "").strip()
        or (site.brand_name if site else "")
        or current.school_name
    )
    seed = {
        "brand_name": brand,
        "tagline": str(brief.get("tagline") or "").strip(),
        "hero_title": "",
        "hero_subtitle": "",
        "board": str(brief.get("board") or "").strip(),
        "about_title": "",
        "about_description": "",
        "principal_message": "",
        "leader_name": str(brief.get("principal_name") or "").strip(),
        "admission_notice": "",
        "classes_offered": str(brief.get("classes") or "").strip(),
        "footer_note": "",
        "theme": theme,
        "seo": {"title": "", "description": ""},
        "highlights": [],
        "programs": [],
        "gallery": [],
        "faqs": [],
        "contact": {
            "phone": str(brief.get("phone") or "").strip(),
            "email": str(brief.get("email") or "").strip(),
            "address": str(brief.get("address") or "").strip(),
            "city": str(brief.get("city") or "").strip(),
        },
    }
    build.brief_json = json.dumps(brief, ensure_ascii=False)
    build.generated_json = json.dumps(seed, ensure_ascii=False)
    build.status = "draft"
    build.language = str(brief.get("language") or "English")[:20]
    build.tone = str(brief.get("tone") or "warm")[:20]


@router.post("/website/ai/builder/stream-generate", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_stream_generate(
    body: AiBuilderQuickIn,
    request: Request,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """SSE build: staged progress + fields as they are written, then the saved draft."""
    conf = _get_ai_config(db)
    build = _guard_generation(db, current, conf)
    _spend_plan_ai_build(db, current)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = _quick_site(db, current, body)
    brief = _quick_brief(current, site, body, db)
    # Gate on the vertical this build actually targets, not only the stored one:
    # the prompt must never offer a design the plan locks.
    allowed_themes = _client_allowed_themes(db, current, str(brief.get("category") or ""))
    _pre_quick_theme(brief, body, site, allowed_themes)
    # The canvas already shows the client's own page: seed the draft now so the
    # progressive field patches below have somewhere to land.
    _seed_streaming_draft(db, current, site, build, brief, allowed_themes)
    db.commit()
    site_id = site.id

    def _sse(payload: Dict[str, Any]) -> str:
        return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

    async def event_stream() -> AsyncIterator[str]:
        yield _sse({"event": "stage", "stage": "brief", "pct": 6, "label": "Reading your brief and business profile"})
        final: Optional[Dict[str, Any]] = None
        try:
            async for chunk in stream_site_content(api_key, base_url, model, brief):
                if chunk.get("event") == "done":
                    final = chunk.get("data") or {}
                else:
                    yield _sse(chunk)
            if not final:
                raise RuntimeError("The AI response was empty. Please retry.")
        except Exception as exc:  # noqa: BLE001
            # The monthly plan build was already charged (it had to be, to gate
            # before the call); a failed provider round-trip must not burn it.
            _refund_plan_ai_build(db, current)
            yield _sse({"event": "error", "message": str(exc)[:300]})
            return
        if await request.is_disconnected():
            _refund_plan_ai_build(db, current)
            return

        try:
            db_site = db.query(SchoolWebsite).filter(SchoolWebsite.id == site_id).first()
            resolved_theme = _resolve_quick_theme(
                brief,
                db_site,
                final,
                db,
                allowed_themes,
                category=str(brief.get("category") or getattr(current, "business_category", "") or ""),
                auto=bool(body.auto_theme),
            )
            _store_quick_draft(db, current, db_site, build, brief, final, body, resolved_theme)
            db.commit()
            db.refresh(build)
            yield _sse(
                {
                    "event": "done",
                    "data": final,
                    "state": _builder_state(
                        build, _get_ai_config(db), db_site, current, _website_module_cfg(db), db
                    ),
                }
            )
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            yield _sse({"event": "error", "message": f"Could not save the draft: {str(exc)[:240]}"})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


@router.post("/website/ai/builder/quick-generate", dependencies=[Depends(require_feature("website"))])
async def client_ai_builder_quick_generate(
    body: AiBuilderQuickIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    conf = _get_ai_config(db)
    build = _guard_generation(db, current, conf)
    _spend_plan_ai_build(db, current)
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
    brief["allowed_themes"] = list(allowed_themes or [])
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
        _refund_plan_ai_build(db, current)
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
        data = normalize_site_content(data, brief, _brief_theme_keys(brief))
        data["theme"] = resolved_theme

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


# Sections generated inside a nested block. Writing them at the top level makes
# `rewrite-section` look successful while the preview keeps the old copy.
_SECTION_PATHS = {
    "about_title": ("about", "title"),
    "about_description": ("about", "description"),
    "principal_message": ("about", "principal_message"),
    "leader_message": ("about", "leader_message"),
    "leader_quote": ("about", "leader_quote"),
    "admission_notice": ("admissions", "admission_notice"),
    "classes_offered": ("academics", "classes_offered"),
}


def _read_section(draft: dict, section: str) -> str:
    parent, key = _SECTION_PATHS.get(section, (None, section))
    if parent:
        block = draft.get(parent)
        if isinstance(block, dict) and str(block.get(key) or "").strip():
            return str(block.get(key) or "").strip()
    return str(draft.get(section, "") or "").strip()


def _write_section(draft: dict, section: str, value: str) -> None:
    parent, key = _SECTION_PATHS.get(section, (None, section))
    if parent:
        block = draft.get(parent)
        if not isinstance(block, dict):
            block = {}
            draft[parent] = block
        block[key] = value
    # Keep the flat mirror too: older preview paths and CSV exports read it.
    draft[section] = value


@router.post("/website/ai/builder/rewrite-section", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("ai_studio"))])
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

    current_text = (body.text or "").strip() or _read_section(draft, section)
    if not current_text:
        raise HTTPException(status_code=400, detail="Nothing to rewrite in this section yet.")

    _plan_ai_gate(db, current)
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

    _write_section(draft, section, rewritten)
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


_DRAFT_PATCH_STR_KEYS = {
    "tagline",
    "hero_title",
    "hero_subtitle",
    "brand_name",
    "board",
    "admission_notice",
    "classes_offered",
    "admission_fee_note",
    "about_title",
    "about_description",
    "principal_message",
    "leader_name",
    "leader_designation",
    "leader_experience",
    "leader_quote",
    "years_excellence",
    "transport_note",
    "school_hours",
    "footer_note",
    "review_label",
    "primary_cta",
    "secondary_cta",
}
_DRAFT_PATCH_LIST_KEYS = {"highlights", "programs", "gallery", "faqs"}
_DRAFT_PATCH_OBJ_KEYS = {"contact", "seo"}


def _merge_draft_patch(
    draft: Dict[str, Any],
    brief: Dict[str, Any],
    patch: Any,
    db: Optional[Session] = None,
) -> Dict[str, Any]:
    """Apply a partial studio edit to a generated draft, still sanitised.

    The canvas edits individual fields (a headline, one programme, the theme),
    so a patch must never blank the keys it did not mention — hence merge first,
    then run the same normaliser the generator uses.
    """
    merged = json.loads(json.dumps(draft or {})) if draft else {}
    if not isinstance(patch, dict):
        return merged
    for key in _DRAFT_PATCH_STR_KEYS:
        if key in patch and isinstance(patch[key], (str, int, float)):
            merged[key] = str(patch[key])[:4000]
    for key in _DRAFT_PATCH_LIST_KEYS:
        if key in patch and isinstance(patch[key], list):
            merged[key] = patch[key][:16]
    for key in _DRAFT_PATCH_OBJ_KEYS:
        if key in patch and isinstance(patch[key], dict):
            current = merged.get(key) if isinstance(merged.get(key), dict) else {}
            merged[key] = {
                **current,
                **{k: str(v)[:400] for k, v in patch[key].items() if isinstance(v, str)},
            }

    # normalize() blanks a contact detail when the brief has none; an edit on the
    # canvas must not silently erase a phone number the client already typed.
    # Copy first: normalize() mutates the nested dict in place.
    before = merged.get("contact") if isinstance(merged.get("contact"), dict) else {}
    before = json.loads(json.dumps(before)) if before else {}
    cleaned = normalize_site_content(merged, brief, _brief_theme_keys(brief))
    after = cleaned.get("contact") if isinstance(cleaned.get("contact"), dict) else {}
    for key, val in before.items():
        if str(val or "").strip() and not str(after.get(key) or "").strip():
            after[key] = str(val)[:200]
    cleaned["contact"] = after

    # A design swap stores any catalog theme, not only the four legacy layouts.
    theme = str(patch.get("theme") or "").strip()
    if theme:
        cleaned["theme"] = _normalize_theme(theme, db) if db is not None else theme
    elif not str(cleaned.get("theme") or "").strip() and str(draft.get("theme") or "").strip():
        # normalize() dropped a theme it did not recognise — keep the draft's own.
        cleaned["theme"] = str(draft["theme"]).strip()
    return cleaned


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

    # Partial edit from the studio canvas (progressive preview, inline edit or a
    # design swap). Never charges the plan build quota — no AI call is made.
    if isinstance(body.patch, dict) and body.patch:
        draft_now = _dict_from_json(build.generated_json)
        if not draft_now:
            raise HTTPException(status_code=400, detail="Generate the website with AI before editing it.")
        brief_now = _dict_from_json(build.brief_json)
        build.generated_json = json.dumps(
            _merge_draft_patch(draft_now, brief_now, body.patch, db), ensure_ascii=False
        )
        build.status = "draft"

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
    path = _public_site_path(getattr(current, "business_category", ""), site.slug)
    return {
        "token": token,
        "expires_in": PREVIEW_TOKEN_TTL,
        "preview_path": path,
        "preview_url": f"{path}?preview_token={token}",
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

    _apply_ai_content(site, draft, brief, db)
    cfg = _website_module_cfg(db)
    theme_pick = str(body.theme or "").strip().lower()
    # Gate against the vertical this build targets, so a plan-locked design can
    # never be published just because the stored category had it unlocked.
    themes_allowed = _client_allowed_themes(db, current, str(brief.get("category") or ""))
    if not themes_allowed:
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
    platform_locked: Optional[bool] = None


@router.get("/website/admin/ai-builder")
def admin_ai_builder_overview(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    conf = _get_ai_config(db)
    cfg = _website_module_cfg(db)
    limit = _builder_limit(conf, cfg)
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
        try:
            from app.core import plans as _P

            plan_snap = _P.quota_snapshot(db, school.id, "ai_build")
        except Exception:  # noqa: BLE001 - billing state must not break the page
            plan_snap = {"assigned": True, "plan": "", "limit": 0, "used": 0}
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
                "plan_assigned": bool(plan_snap.get("assigned")),
                "plan_name": plan_snap.get("plan") or "",
                "plan_ai_limit": int(plan_snap.get("limit") or 0),
                "plan_ai_used": int(plan_snap.get("used") or 0),
            }
        )
    db.commit()
    return {
        "configured": bool(conf and conf.api_key),
        "provider_active": bool(conf.is_active) if conf else False,
        "enabled": _builder_enabled(conf),
        "builder_enabled": bool(getattr(conf, "builder_enabled", True)) if conf else True,
        "platform_locked": _ai_locked_by_platform(cfg),
        "daily_limit": limit,
        "schools": rows,
        "stats": {
            "total_schools": len(rows),
            "locked": sum(1 for r in rows if r["is_locked"]),
            "unlock_requests": sum(1 for r in rows if r.get("unlock_requested_at")),
            "submitted": sum(1 for r in rows if r["status"] == "submitted"),
            "used_today": sum(r["used_today"] for r in rows),
            "planless": sum(1 for r in rows if not r.get("plan_assigned")),
        },
    }


class PlanAiQuotaItemIn(BaseModel):
    code: str
    ai_generations_per_month: int


class PlanAiQuotasIn(BaseModel):
    plans: List[PlanAiQuotaItemIn]


def _ai_quota_bullet(quota: int) -> str:
    return _P.ai_quota_bullet(quota)


@router.get("/website/admin/ai-builder/plan-quotas")
def admin_ai_plan_quotas(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    from app.models.models import BillingPlan

    rows = db.query(BillingPlan).order_by(BillingPlan.sort_order.asc(), BillingPlan.id.asc()).all()
    plans = []
    for row in rows:
        try:
            limits = _P.normalize_limits(json.loads(row.limits_json or "{}"))
        except Exception:
            limits = _P.normalize_limits({})
        plans.append(
            {
                "code": row.code,
                "name": row.name,
                "price": round(float(row.price_minor or 0) / 100.0, 2),
                "custom_price": bool(row.custom_price),
                "ai_generations_per_month": int(limits.get("ai_generations_per_month") or 0),
            }
        )
    return {"plans": plans}


@router.put("/website/admin/ai-builder/plan-quotas")
def admin_ai_plan_quotas_update(
    body: PlanAiQuotasIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    from app.models.models import BillingPlan

    changed = []
    for item in body.plans:
        code = (item.code or "").strip().lower()
        if not code:
            continue
        row = db.query(BillingPlan).filter(BillingPlan.code == code).first()
        if not row:
            continue
        quota = max(0, min(int(item.ai_generations_per_month or 0), 10000))
        try:
            limits = _P.normalize_limits(json.loads(row.limits_json or "{}"))
        except Exception:
            limits = _P.normalize_limits({})
        previous = int(limits.get("ai_generations_per_month") or 0)
        if previous == quota:
            continue
        limits["ai_generations_per_month"] = quota
        row.limits_json = _P.dump_limits(limits)
        try:
            features = [str(x).strip() for x in json.loads(row.features_json or "[]") if str(x).strip()]
        except Exception:
            features = []
        features = _P.sync_ai_quota_bullet(features, quota, append=True)
        row.features_json = json.dumps(features, ensure_ascii=False)
        changed.append({"code": code, "previous": previous, "next": quota})
    if changed:
        write_audit(
            db,
            "ai.plan_quota.updated",
            actor_user_id=getattr(actor.get("user"), "id", None),
            target="billing_plans",
            meta={"plans": changed},
        )
        db.commit()
    return {"message": "Plan AI quotas updated.", "changed": changed}


@router.put("/website/admin/ai-builder/settings")
def admin_ai_builder_settings(
    body: AiBuilderSettingsIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    if body.platform_locked is not None:
        # Platform-wide kill switch lives in the Website module config, which is
        # what every generation route (client and admin) already reads.
        _set_website_module_flag(db, "ai_lock", bool(body.platform_locked))
    db.commit()
    db.refresh(conf)
    cfg = _website_module_cfg(db)
    return {
        "message": "AI builder settings updated.",
        "enabled": _builder_enabled(conf),
        "builder_enabled": bool(getattr(conf, "builder_enabled", True)),
        "platform_locked": _ai_locked_by_platform(cfg),
        "daily_limit": _builder_limit(conf, cfg),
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
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    # Unlocking the builder also clears this month's plan meter, otherwise the
    # 402 gate would still block the very generation the admin just unlocked.
    from app.core import plans as _P

    _P.reset_usage(db, school.id)
    db.commit()
    return {"message": f"AI builder unlocked for {school.school_name}. Daily & monthly quota reset.", "school_id": school.id}


@router.post("/website/admin/ai-builder/{school_id}/lock")
def admin_ai_builder_lock(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    from app.core import plans as _P

    _P.reset_usage(db, school.id)
    db.commit()
    return {"message": f"AI website draft cleared for {school.school_name}.", "school_id": school.id}


# ---- Super Admin: build a client website with the SAME 4-step AI builder ----

class AdminBuilderImagesIn(BaseModel):
    theme_images: Dict[str, str] = {}


def _admin_ensure_site(db: Session, school: School, theme: str = "royal") -> SchoolWebsite:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if site:
        return site
    # Same builder as signup: the site opens with the tenant's real brand, owner,
    # contact block and category copy instead of a bare royal-themed shell.
    site = build_website_for_school(db, school, theme_key=theme or "")
    if site.request_status in (None, "", "not_requested"):
        site.request_status = "in_progress"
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
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    school = _lock_target_school(db, school_id)
    site = _admin_ensure_site(db, school)
    site.theme_images_json = json.dumps(_clean_theme_images(body.theme_images), ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {"message": "Photos saved.", "website": _site_out(site, school, db)}


async def _run_admin_quick_build(
    db: Session,
    school: School,
    body: "AiBuilderQuickIn",
) -> Dict[str, Any]:
    """Operator build for one client, theme-aware (shared with the request queue).

    Kept out of the route so the design-request queue can "Build with #37" and
    get byte-identical behaviour to the client-control console.
    """
    conf = _get_ai_config(db)
    cfg = _website_module_cfg(db)
    try:
        build = _guard_generation(db, school, conf, enforce_plan=False)
    except HTTPException as exc:
        detail = str(getattr(exc, "detail", "") or "")
        if exc.status_code == 400 and "not available" in detail.lower():
            raise HTTPException(
                status_code=409,
                detail=(
                    "AI website generation is not configured yet. Add a provider key in "
                    "Super Admin -> AI Settings, then build this request again."
                ),
            )
        raise
    _spend_plan_ai_build(db, school, block=False)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = _admin_ensure_site(db, school, body.theme or "royal")
    brief = _quick_brief(school, site, body, db)
    if (brief.get("brand_name") or "").strip():
        site.brand_name = str(brief["brand_name"]).strip()[:180]

    allowed_themes = _client_allowed_themes(db, school, str(brief.get("category") or ""))
    if not allowed_themes:
        allowed_themes = _allowed_themes(cfg, db)
    requested_theme = str(body.theme or "").strip().lower()
    picked_theme = (
        requested_theme
        if requested_theme in allowed_themes
        else str(brief.get("theme") or "").strip().lower()
    )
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
    # An admin-chosen design always wins over the model's suggestion.
    if not bool(body.auto_theme) and picked_theme in allowed_themes:
        resolved_theme = picked_theme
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
        data = normalize_site_content(data, brief, _brief_theme_keys(brief))
        data["theme"] = resolved_theme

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


@router.post("/website/admin/clients/{school_id}/ai-builder/quick-generate")
async def admin_client_ai_builder_quick_generate(
    school_id: int,
    body: AiBuilderQuickIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    school = _lock_target_school(db, school_id)
    return await _run_admin_quick_build(db, school, body)


@router.post("/website/admin/clients/{school_id}/ai-builder/stream-generate")
async def admin_client_ai_builder_stream_generate(
    school_id: int,
    body: AiBuilderQuickIn,
    request: Request,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    """SSE build for the Super Admin client control — progress + fields live."""
    school = _lock_target_school(db, school_id)
    conf = _get_ai_config(db)
    cfg = _website_module_cfg(db)
    # Operator builds are metered but never blocked: the client's spent quota must
    # not stop the platform team from previewing a design for them.
    build = _guard_generation(db, school, conf, enforce_plan=False)
    _spend_plan_ai_build(db, school, block=False)
    api_key, base_url, model = _resolve_ai_call(conf)

    site = _admin_ensure_site(db, school, body.theme or "royal")
    # Same brief builder as the client studio, so the Super Admin build obeys the
    # picked vertical (and never ships "Board: CBSE" to a gym).
    brief = _quick_brief(school, site, body, db)
    if (brief.get("brand_name") or "").strip():
        site.brand_name = str(brief["brand_name"]).strip()[:180]

    allowed_themes = _client_allowed_themes(db, school, str(brief.get("category") or ""))
    if not allowed_themes:
        allowed_themes = _allowed_themes(cfg, db)
    requested_theme = str(body.theme or "").strip().lower()
    picked_theme = (
        requested_theme if requested_theme in allowed_themes else str(brief.get("theme") or "").strip().lower()
    )
    if bool(body.auto_theme):
        brief["theme"] = ""
    elif picked_theme not in allowed_themes:
        brief["theme"] = allowed_themes[0]
        site.theme_color = allowed_themes[0]
    db.commit()
    site_id = site.id

    def _sse(payload: Dict[str, Any]) -> str:
        return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

    async def event_stream() -> AsyncIterator[str]:
        yield _sse({"event": "stage", "stage": "brief", "pct": 6, "label": "Reading the client profile"})
        final: Optional[Dict[str, Any]] = None
        try:
            async for chunk in stream_site_content(api_key, base_url, model, brief):
                if chunk.get("event") == "done":
                    final = chunk.get("data") or {}
                else:
                    yield _sse(chunk)
            if not final:
                raise RuntimeError("The AI response was empty. Please retry.")
        except Exception as exc:  # noqa: BLE001
            # Provider failed after the plan build was charged — refund it.
            _refund_plan_ai_build(db, school)
            yield _sse({"event": "error", "message": str(exc)[:300]})
            return
        if await request.is_disconnected():
            _refund_plan_ai_build(db, school)
            return

        try:
            db_site = db.query(SchoolWebsite).filter(SchoolWebsite.id == site_id).first()
            resolved_theme = _resolve_quick_theme(
                brief,
                db_site,
                final,
                db,
                allowed_themes,
                category=str(brief.get("category") or getattr(school, "business_category", "") or ""),
                auto=bool(body.auto_theme),
            )
            if not bool(body.auto_theme) and picked_theme in allowed_themes:
                resolved_theme = picked_theme
                brief["theme"] = picked_theme
                if db_site:
                    db_site.theme_color = picked_theme
            _store_quick_draft(db, school, db_site, build, brief, final, body, resolved_theme)
            db.commit()
            db.refresh(build)
            state = _builder_state(build, _get_ai_config(db), db_site, school, cfg, db)
            state["is_locked"] = False
            state["admin_mode"] = True
            yield _sse(
                {
                    "event": "done",
                    "data": final,
                    **_admin_builder_payload(db, school, state),
                }
            )
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            yield _sse({"event": "error", "message": f"Could not save the draft: {str(exc)[:240]}"})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


@router.post("/website/admin/clients/{school_id}/ai-builder/draft")
def admin_client_ai_builder_autosave(
    school_id: int,
    body: AiBuilderDraftIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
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
    current_text = (body.text or "").strip() or _read_section(draft, section)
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

    _write_section(draft, section, rewritten)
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
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    school = _lock_target_school(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site or not site.slug:
        raise HTTPException(status_code=400, detail="Build a draft first — no website exists yet.")
    token = _make_preview_token(school.id)
    path = _public_site_path(getattr(school, "business_category", ""), site.slug)
    return {
        "token": token,
        "expires_in": PREVIEW_TOKEN_TTL,
        "preview_path": path,
        "preview_url": f"{path}?preview_token={token}",
    }


def _run_admin_submit(
    db: Session,
    school: School,
    body: Optional["AiBuilderSubmitIn"] = None,
) -> Dict[str, Any]:
    """Publish (or save) the current AI draft for one client.

    Shared with the design-request queue so "Deliver" is the same operation the
    console performs — no second publishing path to keep in sync.
    """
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
    _apply_ai_content(site, draft, brief, db)

    theme_pick = str(body.theme or draft.get("theme") or "").strip().lower()
    themes_allowed = _client_allowed_themes(db, school, str(brief.get("category") or ""))
    if not themes_allowed:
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


@router.post("/website/admin/clients/{school_id}/ai-builder/submit")
def admin_client_ai_builder_submit(
    school_id: int,
    body: Optional[AiBuilderSubmitIn] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    school = _lock_target_school(db, school_id)
    return _run_admin_submit(db, school, body)


# ---------------------------------------------------------------------------
# Admin queue — fulfil client design requests
# ---------------------------------------------------------------------------


def _get_design_request(db: Session, request_id: int) -> WebsiteDesignRequest:
    row = db.query(WebsiteDesignRequest).filter(WebsiteDesignRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Design request not found.")
    return row


@router.get("/website/admin/requests/summary")
def admin_design_request_summary(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Counts per status — drives the sidebar badge and the filter chips."""
    counts = {s: 0 for s in DESIGN_REQUEST_STATUSES}
    try:
        rows = db.query(WebsiteDesignRequest.status, func.count(WebsiteDesignRequest.id)).group_by(
            WebsiteDesignRequest.status
        ).all()
        for status, total in rows:
            if status in counts:
                counts[status] = int(total or 0)
    except Exception as exc:  # noqa: BLE001 - badge must never break the shell
        logger.warning("design request summary failed: %s", exc)
    open_count = counts["submitted"] + counts["in_review"] + counts["building"]
    return {"counts": counts, "open": open_count, "total": sum(counts.values())}


@router.get("/website/admin/requests")
def admin_list_design_requests(
    status: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    school_id: Optional[int] = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Platform queue of client design asks, newest first, with client + designs."""
    seed_website_themes(db)
    query = db.query(WebsiteDesignRequest)
    if status and status in DESIGN_REQUEST_STATUSES:
        query = query.filter(WebsiteDesignRequest.status == status)
    if category:
        query = query.filter(WebsiteDesignRequest.category == category.strip().lower())
    if school_id:
        query = query.filter(WebsiteDesignRequest.school_id == int(school_id))
    needle = (q or "").strip()
    if needle:
        like = f"%{needle}%"
        school_ids = [
            row[0]
            for row in db.query(School.id).filter(School.school_name.ilike(like)).all()
        ]
        conds = [WebsiteDesignRequest.note.ilike(like), WebsiteDesignRequest.requested_domain.ilike(like)]
        if school_ids:
            conds.append(WebsiteDesignRequest.school_id.in_(school_ids))
        query = query.filter(or_(*conds))

    total = query.count()
    rows = (
        query.order_by(WebsiteDesignRequest.created_at.desc(), WebsiteDesignRequest.id.desc())
        .offset((page - 1) * per_page)
        .limit(per_page)
        .all()
    )
    schools = {
        s.id: s
        for s in db.query(School).filter(School.id.in_([r.school_id for r in rows] or [0])).all()
    }
    return {
        "items": [_design_request_out(db, r, schools.get(r.school_id)) for r in rows],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


@router.put("/website/admin/requests/{request_id}")
def admin_update_design_request(
    request_id: int,
    body: DesignRequestAdminIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Move a request along (in_review / building / declined) and stamp notes."""
    row = _get_design_request(db, request_id)
    fields = body.model_fields_set
    if "status" in fields and body.status is not None:
        wanted = (body.status or "").strip().lower()
        if wanted not in DESIGN_REQUEST_STATUSES:
            raise HTTPException(status_code=400, detail="Unknown request status.")
        row.status = wanted
        if wanted in ("in_review", "building", "declined") and not row.responded_at:
            row.responded_at = datetime.now(timezone.utc)
    if "admin_note" in fields:
        row.admin_note = (body.admin_note or "").strip()[:2000]
    if "admin_theme_key" in fields and body.admin_theme_key is not None:
        wanted_key = (body.admin_theme_key or "").strip().lower()
        if wanted_key:
            exists = (
                db.query(WebsiteTheme)
                .filter(WebsiteTheme.theme_key == wanted_key, WebsiteTheme.is_active.is_(True))
                .first()
            )
            if not exists:
                raise HTTPException(status_code=404, detail="That design does not exist or is inactive.")
        row.admin_theme_key = wanted_key

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == row.school_id).first()
    if site is not None and row.status in ("in_review", "building"):
        site.request_status = "in_progress"
    if site is not None and row.status == "declined" and (row.requested_domain or "").strip():
        if (site.requested_domain or "").strip() == (row.requested_domain or "").strip():
            site.requested_domain = ""
    db.commit()
    db.refresh(row)
    school = db.query(School).filter(School.id == row.school_id).first()
    write_audit(
        db,
        "website.request.declined" if row.status == "declined" else "website.request.updated",
        school_id=row.school_id,
        actor_user_id=getattr(actor.get("user"), "id", None),
        target=f"design_request:{row.id}",
        ip=_client_ip(request),
        meta={"status": row.status, "theme": row.admin_theme_key},
    )
    return {"message": "Request updated.", "request": _design_request_out(db, row, school)}


@router.post("/website/admin/requests/{request_id}/build")
async def admin_build_design_request(
    request_id: int,
    request: Request,
    body: Optional[Dict[str, Any]] = None,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """One-click: generate the site in the approved design for this request."""
    row = _get_design_request(db, request_id)
    school = db.query(School).filter(School.id == row.school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="Client account not found.")
    if (row.status or "") in ("declined", "cancelled", "delivered"):
        raise HTTPException(status_code=409, detail="This request is closed. Ask the client to send a new one.")

    keys = _design_request_keys(row)
    theme_key = (row.admin_theme_key or (keys[0] if keys else "")).strip().lower()
    payload = body or {}
    if (payload.get("theme") or "").strip():
        theme_key = str(payload["theme"]).strip().lower()
    if theme_key:
        exists = (
            db.query(WebsiteTheme)
            .filter(WebsiteTheme.theme_key == theme_key, WebsiteTheme.is_active.is_(True))
            .first()
        )
        if not exists:
            raise HTTPException(status_code=404, detail="That design does not exist or is inactive.")
    elif not keys:
        raise HTTPException(status_code=400, detail="This request has no design chosen yet.")

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    conf = _get_ai_config(db)
    if not _builder_enabled(conf):
        # The desk can still apply the chosen design when no AI provider is
        # configured. Deliver publishes this draft, so the request is not stuck.
        site = _admin_ensure_site(db, school, theme_key or "royal")
        if theme_key:
            site.theme_color = theme_key
        build = _get_build_row(db, school.id)
        draft = {
            "brand_name": site.brand_name or school.school_name or "",
            "tagline": site.tagline or "",
            "hero_title": site.hero_title or "",
            "hero_subtitle": site.hero_subtitle or "",
            "about_title": site.about_title or "",
            "about_description": site.about_description or "",
            "theme": theme_key or site.theme_color or "",
            "programs": _list_from_json(site.programs_json),
            "gallery": _list_from_json(site.gallery_json),
            "faqs": _list_from_json(site.faqs_json),
            "contact": {
                "phone": site.phone or school.phone or "",
                "email": site.email or school.email or "",
                "address": site.address or "",
                "city": site.city or school.city or "",
            },
        }
        build.generated_json = json.dumps(draft, ensure_ascii=False)
        build.status = "draft"
        db.commit()
        result = {"message": "Draft prepared from the chosen design. Review, then deliver.", "fallback": True}
    else:
        quick = AiBuilderQuickIn(
            theme=theme_key,
            auto_theme=False,
            school_name=(payload.get("school_name") or school.school_name or "").strip() or None,
            category=(payload.get("category") or row.category or getattr(school, "business_category", "") or "").strip() or None,
            city=(payload.get("city") or getattr(school, "city", "") or "").strip() or None,
            phone=(payload.get("phone") or row.phone or getattr(school, "phone", "") or "").strip() or None,
            email=(getattr(school, "email", "") or "").strip() or None,
            address=(payload.get("address") or (site.address if site else "") or "").strip() or None,
            tone=(payload.get("tone") or "warm"),
        )
        result = await _run_admin_quick_build(db, school, quick)

    db.refresh(row)
    row.status = "building"
    row.admin_theme_key = theme_key
    row.responded_at = row.responded_at or datetime.now(timezone.utc)
    build = _get_build_row(db, school.id)
    row.build_id = build.id
    if site is not None:
        site.request_status = "in_progress"
    db.commit()
    db.refresh(row)

    write_audit(
        db,
        "website.request.built",
        school_id=row.school_id,
        actor_user_id=getattr(actor.get("user"), "id", None),
        target=f"design_request:{row.id}",
        ip=_client_ip(request),
        meta={"theme": theme_key, "build_id": row.build_id},
    )
    return {
        "message": f"Draft built with {_design_label(db, theme_key)}. Review, then deliver.",
        "request": _design_request_out(db, row, school),
        **result,
    }


@router.post("/website/admin/requests/{request_id}/deliver")
def admin_deliver_design_request(
    request_id: int,
    request: Request,
    body: Optional[Dict[str, Any]] = None,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Publish the built site for this request and (optionally) email the client."""
    row = _get_design_request(db, request_id)
    school = db.query(School).filter(School.id == row.school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="Client account not found.")
    if (row.status or "") in ("declined", "cancelled", "delivered"):
        raise HTTPException(status_code=409, detail="This request is closed. Ask the client to send a new one.")
    payload = body or {}
    build = _get_build_row(db, school.id)
    if not _dict_from_json(build.generated_json):
        raise HTTPException(
            status_code=400,
            detail="Build the site with AI first, then deliver it.",
        )

    result = _run_admin_submit(db, school, AiBuilderSubmitIn(publish=True))

    db.refresh(row)
    row.status = "delivered"
    row.delivered_at = datetime.now(timezone.utc)
    row.responded_at = row.responded_at or row.delivered_at
    if not row.admin_theme_key:
        row.admin_theme_key = (school.theme_color or "") if hasattr(school, "theme_color") else ""
    db.commit()
    db.refresh(row)

    emailed = False
    if bool(payload.get("send_link")):
        try:
            emailed = bool(_send_website_link(db, school).get("smtp_sent"))
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001 - publishing already succeeded
            logger.warning("deliver send-link failed for %s: %s", school.id, exc)

    write_audit(
        db,
        "website.request.delivered",
        school_id=row.school_id,
        actor_user_id=getattr(actor.get("user"), "id", None),
        target=f"design_request:{row.id}",
        ip=_client_ip(request),
        meta={"send_link": emailed},
    )
    return {
        "message": "Website delivered and published." + (" Client notified." if emailed else ""),
        "emailed": emailed,
        "request": _design_request_out(db, row, school),
        **result,
    }


def _design_label(db: Session, theme_key: str) -> str:
    row = db.query(WebsiteTheme).filter(WebsiteTheme.theme_key == theme_key).first()
    if row:
        return f"#{int(row.theme_no or 0)} {row.label or row.theme_key}".strip()
    return theme_key or "the chosen design"


@router.get("/website/admin/ai-settings")
def admin_get_ai_settings(
    db: Session = Depends(get_db),
    _: School = Depends(require_admin_perm("manage_ai_studio")),
):
    return _ai_settings_out(_get_ai_config(db))


@router.put("/website/admin/ai-settings")
def admin_save_ai_settings(
    body: AiSettingsIn,
    db: Session = Depends(get_db),
    _: School = Depends(require_admin_perm("manage_ai_studio")),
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
    _: School = Depends(require_admin_perm("manage_ai_studio")),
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
    _: School = Depends(require_admin_perm("manage_ai_studio")),
):
    school = db.query(School).filter(School.id == school_id).first()
    if not school:
        raise HTTPException(status_code=404, detail="School not found.")
    conf = _get_ai_config(db)
    # Same guard as every other generation route: platform lock, per-school lock
    # and the daily counter. The tenant's *plan* meter is not a gate here — the
    # operator must be able to build for a client that has no plan yet (the very
    # common case before billing is set up); it is still metered below.
    build = _guard_generation(db, school, conf, enforce_plan=False)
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

    _apply_ai_content(site, data, brief, db)
    # Meter the plan build only once the provider actually delivered content, so
    # a failed round-trip never consumes a paid build.
    _spend_plan_ai_build(db, school, block=False)
    # Mirror the counter the AI Studio overview and the daily cap read.
    build.generations_used = int(build.generations_used or 0) + 1
    build.total_generations = int(build.total_generations or 0) + 1
    build.usage_date = _utc_day()
    build.last_generated_at = datetime.now(timezone.utc)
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
        # Bump when the shipped marketing copy changes: rows below this version
        # have their copy refreshed on read (see _merge_saas_content).
        "copy_version": 6,
        "eyebrow": "AI website builder for every business",
        "headline_prefix": "Your website,",
        "headline_highlight": "live in one click.",
        "headline_suffix": "",
        "subtitle": "AI pages · 40+ designs · your domain · one inbox",
        "primary_cta": "Start free",
        "secondary_cta": "See designs",
        # Three honest product facts, not an industry list.
        "flow_pills": ["No code", "40+ designs", "Live in 24h"],
        # Proof numbers under the hero CTAs.
        "trust_stats": [
            {"value": "11", "label": "Business categories"},
            {"value": "40+", "label": "Design themes"},
            {"value": "24h", "label": "Average go-live"},
        ],
        # Copy for the interactive one-click build console in the hero.
        "one_click": {
            "category_label": "Pick your business",
            "build_label": "Build my website",
            "briefing_label": "Reading your brief",
            "drafting_label": "Writing your pages",
            "ready_label": "Your website is live",
            "live_badge": "Live",
            "pages_label": "AI writes 9 pages",
            "replay_label": "See it again",
        },
        # Only consumed by the platform theme editor preview (platform_theme.py).
        # The public hero computes its metrics live from the theme catalog.
        "campus_kpis": [
            {"value": "40+", "label": "Website designs"},
            {"value": "24h", "label": "Go-live time"},
            {"value": "1", "label": "Login for all"},
            {"value": "0", "label": "Code required"},
        ],
        "trust_strip": [],
    },
    # Navbar links and the landing sections they point at. False hides both.
    "nav_sections": {
        "home": True,
        "features": True,
        "product": True,
        "designs": True,
        "pricing": True,
        "faq": True,
        "contact": True,
    },
    # Order of the navbar links and their landing sections.
    "nav_order": ["home", "features", "product", "designs", "pricing", "faq", "contact"],
    # Sub-blocks inside each landing section. False hides just that block.
    "landing_blocks": {
        "features.header": True,
        "features.steps": True,
        "features.panel": True,
        "features.actions": True,
        "product.heading": True,
        "product.tabs": True,
        "product.detail": True,
        "product.visual": True,
        "product.footer": True,
        "designs.heading": True,
        "designs.industries": True,
        "designs.grid": True,
        "designs.note": True,
        "pricing.heading": True,
        "pricing.plans": True,
        "pricing.note": True,
        "faq.heading": True,
        "faq.items": True,
        "faq.cta": True,
        "contact.info": True,
        "contact.form": True,
    },
    # Slim bar above the header. "enabled": False hides it without losing the copy.
    "announce": {
        "enabled": True,
        "text": "AI drafts nine pages, 40+ designs, your own domain — most sites go live in 24 hours.",
        "cta_label": "Start free",
    },
    # Live client proof strip. Items resolve from /public/website-samples; the CMS
    # rows below only supply the headline copy.
    "proof": {
        "eyebrow": "Live on SmartWeb",
        "heading": "Real businesses, live right now.",
        "subtitle": "Every card below is a running website built on this platform. Open any of them.",
        "fallback_label": "Client website",
    },
    # Problem -> outcome. Three rows, one per buyer objection.
    "why": {
        "eyebrow": "Why SmartWeb",
        "heading": "Skip the project. Ship the site.",
        "subtitle": (
            "A website usually becomes a six-week project with three handoffs. "
            "SmartWeb removes the project and keeps the outcome."
        ),
        "items": [
            {
                "icon": "clock",
                "pain": "Quotes, timelines, invoices before a single page exists",
                "outcome": "Answer one brief and review drafted pages the same day.",
            },
            {
                "icon": "code",
                "pain": "Drag-and-drop builders still hand you a blank canvas",
                "outcome": "Nine pages written for your industry, ready to edit.",
            },
            {
                "icon": "inbox",
                "pain": "Enquiries scattered across phone, email and DMs",
                "outcome": "One inbox and one dashboard counts every lead.",
            },
        ],
    },
    # Six capability cards. "metric" is the short proof line on each card.
    "bento": {
        "eyebrow": "The platform",
        "heading": "One login for the website and the business.",
        "subtitle": "The website is the front door. The dashboard behind it runs the day-to-day.",
        "items": [
            {
                "icon": "sparkles",
                "title": "AI page drafts",
                "desc": "Hero, about, services, pricing, gallery, FAQ, contact — written, then yours to edit.",
                "metric": "9 pages",
            },
            {
                "icon": "layout",
                "title": "Industry designs",
                "desc": "Colour, type and layout matched to your category before you change a word.",
                "metric": "40+ designs",
            },
            {
                "icon": "phone",
                "title": "Edit from mobile",
                "desc": "Text, photos, services and FAQs save instantly from the phone in your pocket.",
                "metric": "No code",
            },
            {
                "icon": "globe",
                "title": "Domain and SSL",
                "desc": "Start on a free subdomain, then point your own domain at it with SSL included.",
                "metric": "SSL free",
            },
            {
                "icon": "inbox",
                "title": "Enquiry inbox",
                "desc": "Forms, call-back requests and bookings land in one queue with status tracking.",
                "metric": "One inbox",
            },
            {
                "icon": "receipt",
                "title": "Bookings and billing",
                "desc": "Appointments, invoices and numbered receipts without a second subscription.",
                "metric": "Built in",
            },
        ],
    },
    # Dashboard deep-dive. One tab per module; each tab is a real product area.
    "product": {
        "eyebrow": "Inside the dashboard",
        "heading": "The site goes live. The work continues here.",
        "subtitle": "Switch between the modules that run the business — it is the same login.",
        "tabs": [
            {
                "key": "inbox",
                "label": "Enquiries",
                "title": "Every lead in one queue",
                "desc": "Website forms, call-back requests and bookings arrive together with source and status.",
                "points": ["Status tracking", "Assign to staff", "Export CSV"],
            },
            {
                "key": "website",
                "label": "Website",
                "title": "Pages, content and design",
                "desc": "Edit copy, swap photos, change the design and publish — the live site updates immediately.",
                "points": ["Live editor", "Per-page sections", "Design switch"],
            },
            {
                "key": "billing",
                "label": "Billing",
                "title": "Plans, invoices and receipts",
                "desc": "Collect payments and issue numbered receipts from the same dashboard your enquiries land in.",
                "points": ["Invoices", "Numbered receipts", "Dues tracking"],
            },
            {
                "key": "team",
                "label": "Team",
                "title": "Roles, not shared passwords",
                "desc": "Invite staff and scope exactly what each person can see and change.",
                "points": ["Role based access", "Staff invites", "Audit trail"],
            },
        ],
    },
    # Industry grid — categories and counts come from the live catalog.
    "industries": {
        "eyebrow": "Built for your industry",
        "heading": "A design language per business.",
        "subtitle": "Each category ships with its own themes, copy tone and page structure.",
        "cta_label": "Browse designs",
        "note": "New categories are added from the admin console — no deploy.",
    },
    # Integrations + platform trust. Two columns of one section.
    "integrations": {
        "eyebrow": "Connects to what you already use",
        "heading": "No rip and replace.",
        "subtitle": "Keep the tools your team runs today — the website plugs into them.",
        "items": [
            {"name": "Payments", "desc": "Collect online for fees, invoices and bookings."},
            {"name": "WhatsApp", "desc": "Enquiry alerts where your team already replies."},
            {"name": "Email / SMTP", "desc": "Send from your own domain and mailbox."},
            {"name": "Google", "desc": "Maps, reviews and search indexing for the public site."},
            {"name": "CSV export", "desc": "Take enquiries, records or invoices out at any time."},
            {"name": "Custom domain", "desc": "Point a domain you already own — SSL included."},
        ],
    },
    "trust": {
        "eyebrow": "Trust and security",
        "heading": "Your data stays yours.",
        "subtitle": "Multi-tenant by design: every record is scoped to exactly one business.",
        "items": [
            {"title": "Tenant isolation", "desc": "Every query is scoped to your business — no cross-account reads."},
            {"title": "Role based access", "desc": "Permissions are checked on the server, not just hidden in the UI."},
            {"title": "Free SSL", "desc": "HTTPS on your domain from the first day."},
            {"title": "Backups", "desc": "Scheduled database and file backups with restore."},
        ],
    },
    "final_cta": {
        "eyebrow": "Ready when you are",
        "heading": "Your website is one click away.",
        "subtitle": "Start free, review the AI draft, publish when it looks right.",
        "primary_cta": "Start free",
        "secondary_cta": "Talk to us",
    },
    # Footer link columns are CMS rows so new pages never need a deploy.
    "site_footer": {
        "tagline": "AI websites, and the business dashboard behind them.",
        "columns": [
            {
                "title": "Product",
                "links": [
                    {"label": "AI website builder", "href": "#features"},
                    {"label": "Design portfolio", "href": "#designs"},
                    {"label": "Pricing", "href": "#pricing"},
                    {"label": "Reviews", "href": "#reviews"},
                ],
            },
            {
                "title": "Platform",
                "links": [
                    {"label": "Dashboard tour", "href": "#product"},
                    {"label": "Security and integrations", "href": "#trust"},
                    {"label": "FAQ", "href": "#faq"},
                ],
            },
            {
                "title": "Access",
                "links": [
                    {"label": "Client login", "href": "/login"},
                    {"label": "Start free", "href": "/login?mode=register&plan=free"},
                    {"label": "Book a demo", "href": "#contact"},
                ],
            },
        ],
        "note": "Prices in INR. Plans and limits are enforced in the product, not just on this page.",
    },
    "sticky_cta": {
        "primary_label": "Start free",
        "secondary_label": "Book a demo",
    },
    "features": {
        "eyebrow": "The platform",
        "heading": "Live in 4 steps.",
        "subtitle": "No code · no developer · no separate host",
        "steps": [
            {
                "emoji": "📝",
                "badge": "STEP 1",
                "title": "Business details",
                "desc": "Name · services · contact",
                "detail": "Answer a short brief once. Name, category, services, contact and the tone you want.",
                "points": ["Category-aware questions", "Nothing to install", "Two minutes"],
            },
            {
                "emoji": "✨",
                "badge": "AI",
                "title": "AI writes pages",
                "desc": "Hero · about · services · FAQ",
                "detail": "Nine finished pages are drafted from your brief, written for your industry and ready to edit.",
                "points": ["Nine pages drafted", "Industry copy", "Editable on mobile"],
            },
            {
                "emoji": "🎨",
                "badge": "DESIGN",
                "title": "Pick a design",
                "desc": "Theme · domain · publish",
                "detail": "Choose from 40+ designs, connect your own domain with free SSL and publish in one click.",
                "points": ["40+ designs", "Own domain + SSL", "One-click publish"],
            },
            {
                "emoji": "📥",
                "badge": "LIVE",
                "title": "Enquiries land here",
                "desc": "One dashboard",
                "detail": "Every enquiry from the site lands in one inbox, so nothing is lost across phone, email or chat.",
                "points": ["One enquiry inbox", "Live notifications", "Exportable records"],
            },
        ],
        # What the platform guarantees on every plan.
        "guarantees": [
            {"title": "No code, ever", "desc": "Everything is edited from your dashboard."},
            {"title": "Your own domain", "desc": "Free subdomain, or connect yours with SSL."},
            {"title": "Live in 24 hours", "desc": "AI drafts in minutes, most sites publish same day."},
            {"title": "One inbox", "desc": "Every enquiry lands in a single dashboard."},
        ],
    },
    "websites": {
        "eyebrow": "Design Portfolio",
        "heading": "Designs for every business.",
        "cta_label": "Get my website",
        "themes": [
            {"id": "emerald", "name": "Theme 1", "board": "CBSE", "swatch": "#00703c", "image": "/samples/school-emerald.png"},
            {"id": "crimson", "name": "Theme 2", "board": "ICSE", "swatch": "#9b0c29", "image": "/samples/school-crimson.png"},
            {"id": "royal", "name": "Theme 3", "board": "CBSE", "swatch": "#0d2d52", "image": "/samples/school-royal.png"},
            {"id": "indigo", "name": "Theme 4", "board": "IB", "swatch": "#0b3c63", "image": "/samples/school-indigo.png"},
        ],
    },
    "pricing": {
        "eyebrow": "Pricing",
        "heading": "Simple, enforced plans.",
        "subtitle": "Every limit enforced, not just listed.",
        "cta_label": "Talk to us",
        "cta_custom_label": "Talk to us",
        "note": "All plans include a website, a free subdomain and ongoing support.",
    },
    "portfolio": {
        "per_category": 4,
        "order": "curated",
        "auto_all_max": 6,
        "client_cap": 12,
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
        "subtitle": "Real feedback from agencies, clinics, gyms and professional practices running their website on SmartWeb.",
        "items": [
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
                "quote": "Patients book online and the front desk sees every enquiry in one place. Setup took a single afternoon.",
            },
            {
                "name": "Studio Owner",
                "role": "Founder",
                "meta": "Design Studio · Pune",
                "rating": 5,
                "quote": "I picked a design, edited the text from my phone and published the same day. No developer, no monthly invoices.",
            },
        ],
    },
    "faqs": {
        "eyebrow": "Questions & Answers",
        "heading": "Frequently Asked Questions",
        "subtitle": "Quick answers before you start.",
        "items": [
            {
                "question": "What exactly do I get?",
                "answer": "A full business website, 40+ designs, your own domain and every enquiry in one dashboard.",
            },
            {
                "question": "How fast can my website go live?",
                "answer": "AI drafts every page in minutes and most sites publish within 24 hours.",
            },
            {
                "question": "Can I use my own domain name?",
                "answer": "Yes — start on a free subdomain or connect your own domain with free SSL.",
            },
            {
                "question": "Who edits the website later?",
                "answer": "You do, from your dashboard — text, photos, services and FAQs save instantly.",
            },
            {
                "question": "What does the free plan include?",
                "answer": "One design, the AI website build and the theme editor; Starter adds the enquiry inbox.",
            },
            {
                "question": "Do I need a developer or designer?",
                "answer": "No — pick a category, answer a short brief, and review what AI drafted.",
            },
        ],
    },
    "contact": {
        "eyebrow": "Talk to us",
        "heading": "Launch your website.",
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
    # Stored copy below the shipped version predates the website-builder message
    # (ERP-era headlines, industry lists, team/billing wording). Marketing copy is
    # replaced; real business data — brand name and contact details — is kept.
    target_version = int(merged.get("home", {}).get("copy_version") or 1)
    saved_home = saved.get("home") if isinstance(saved.get("home"), dict) else {}
    saved_version = int(saved_home.get("copy_version") or 0)
    stale_copy = saved_version < target_version
    # Contact copy is refreshed on version bumps too; only real business data survives.
    CONTACT_KEEP = ("phone", "address", "emails", "copyright_text")
    if stale_copy:
        for stale_key in (
            "home",
            "features",
            "faqs",
            "pricing",
            "websites",
            # Landing sections shipped with the mobile-first /site redesign: all
            # pure marketing copy, so a version bump must refresh them too or a
            # stored row keeps pointing at removed anchors/sections.
            "announce",
            "proof",
            "why",
            "bento",
            "product",
            "industries",
            "integrations",
            "trust",
            "final_cta",
            "site_footer",
            "sticky_cta",
        ):
            saved.pop(stale_key, None)
        saved_contact = saved.get("contact") if isinstance(saved.get("contact"), dict) else {}
        for copy_key in merged["contact"]:
            if copy_key not in CONTACT_KEEP:
                saved_contact.pop(copy_key, None)
        saved["contact"] = saved_contact
    # One-time copy refresh: the platform went multi-industry, so legacy school-only
    # marketing copy stored in older DB rows is replaced with the new category copy.
    is_legacy = any(
        marker in f"{saved_home.get('headline_prefix', '')} {saved_home.get('headline_highlight', '')} {saved_home.get('headline_suffix', '')} {saved_home.get('subtitle', '')}"
        for marker in LEGACY_HOME_MARKERS
    )
    if is_legacy and not stale_copy:
        for stale_key in ("home", "features", "testimonials", "faqs"):
            saved.pop(stale_key, None)
        # Contact keeps real phone/email/address — only the school-specific copy is refreshed.
        saved_contact = saved.get("contact") if isinstance(saved.get("contact"), dict) else {}
        for copy_key, default_val in merged["contact"].items():
            if copy_key in CONTACT_KEEP:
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
        if section_key == "nav_order":
            if isinstance(incoming, list):
                valid = set(merged.get("nav_sections", {}).keys())
                order = []
                for item in incoming:
                    if isinstance(item, str) and item in valid and item not in order:
                        order.append(item)
                for key in merged.get("nav_sections", {}):
                    if key not in order:
                        if key == "home":
                            order.insert(0, key)
                        else:
                            order.append(key)
                if order:
                    merged["nav_order"] = order
            continue
        if isinstance(incoming, dict):
            for field_key, val in incoming.items():
                if val is not None:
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
    # Keep any section the admin UI sends, including future/new toggle maps.
    model_config = ConfigDict(extra="allow")

    brand: Optional[Dict[str, Any]] = None
    home: Optional[Dict[str, Any]] = None
    features: Optional[Dict[str, Any]] = None
    websites: Optional[Dict[str, Any]] = None
    pricing: Optional[Dict[str, Any]] = None
    portfolio: Optional[Dict[str, Any]] = None
    live_demo: Optional[Dict[str, Any]] = None
    testimonials: Optional[Dict[str, Any]] = None
    faqs: Optional[Dict[str, Any]] = None
    contact: Optional[Dict[str, Any]] = None
    # Landing sections added with the mobile-first redesign. They must be listed
    # here or the PUT below silently drops them.
    announce: Optional[Dict[str, Any]] = None
    nav_sections: Optional[Dict[str, Any]] = None
    nav_order: Optional[List[str]] = None
    landing_blocks: Optional[Dict[str, Any]] = None
    proof: Optional[Dict[str, Any]] = None
    why: Optional[Dict[str, Any]] = None
    bento: Optional[Dict[str, Any]] = None
    product: Optional[Dict[str, Any]] = None
    industries: Optional[Dict[str, Any]] = None
    integrations: Optional[Dict[str, Any]] = None
    trust: Optional[Dict[str, Any]] = None
    final_cta: Optional[Dict[str, Any]] = None
    site_footer: Optional[Dict[str, Any]] = None
    sticky_cta: Optional[Dict[str, Any]] = None


class SaasDemoEnquiryIn(BaseModel):
    name: str
    school_name: Optional[str] = ""
    phone: str
    email: Optional[str] = ""
    category: Optional[str] = ""
    country: Optional[str] = ""
    plan_code: Optional[str] = ""
    source: Optional[str] = ""
    note: Optional[str] = ""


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

    The demo login block is *only* emitted outside production and only for
    seeded `@eduvault.in` demo tenants: publishing it for real clients would
    hand out the platform's whole customer roster plus a credential pattern on
    an unauthenticated endpoint.
    """
    demo_logins = str(getattr(get_settings(), "ENVIRONMENT", "development")).lower() != "production"
    demo_password = (os.getenv("SEED_DEMO_PASSWORD") or "").strip()
    admin_password = (os.getenv("SEED_ADMIN_PASSWORD") or "").strip()
    schools = (
        db.query(School)
        .filter(School.role != "super_admin", School.is_active.is_(True))
        .order_by(School.school_name.asc())
        .all()
    )
    portals = (
        [
            {
                "tag": f"{s.board or 'CBSE'} · {s.city or 'India'}",
                "name": s.school_name,
                "email": s.email,
                "pass": demo_password,
                "role": "school",
            }
            for s in schools
            if (s.email or "").lower().endswith(DEMO_ACCOUNT_DOMAIN)
        ]
        if demo_logins and demo_password
        else []
    )
    admin = (
        db.query(School)
        .filter(School.role == "super_admin", School.is_active.is_(True))
        .first()
    )
    if demo_logins and admin_password and admin and (admin.email or "").lower().endswith(DEMO_ACCOUNT_DOMAIN):
        portals.append(
            {
                "tag": "Super Admin",
                "name": "Campus & Domain Desk",
                "email": admin.email,
                "pass": admin_password,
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
            "board": s.board or (
                "CBSE"
                if (getattr(s, "business_category", "") or "school") in ("school", "coaching", "university")
                else ""
            ),
            "city": s.city or "India",
            "category": (getattr(s, "business_category", "") or "school"),
            "slug": (sites.get(s.id).slug if sites.get(s.id) else "") or "",
            "students": int(student_counts.get(s.id, 0)),
            "is_published": bool(sites.get(s.id).is_published) if sites.get(s.id) else False,
            "theme_color": (sites.get(s.id).theme_color if sites.get(s.id) else "emerald") or "emerald",
            "featured_rank": int(getattr(sites.get(s.id), "featured_rank", 0) or 0) if sites.get(s.id) else 0,
        }
        for s in schools
    ]

    preview_slug = ""
    # Demo fallback for tenants that own no site yet: it must be a *published*
    # site, otherwise the fallback preview itself renders "Website Not Found".
    demo_site = (
        db.query(SchoolWebsite)
        .filter(
            SchoolWebsite.is_published.is_(True),
            SchoolWebsite.slug.isnot(None),
            SchoolWebsite.slug != "",
        )
        .order_by(SchoolWebsite.updated_at.desc())
        .first()
    )
    if demo_site:
        preview_slug = demo_site.slug or ""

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

    # Home-page trust strip: only clients the Super Admin starred, in their order.
    # Nothing starred yet → fall back to a curated set (real city, no QA/test rows)
    # so the strip never leads with a placeholder tenant.
    featured = sorted(
        [r for r in portfolio if int(r.get("featured_rank") or 0) > 0],
        key=lambda r: (int(r.get("featured_rank") or 0), r.get("city") or ""),
    )
    if not featured:
        qa_re = re.compile(r"(^|\b)(qa|test|demo|sample|dummy|trial)(\b|$)", re.I)
        featured = [
            r
            for r in portfolio
            if not qa_re.search(str(r.get("name") or ""))
            and str(r.get("city") or "").strip().lower() not in ("", "india")
        ][:4]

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
    # Design Portfolio rendering policy (Super Admin → My Website → Portfolio):
    # how many designs to show per category + whether to rotate the order.
    _, saas_content = _load_saas_site_row(db)
    pf = saas_content.get("portfolio") if isinstance(saas_content.get("portfolio"), dict) else {}
    try:
        per_category = int(pf.get("per_category") or 0)
    except (TypeError, ValueError):
        per_category = 0
    try:
        # A category this small is shown in full instead of hiding one card
        # behind a "View all" button that reveals a single extra design.
        auto_all_max = int(pf.get("auto_all_max", 6) or 0)
    except (TypeError, ValueError):
        auto_all_max = 6
    try:
        # Hard ceiling on rendered client cards per category: every card is a
        # live iframe, so 100 opted-in clients must never boot 100 frames.
        client_cap = int(pf.get("client_cap", 12) or 0)
    except (TypeError, ValueError):
        client_cap = 12
    order_mode = str(pf.get("order") or "curated").strip().lower()
    rng = random.SystemRandom()

    for cat in site_categories.CATEGORIES:
        key = cat["key"]
        cat_themes = list(by_category.get(key, []))
        cat_clients = list(clients_by_category.get(key, []))
        if order_mode == "random":
            rng.shuffle(cat_themes)
            rng.shuffle(cat_clients)
        total_before = len(cat_themes) + len(cat_clients)
        limit = per_category
        if auto_all_max and total_before <= auto_all_max:
            limit = 0
        hidden_themes: List[Dict[str, Any]] = []
        hidden_clients: List[Dict[str, Any]] = []
        if limit > 0 and total_before > limit:
            # Live client sites win the slots, then themes fill the rest. The
            # remainder is still returned (never lost) so the public page can
            # expand it with "View all N designs" without a second request.
            keep_clients = cat_clients[:limit]
            remaining = max(limit - len(keep_clients), 0)
            hidden_clients = cat_clients[len(keep_clients):]
            hidden_themes = cat_themes[remaining:]
            cat_clients = keep_clients
            cat_themes = cat_themes[:remaining]
        overflow_clients = 0
        if client_cap > 0:
            flat = cat_clients + hidden_clients
            if len(flat) > client_cap:
                overflow_clients = len(flat) - client_cap
                flat = flat[:client_cap]
                cat_clients = flat[:len(cat_clients)] if len(cat_clients) <= client_cap else flat[:client_cap]
                hidden_clients = flat[len(cat_clients):]
        categories.append(
            {
                **cat,
                "themes": cat_themes,
                "clients": cat_clients,
                "more_themes": hidden_themes,
                "more_clients": hidden_clients,
                "overflow_clients": overflow_clients,
                "total": total_before,
            }
        )

    return {
        "samples": samples,
        "themes": samples,
        "categories": categories,
        "portfolio_settings": {
            "per_category": per_category,
            "order": order_mode,
            "auto_all_max": auto_all_max,
            "client_cap": client_cap,
        },
        "layouts": list(THEME_LAYOUTS),
        "portals": portals,
        "schools": related_schools,
        "portfolio": portfolio,
        "featured": featured,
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
            "id": row.id,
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
        "category": meta.get("category") or "school",
        "brand_name": brand,
        "tagline": content.get("tagline") or "",
        "hero_title": content.get("hero_title") or "",
        "hero_subtitle": content.get("hero_subtitle") or "",
        "board": meta.get("tag") or "",
        "admission_session": current_session()
        if (meta.get("category") or "school") in ("school", "coaching", "university")
        else "",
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
        "gallery_photo_limit": MAX_GALLERY_PHOTOS,
        "gallery_video_limit": MAX_GALLERY_VIDEOS,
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
    # Optional explicit design number ("theme #37"). Blank = assign the next one.
    theme_no: Optional[int] = None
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
    template: Optional[str] = None


def _normalize_design(raw: Any, template: Optional[str] = None) -> Tuple[Dict[str, Any], List[str]]:
    """Coerce a theme design onto the visual-editor schema.

    Returns (design, unknown_sections). Sections are filtered to the schema ids,
    de-duplicated and order-preserved; tokens outside the allowed sets fall back
    to the template default, so a designer can never ship a theme whose copy the
    visual editor cannot address. Unknown ids are reported (not silently kept).
    """
    base: Dict[str, Any] = {}
    for tpl in THEME_LAYOUT_TEMPLATES:
        if template and tpl["id"] == template:
            base = dict(tpl.get("design") or {})
            break
    src = raw if isinstance(raw, dict) else {}
    if not src and not base:
        base = dict(THEME_LAYOUT_TEMPLATES[0]["design"])

    design: Dict[str, Any] = {**base}
    for key, allowed in DESIGN_TOKENS.items():
        chosen = _pick(src.get(key, design.get(key)), allowed, str(design.get(key) or allowed[0]))
        design[key] = chosen

    colors_src = src.get("colors") if isinstance(src.get("colors"), dict) else {}
    colors = {
        "primary": _theme_hex(colors_src.get("primary"), "#00703c"),
        "accent": _theme_hex(colors_src.get("accent"), "#facc15"),
        "surface": _theme_hex(colors_src.get("surface"), "#ffffff"),
        "ink": _theme_hex(colors_src.get("ink"), "#0f172a"),
    }
    design["colors"] = colors

    requested = src.get("sections")
    if not isinstance(requested, list) or not requested:
        requested = design.get("sections") or []
    seen: List[str] = []
    unknown: List[str] = []
    for item in requested:
        sid = str(item or "").strip().lower()
        if not sid:
            continue
        if sid not in DESIGN_SECTION_IDS:
            unknown.append(sid)
            continue
        if sid not in seen:
            seen.append(sid)
    design["sections"] = seen or list(THEME_LAYOUT_TEMPLATES[0]["design"]["sections"])

    # Everything else in the spec (image_variant, custom tokens) passes through.
    for key, value in src.items():
        if key in design or key in ("sections", "colors"):
            continue
        design[key] = value
    return design, unknown


class WebsiteThemeUpdateIn(BaseModel):
    theme_no: Optional[int] = None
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


class WebsiteThemeSchemaCheckIn(BaseModel):
    score: int = 0
    sections: Optional[Dict[str, Any]] = None
    non_editable: Optional[List[Dict[str, Any]]] = None


class WebsiteThemeSchemaFixIn(BaseModel):
    sections: List[str] = []
    category: Optional[str] = None


# Mirrors `SECTION_SCHEMA` in frontend/src/lib/themeSchema.js — the editable
# text keys AI must complete so a section renders 100% editable copy.
SECTION_TEXT_KEYS: Dict[str, List[str]] = {
    "hero": ["tagline", "hero_title", "hero_subtitle", "hero_cta_primary", "hero_cta_secondary"],
    "about": ["about_title", "about_description", "leader_name", "leader_designation", "leader_experience", "leader_message", "leader_quote"],
    "programmes": ["programmes_title"],
    "courses": ["programmes_title"],
    "specialities": ["programmes_title"],
    "results": ["programmes_title"],
    "gallery": ["site_gallery_title", "gallery_sub"],
    "testimonials": ["reviews_title", "reviews_sub"],
    "reviews": ["reviews_title", "reviews_sub"],
    "faq": ["faq_title"],
    "admissions": ["admissions_title", "adm_intro"],
    "contact": ["contact_title", "contact_subtitle"],
    "stats": [],
    "trust-stats": [],
}


class AiThemeDraftIn(BaseModel):
    category: str = "school"
    brand_name: Optional[str] = ""
    notes: Optional[str] = ""
    language: Optional[str] = "English"
    base_layout: Optional[str] = ""
    label: Optional[str] = ""


class WebsiteThemeOrderIn(BaseModel):
    order: List[str] = []
    # Paginated consoles move one theme at a time; `key` + `direction` is resolved
    # against the full sort order on the server so pages never disagree.
    key: Optional[str] = None
    direction: Optional[int] = None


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


# ---------------------------------------------------------------------------
# Name generation: a theme label must be unique across the whole registry, so
# "Theme 47 · Modern School" can never silently become a duplicate.
# ---------------------------------------------------------------------------
THEME_NAME_STYLES = [
    "Modern", "Heritage", "Signature", "Prime", "Elevate", "Aurora",
    "Nova", "Bold", "Lumen", "Craft", "Vista", "Pulse",
]
THEME_NAME_NOUNS = {
    "school": "School",
    "coaching": "Academy",
    "university": "Campus",
    "digital_marketing": "Studio",
    "real_estate": "Estates",
    "pharmacy": "Pharmacy",
    "pathology": "Labs",
    "tax": "Ledger",
    "gym": "Fitness",
    "hospital": "Care",
    "factory": "Works",
    "local_service": "Studio",
    "pg": "PG",
    "food": "Kitchen",
    "professional": "Practice",
    "local": "Local",
}


def _clean_theme_label(raw: Optional[str]) -> str:
    return re.sub(r"\s+", " ", str(raw or "").strip())[:72]


def _unique_theme_label(db: Session, label: str) -> str:
    """Return `label`, or the first free `label · N` variant."""
    base = _clean_theme_label(label) or "Custom Theme"
    taken = {str(t.label or "").strip().lower() for t in db.query(WebsiteTheme).all()}
    if base.lower() not in taken:
        return base
    i = 2
    while True:
        candidate = f"{base} · {i}"[:80]
        if candidate.lower() not in taken:
            return candidate
        i += 1


def _theme_name_suggestions(db: Session, category: Optional[str], count: int = 4) -> List[str]:
    """Unique, creation-ordered names a non-technical user can accept as-is."""
    cat = str(category or "school").strip().lower()
    noun = THEME_NAME_NOUNS.get(cat) or (
        re.sub(r"[_\-]+", " ", cat).strip().split(" ")[-1].title() if cat else "Theme"
    )
    seed_website_themes(db)
    taken = {str(t.label or "").strip().lower() for t in db.query(WebsiteTheme).all()}
    next_no = int(db.query(func.count(WebsiteTheme.id)).scalar() or 0) + 1
    out: List[str] = []
    for style in THEME_NAME_STYLES:
        candidate = f"Theme {next_no} · {style} {noun}"[:80]
        if candidate.lower() in taken:
            continue
        taken.add(candidate.lower())
        out.append(candidate)
        if len(out) >= max(1, min(int(count or 4), 8)):
            break
    while len(out) < max(1, min(int(count or 4), 8)):
        base = f"Theme {next_no} · Custom {noun}"[:80]
        candidate = base
        i = 2
        while candidate.lower() in taken:
            candidate = f"{base} · {i}"[:80]
            i += 1
        taken.add(candidate.lower())
        out.append(candidate)
    return out


@router.post("/website/admin/themes/ai-draft")
async def admin_ai_theme_draft(
    body: AiThemeDraftIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """AI designs a brand-new theme (layout spec + colour tokens + full copy).

    Nothing is persisted — Super Admin reviews/edits the draft, then saves it as a
    real registry theme so every client surface picks it up instantly.
    """
    api_key, base_url, model = _resolve_ai_call(_get_ai_config(db))
    category = (body.category or "school").strip().lower()
    if category not in AI_THEME_CATEGORY_LABELS:
        category = "school"
    ai_warning: Optional[str] = None
    source = "ai"
    result: Dict[str, Any] = {}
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
    except Exception as exc:  # noqa: BLE001
        # AI is an accelerator, not a dependency: keep the wizard usable.
        ai_warning = str(exc)[:300]
        result = {}
    if not isinstance(result, dict) or not result:
        source = "fallback"
        result = _fallback_theme_result(category, body.brand_name or "", body.notes or "")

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
    label = _unique_theme_label(db, f"Theme {next_no} · {clean}"[:80])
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
            "source": "ai" if source == "ai" else "manual",
        },
        "source": source,
        "warning": ai_warning,
        "categories": [{"id": k, "label": v["label"]} for k, v in AI_THEME_CATEGORY_LABELS.items()],
    }


@router.get("/website/admin/themes")
def admin_list_website_themes(
    page: Optional[int] = None,
    page_size: Optional[int] = None,
    category: Optional[str] = None,
    q: Optional[str] = None,
    status: Optional[str] = None,
    active: Optional[str] = None,
    schema: Optional[str] = None,
    sort: Optional[str] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Theme registry.

    Without `page`, returns every theme (kept for existing callers). With
    `page`/`page_size`, returns one slice plus the totals/category counts so the
    console can paginate at 10k themes without shipping 10k rows to the browser.
    """
    rows = _theme_rows(db)
    usage = dict(
        db.query(SchoolWebsite.theme_color, func.count(SchoolWebsite.id))
        .group_by(SchoolWebsite.theme_color)
        .all()
    )

    cat = (category or "all").strip().lower()
    needle = (q or "").strip().lower()
    # Status lens: "custom" = every theme a human added, "draft" = still needs
    # the 100% verify pass, "live" = published, "attention" = custom + draft.
    state = (status or "all").strip().lower()
    # Availability lens (independent of the verify/publish lens):
    #   on  = enabled for clients, off = disabled / hidden.
    avail = (active or "all").strip().lower()
    # Visual-editor schema lens: does the rendered page match the schema 100%?
    #   full = schema_score 100 · partial = 1–99 · unscanned = 0 (never checked)
    schema_lens = (schema or "all").strip().lower()

    def schema_score_of(row: WebsiteTheme) -> int:
        try:
            return int(row.schema_score or 0)
        except (TypeError, ValueError):
            return 0

    def passes_schema(row: WebsiteTheme) -> bool:
        if schema_lens in ("", "all"):
            return True
        score = schema_score_of(row)
        if schema_lens in ("full", "100", "match", "verified"):
            return score >= 100
        if schema_lens in ("partial", "incomplete"):
            return 0 < score < 100
        if schema_lens in ("below", "under"):
            return score < 100
        if schema_lens in ("unscanned", "none", "zero"):
            return score == 0
        return True

    def kind(row: WebsiteTheme) -> str:
        if (row.schema_status or "draft") != "verified":
            return "draft"
        return "live" if row.is_active else "verified"

    def matches(row: WebsiteTheme) -> bool:
        if cat not in ("", "all") and str(row.category or "school").lower() != cat:
            return False
        if avail in ("on", "off", "enabled", "disabled", "live", "draft"):
            want_on = avail in ("on", "enabled", "live")
            if bool(row.is_active) != want_on:
                return False
        if not passes_schema(row):
            return False
        if state and state not in ("", "all"):
            row_kind = kind(row)
            if state == "custom" and row.is_system:
                return False
            if state == "attention" and (row.is_system or row_kind != "draft"):
                return False
            if state in ("draft", "verified", "live") and row_kind != state:
                return False
        if needle:
            hay = f"{row.theme_key} {row.label or ''} {row.tag or ''} {row.category or ''}".lower()
            if needle not in hay:
                return False
        return True

    matched = [r for r in rows if matches(r)]
    # Reuse same-day, custom-first ordering so a freshly built theme is never
    # buried on the last page.
    order_mode = (sort or "position").strip().lower()
    if order_mode == "newest":
        matched.sort(
            key=lambda r: (
                (r.created_at or datetime.min).isoformat() if r.created_at else "",
                int(r.id or 0),
            ),
            reverse=True,
        )
    elif order_mode == "custom-first":
        matched.sort(key=lambda r: (bool(r.is_system), int(r.sort_order or 100)))

    # Faceted counts. Each dropdown must reflect the OTHER active filter, or the
    # numbers lie ("All themes · 48" while only 4 gym themes are on screen).
    #   categories → scoped by status + search (category is the free axis)
    #   status     → scoped by category + search (status is the free axis)
    def passes_search(row: WebsiteTheme) -> bool:
        if not needle:
            return True
        hay = f"{row.theme_key} {row.label or ''} {row.tag or ''} {row.category or ''}".lower()
        return needle in hay

    def passes_category(row: WebsiteTheme) -> bool:
        return cat in ("", "all") or str(row.category or "school").lower() == cat

    def passes_status(row: WebsiteTheme) -> bool:
        if not state or state in ("", "all"):
            return True
        row_kind = kind(row)
        if state == "custom":
            return not row.is_system
        if state == "attention":
            return not row.is_system and row_kind == "draft"
        if state in ("draft", "verified", "live"):
            return row_kind == state
        return True

    def passes_avail(row: WebsiteTheme) -> bool:
        if avail not in ("on", "off", "enabled", "disabled", "live", "draft"):
            return True
        want_on = avail in ("on", "enabled", "live")
        return bool(row.is_active) == want_on

    cat_scope = [r for r in rows if passes_search(r) and passes_status(r) and passes_avail(r) and passes_schema(r)]
    status_scope = [r for r in rows if passes_search(r) and passes_category(r) and passes_avail(r) and passes_schema(r)]
    avail_scope = [
        r for r in rows if passes_search(r) and passes_category(r) and passes_status(r) and passes_schema(r)
    ]
    schema_scope = [r for r in rows if passes_search(r) and passes_category(r) and passes_status(r) and passes_avail(r)]

    def status_counts(scope_rows) -> Dict[str, int]:
        return {
            "total": len(scope_rows),
            "active": sum(1 for r in scope_rows if r.is_active),
            "verified": sum(1 for r in scope_rows if kind(r) == "verified"),
            "custom": sum(1 for r in scope_rows if not r.is_system),
            "draft": sum(1 for r in scope_rows if kind(r) == "draft"),
            "attention": sum(1 for r in scope_rows if not r.is_system and kind(r) == "draft"),
        }

    # Header counters stay global (the registry's true size).
    counts = {**status_counts(rows), "categories": {}}
    for r in rows:
        key = str(r.category or "school").lower()
        counts["categories"][key] = counts["categories"].get(key, 0) + 1

    # Dependent facets returned alongside the global header numbers.
    counts["status"] = status_counts(status_scope)
    counts["available"] = {
        "total": len(avail_scope),
        "on": sum(1 for r in avail_scope if r.is_active),
        "off": sum(1 for r in avail_scope if not r.is_active),
    }
    counts["categories_scoped"] = {}
    for r in cat_scope:
        key = str(r.category or "school").lower()
        counts["categories_scoped"][key] = counts["categories_scoped"].get(key, 0) + 1

    # Schema (visual text editor) coverage — 100% match vs not.
    counts["schema"] = {
        "total": len(schema_scope),
        "full": sum(1 for r in schema_scope if schema_score_of(r) >= 100),
        "partial": sum(1 for r in schema_scope if 0 < schema_score_of(r) < 100),
        "unscanned": sum(1 for r in schema_scope if schema_score_of(r) == 0),
        "below": sum(1 for r in schema_scope if schema_score_of(r) < 100),
    }

    def out(row: WebsiteTheme) -> Dict[str, Any]:
        item = _theme_out(row)
        item["in_use"] = int(usage.get(row.theme_key, 0))
        return item

    if not page:
        payload = []
        for i, r in enumerate(matched):
            item = out(r)
            item["position"] = i
            payload.append(item)
        return {
            "themes": payload,
            "layouts": list(THEME_LAYOUTS),
            "total": len(matched),
            "counts": counts,
        }

    size = max(1, min(100, int(page_size or 12)))
    current = max(1, int(page))
    start = (current - 1) * size
    window = matched[start : start + size]
    payload = []
    for i, r in enumerate(window):
        item = out(r)
        item["position"] = start + i
        payload.append(item)
    return {
        "themes": payload,
        "layouts": list(THEME_LAYOUTS),
        "total": len(matched),
        "page": current,
        "page_size": size,
        "total_pages": max(1, (len(matched) + size - 1) // size),
        "counts": counts,
    }


@router.get("/website/admin/themes/schema")
def admin_theme_schema(
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Starter kit for custom themes: allowed sections, design tokens, the
    pre-built schema-compliant layouts, and the build rules."""
    return schema_contract()


@router.get("/website/admin/themes/name-suggestion")
def admin_theme_name_suggestion(
    category: Optional[str] = None,
    count: int = 4,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Guaranteed-unique theme names for the Add Theme wizard."""
    suggestions = _theme_name_suggestions(db, category, count)
    return {
        "suggestions": suggestions,
        "recommended": recommend_blueprint(category),
        "total": int(db.query(func.count(WebsiteTheme.id)).scalar() or 0),
    }


@router.post("/website/admin/themes")
def admin_create_website_theme(
    body: WebsiteThemeIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    label = _clean_theme_label(body.label)
    if not label:
        raise HTTPException(status_code=400, detail="Theme name is required.")
    seed_website_themes(db)
    # Never allow a duplicate label: the console reads names, not keys.
    requested_label = label
    label = _unique_theme_label(db, label)
    taken = {t.theme_key for t in db.query(WebsiteTheme).all()}
    key = (body.key or "").strip().lower()
    if key and not THEME_KEY_RE.match(key):
        raise HTTPException(status_code=400, detail="Theme key must be lowercase letters, numbers or dashes.")
    if not key:
        key = _theme_key_from(label, taken)
    if key in taken:
        raise HTTPException(status_code=409, detail="A theme with this key already exists.")
    max_order = db.query(func.max(WebsiteTheme.sort_order)).scalar() or 0
    design, unknown_sections = _normalize_design(
        body.design,
        body.template or recommend_blueprint(body.category)["template"],
    )
    content: Dict[str, Any] = {}
    try:
        demo = site_categories.CATEGORY_COPY.get((body.category or "school").strip().lower(), {})
        content = {
            "brand_name": demo.get("brand") or label,
            "tagline": demo.get("tagline") or "",
            "hero_title": demo.get("hero_title") or "",
            "hero_subtitle": demo.get("hero_subtitle") or "",
            "about_title": demo.get("about_title") or "",
            "about": demo.get("about") or "",
            "programmes": demo.get("programmes") or [],
            "faqs": demo.get("faqs") or [],
            "stats": demo.get("stats") or [],
            "contact": demo.get("contact") or {},
        }
    except Exception:  # noqa: BLE001
        content = {}
    # Designer-supplied copy wins field-by-field over the industry demo copy, so
    # a theme never previews half-empty just because one field was customised.
    if isinstance(body.content, dict):
        for key, value in body.content.items():
            if value not in (None, "", [], {}):
                content[key] = value
    # Design number: explicit (validated unique) or the next free one.
    _assign_missing_theme_numbers(db)
    taken_nos = {
        int(t.theme_no)
        for t in db.query(WebsiteTheme).filter(WebsiteTheme.theme_no.isnot(None)).all()
    }
    wanted_no = 0
    if body.theme_no is not None:
        try:
            wanted_no = int(body.theme_no)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Design number must be a whole number.")
        if wanted_no < 1:
            raise HTTPException(status_code=400, detail="Design number must be 1 or higher.")
        if wanted_no in taken_nos:
            raise HTTPException(
                status_code=409,
                detail=f"Design #{wanted_no} is already used by another design.",
            )
    theme_no = wanted_no or (max(taken_nos or {0}) + 1)
    row = WebsiteTheme(
        theme_key=key,
        theme_no=theme_no,
        label=label,
        tag=(body.tag or "").strip()[:80],
        layout=_theme_layout(body.layout),
        swatch=_theme_hex(body.swatch, design["colors"]["primary"]),
        accent=_theme_hex(body.accent, design["colors"]["accent"]),
        image=(body.image or "").strip()[:300],
        description=(body.description or "").strip()[:300],
        category=(body.category or "school").strip().lower()[:40],
        source="ai" if (body.source or "").strip().lower() == "ai" else "manual",
        layout_spec_json=json.dumps(design, ensure_ascii=False),
        content_json=json.dumps(content, ensure_ascii=False),
        is_active=bool(body.is_active is not False),
        is_system=False,
        sort_order=int(body.sort_order) if body.sort_order is not None else int(max_order) + 10,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    _theme_module_toggle(db, row.theme_key, bool(row.is_active))
    warnings: List[str] = []
    if unknown_sections:
        warnings.append(
            f"Ignored sections not in the visual-editor schema: {', '.join(sorted(set(unknown_sections)))}"
        )
    if label != requested_label:
        warnings.append(f"Name was already taken — saved as \"{label}\".")
    return {
        "message": "Theme created.",
        "theme": _theme_out(row),
        "renamed_from": requested_label if label != requested_label else None,
        "warnings": warnings,
    }


class AiThemeTextIn(BaseModel):
    """One request = one field (Write with AI) or one whole section (Fill with AI)."""

    fields: List[Dict[str, Any]] = []
    mode: str = "rewrite"  # rewrite | generate | fill
    section: Optional[str] = None
    instruction: Optional[str] = None
    tone: Optional[str] = None
    brand: Optional[str] = None
    category: Optional[str] = None
    language: Optional[str] = None
    context: Optional[str] = None


def _clean_ai_fields(raw: Any) -> List[Dict[str, str]]:
    """Whitelist what the browser may send — key/label/kind/current only."""
    rows: List[Dict[str, str]] = []
    if not isinstance(raw, list):
        return rows
    for item in raw[:12]:
        if not isinstance(item, dict):
            continue
        key = str(item.get("key") or "").strip()[:160]
        if not key:
            continue
        kind = str(item.get("kind") or "text").strip().lower()
        rows.append(
            {
                "key": key,
                "label": str(item.get("label") or key).strip()[:120],
                "kind": kind if kind in ("text", "longtext", "list") else "text",
                "current": str(item.get("current") or "").strip()[:600],
            }
        )
    return rows


def _theme_brand_context(row: WebsiteTheme) -> str:
    """Small factual brief the model can rely on — never invented contacts."""
    content = _safe_json_obj(row.content_json)
    contact = content.get("contact") if isinstance(content.get("contact"), dict) else {}
    bits: List[str] = []
    brand = str(content.get("brand_name") or "").strip()
    if brand:
        bits.append(f"brand_name={brand}")
    tag = str(row.tag or "").strip()
    if tag:
        bits.append(f"tag/board={tag}")
    if row.description:
        bits.append(f"tagline={str(row.description)[:160]}")
    for k in ("phone", "email", "address", "city", "school_hours"):
        val = str(content.get(k) or contact.get(k) or "").strip()
        if val and k in ("city", "school_hours"):
            bits.append(f"{k}={val}")
    return "; ".join(bits)[:600]


@router.post("/website/admin/themes/{theme_id}/ai-text")
async def admin_theme_ai_text(
    theme_id: int,
    body: AiThemeTextIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Write / rewrite / fill website copy for a theme using the platform AI key."""
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    fields = _clean_ai_fields(body.fields)
    if not fields:
        raise HTTPException(status_code=400, detail="Pick at least one field to write.")
    mode = (body.mode or "rewrite").strip().lower()
    if mode not in ("rewrite", "generate", "fill"):
        mode = "rewrite"
    conf = _get_ai_config(db)
    api_key, base_url, model = _resolve_ai_call(conf)
    payload = {
        "category": (body.category or row.category or "school").strip().lower(),
        "brand": (body.brand or "").strip() or _safe_json_obj(row.content_json).get("brand_name") or row.label,
        "section": (body.section or "General").strip(),
        "tone": (body.tone or "").strip(),
        "mode": mode,
        "instruction": (body.instruction or "").strip(),
        "language": (body.language or "").strip(),
        "context": (body.context or "").strip() or _theme_brand_context(row),
        "fields": fields,
    }
    try:
        values = await compose_field_copy(api_key, base_url, model, payload)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    if not values:
        raise HTTPException(status_code=502, detail="AI returned no usable text. Try again.")
    return {"mode": mode, "values": values}


@router.post("/website/ai/site-text", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("ai_studio"))])
async def client_site_ai_text(
    body: AiThemeTextIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Same Write/Fill with AI, for a school editing its own live website."""
    fields = _clean_ai_fields(body.fields)
    if not fields:
        raise HTTPException(status_code=400, detail="Pick at least one field to write.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    category = (body.category or getattr(current, "category", "") or "school").strip().lower()
    controls = _clean_theme_controls(_json_safe(getattr(site, "theme_controls_json", "{}"))) if site else {}
    brand = (
        (body.brand or "").strip()
        or (controls.get("texts") or {}).get("brand_name")
        or getattr(current, "school_name", "")
        or ""
    )
    mode = (body.mode or "rewrite").strip().lower()
    if mode not in ("rewrite", "generate", "fill"):
        mode = "rewrite"
    conf = _get_ai_config(db)
    build = _get_build_row(db, current.id)
    _roll_quota(build)
    if int(build.rewrites_used or 0) >= AI_REWRITE_DAILY_LIMIT:
        raise HTTPException(
            status_code=429,
            detail=f"Daily AI edit limit reached ({AI_REWRITE_DAILY_LIMIT} per day). Try again tomorrow.",
        )
    _plan_ai_gate(db, current)
    api_key, base_url, model = _resolve_ai_call(conf)
    payload = {
        "category": category,
        "brand": brand,
        "section": (body.section or "General").strip(),
        "tone": (body.tone or "").strip(),
        "mode": mode,
        "instruction": (body.instruction or "").strip(),
        "language": (body.language or "").strip(),
        "context": (body.context or "").strip(),
        "fields": fields,
    }
    try:
        values = await compose_field_copy(api_key, base_url, model, payload)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    if not values:
        raise HTTPException(status_code=502, detail="AI returned no usable text. Try again.")
    build.rewrites_used = int(build.rewrites_used or 0) + 1
    build.rewrite_date = _utc_day()
    db.commit()
    return {"mode": mode, "values": values}


@router.post("/website/admin/clients/{school_id}/ai-site-text")
async def admin_client_site_ai_text(
    school_id: int,
    body: AiThemeTextIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_ai_studio")),
):
    """Write / fill copy on a client's live website (Super Admin → Client Control)."""
    school = _lock_target_school(db, school_id)
    fields = _clean_ai_fields(body.fields)
    if not fields:
        raise HTTPException(status_code=400, detail="Pick at least one field to write.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    controls = _clean_theme_controls(_json_safe(getattr(site, "theme_controls_json", "{}"))) if site else {}
    brand = (
        (body.brand or "").strip()
        or (controls.get("texts") or {}).get("brand_name")
        or getattr(school, "school_name", "")
        or ""
    )
    category = (body.category or getattr(school, "category", "") or "school").strip().lower()
    mode = (body.mode or "rewrite").strip().lower()
    if mode not in ("rewrite", "generate", "fill"):
        mode = "rewrite"
    conf = _get_ai_config(db)
    api_key, base_url, model = _resolve_ai_call(conf)
    payload = {
        "category": category,
        "brand": brand,
        "section": (body.section or "General").strip(),
        "tone": (body.tone or "").strip(),
        "mode": mode,
        "instruction": (body.instruction or "").strip(),
        "language": (body.language or "").strip(),
        "context": (body.context or "").strip(),
        "fields": fields,
    }
    try:
        values = await compose_field_copy(api_key, base_url, model, payload)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    if not values:
        raise HTTPException(status_code=502, detail="AI returned no usable text. Try again.")
    return {"mode": mode, "values": values}


@router.put("/website/admin/themes/{theme_id}")
def admin_update_website_theme(
    theme_id: int,
    body: WebsiteThemeUpdateIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    fields = body.model_fields_set
    if "theme_no" in fields and body.theme_no is not None:
        try:
            wanted = int(body.theme_no)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Design number must be a whole number.")
        if wanted < 1:
            raise HTTPException(status_code=400, detail="Design number must be 1 or higher.")
        clash = (
            db.query(WebsiteTheme)
            .filter(WebsiteTheme.theme_no == wanted, WebsiteTheme.id != row.id)
            .first()
        )
        if clash:
            raise HTTPException(
                status_code=409,
                detail=f"Design #{wanted} is already used by another design.",
            )
        row.theme_no = wanted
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
    warnings: List[str] = []
    if "design" in fields and body.design is not None:
        design, unknown_sections = _normalize_design(body.design)
        row.layout_spec_json = json.dumps(design, ensure_ascii=False)
        if unknown_sections:
            warnings.append(
                f"Ignored sections not in the visual-editor schema: {', '.join(sorted(set(unknown_sections)))}"
            )
    if "content" in fields and body.content is not None:
        content = body.content if isinstance(body.content, dict) else {}
        # Keep the repeatable groups in the SAME shape a live site stores, so one
        # renderer and one editor handle both a template and a tenant page.
        if "collections" in content:
            content = {**content, "collections": _clean_collections(content.get("collections"))}
        if "collections_removed" in content:
            content = {
                **content,
                "collections_removed": _clean_collections_removed(content.get("collections_removed")),
            }
        # Custom sections added in the preview editor: the same sanitiser as a
        # live site, so a theme template stores the widgets it renders.
        if isinstance(content.get("blocks"), list):
            content = {**content, "blocks": _clean_blocks(content.get("blocks"))}
        if isinstance(content.get("page_blocks"), dict):
            content = {
                **content,
                "page_blocks": {
                    page: _clean_blocks(rows)
                    for page, rows in list(content["page_blocks"].items())[:12]
                },
            }
        row.content_json = json.dumps(content, ensure_ascii=False)
    if "is_active" in fields and body.is_active is not None:
        if body.is_active and (row.schema_status or "draft") != "verified":
            raise HTTPException(
                status_code=400,
                detail="Theme must pass the 100% visual-editor check before going live.",
            )
        row.is_active = bool(body.is_active)
    if "sort_order" in fields and body.sort_order is not None:
        row.sort_order = int(body.sort_order)
    # The SaaS landing page is registered as a theme: editing that theme's copy
    # must drive the public site, exactly like My Website does.
    if row.theme_key == platform_theme.PLATFORM_THEME_KEY and "content" in fields:
        _apply_platform_theme_to_saas(db, _safe_json_obj(row.content_json), commit=False)
    db.commit()
    db.refresh(row)
    if "is_active" in fields:
        _theme_module_toggle(db, row.theme_key, bool(row.is_active))
    return {"message": "Theme updated.", "theme": _theme_out(row), "warnings": warnings}


@router.put("/website/admin/themes/{theme_id}/schema-check")
def admin_schema_check_theme(
    theme_id: int,
    body: WebsiteThemeSchemaCheckIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Stamp the runtime editable-coverage result. Only 100% becomes `verified`
    (the single state allowed to go Live)."""
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    score = max(0, min(100, int(body.score or 0)))
    row.schema_score = score
    row.schema_status = "verified" if score == 100 else "draft"
    row.schema_checked_at = datetime.now(timezone.utc)
    # Verification is a privilege, not a backdoor: a theme that is somehow Live
    # while failing the check is pulled back to Draft.
    if score < 100 and row.is_active:
        row.is_active = False
        _theme_module_toggle(db, row.theme_key, False)
    db.commit()
    db.refresh(row)
    return {"message": "Schema check saved.", "theme": _theme_out(row)}


@router.post("/website/admin/themes/{theme_id}/schema-fix")
async def admin_theme_schema_fix(
    theme_id: int,
    body: WebsiteThemeSchemaFixIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """One-click "Fix with AI": regenerate the failing sections' copy against the
    editable schema and store it as editable `texts` overrides, so a re-scan
    shows the section fully editable. The theme still needs a re-run of the
    checker (and a 100% score) before it can go Live."""
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    content = _safe_json_obj(row.content_json)
    sections = [s for s in (body.sections or []) if SECTION_TEXT_KEYS.get(s)]
    if not sections:
        spec = _safe_json_obj(row.layout_spec_json)
        sections = [s for s in (spec.get("sections") or []) if SECTION_TEXT_KEYS.get(s)]
    if not sections:
        raise HTTPException(status_code=400, detail="No fixable sections found on this theme.")

    fields: List[Dict[str, str]] = []
    seen = set()
    for sec in sections:
        for key in SECTION_TEXT_KEYS[sec]:
            if key in seen:
                continue
            seen.add(key)
            fields.append(
                {
                    "key": f"theme_controls.texts.{key}",
                    "label": key,
                    "kind": "longtext" if any(t in key for t in ("subtitle", "description", "message", "intro")) else "text",
                }
            )
    conf = _get_ai_config(db)
    api_key, base_url, model = _resolve_ai_call(conf)
    payload = {
        "category": (body.category or row.category or "school").strip().lower(),
        "brand": str(content.get("brand_name") or row.label or ""),
        "section": ", ".join(sections),
        "tone": "",
        "mode": "generate",
        "instruction": (
            "Complete the theme sections so every visual text matches the editable schema "
            "and reads like publish-ready website copy for this school."
        ),
        "language": "",
        "context": _theme_brand_context(row),
        "fields": fields,
    }
    try:
        values = await compose_field_copy(api_key, base_url, model, payload)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)[:400])
    texts = dict(content.get("texts") or {})
    applied = 0
    for k, v in (values or {}).items():
        base = str(k).replace("theme_controls.texts.", "", 1)
        if base and str(v).strip():
            texts[base] = str(v).strip()
            applied += 1
    if not applied:
        raise HTTPException(status_code=502, detail="AI returned no usable copy. Try again.")
    content["texts"] = texts
    row.content_json = json.dumps(content, ensure_ascii=False)
    # Content changed → the stored score is stale until the checker re-runs.
    row.schema_status = "draft"
    db.commit()
    db.refresh(row)
    return {"message": f"{applied} fields fixed with AI — re-run the checker to verify.", "theme": _theme_out(row)}


@router.post("/website/admin/themes/reorder")
def admin_reorder_website_themes(
    body: WebsiteThemeOrderIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    seed_website_themes(db)
    rows = {t.theme_key: t for t in db.query(WebsiteTheme).all()}
    if body.key:
        ordered = [t.theme_key for t in _theme_rows(db)]
        if body.key not in rows:
            raise HTTPException(status_code=404, detail="Theme not found.")
        idx = ordered.index(body.key)
        target = idx + (1 if int(body.direction or 1) > 0 else -1)
        if 0 <= target < len(ordered):
            ordered[idx], ordered[target] = ordered[target], ordered[idx]
            for pos, key in enumerate(ordered):
                rows[key].sort_order = (pos + 1) * 10
            db.commit()
        return {"message": "Theme order saved.", "themes": [_theme_out(t) for t in _theme_rows(db)]}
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
    _: dict = Depends(require_admin_perm("manage_themes")),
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


@router.post("/website/admin/themes/{theme_id}/duplicate")
def admin_duplicate_website_theme(
    theme_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Clone a theme (design + all copy/overrides/pages) as a new Draft.

    The copy starts unpublished and unverified: clients only ever see themes that
    passed the 100% visual-editor check and were switched Live, so duplicating is
    always a safe, side-effect-free operation on the live catalogue.
    """
    row = db.query(WebsiteTheme).filter(WebsiteTheme.id == theme_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    # The SaaS landing page is not a school design: its copy is the marketing site
    # itself, so a copy would be a second, unsynced owner of the same content.
    if row.theme_key == platform_theme.PLATFORM_THEME_KEY:
        raise HTTPException(
            status_code=400,
            detail="The platform landing-page theme cannot be duplicated.",
        )
    seed_website_themes(db)
    _assign_missing_theme_numbers(db)

    label = _unique_theme_label(db, f"{row.label or 'Theme'} Copy")
    taken = {t.theme_key for t in db.query(WebsiteTheme).all()}
    key = _theme_key_from(label, taken)
    taken_nos = {
        int(t.theme_no)
        for t in db.query(WebsiteTheme).filter(WebsiteTheme.theme_no.isnot(None)).all()
    }
    theme_no = max(taken_nos or {0}) + 1
    max_order = db.query(func.max(WebsiteTheme.sort_order)).scalar() or 0

    clone = WebsiteTheme(
        theme_key=key,
        theme_no=theme_no,
        label=label,
        tag=(row.tag or "").strip()[:80],
        layout=_theme_layout(row.layout),
        swatch=row.swatch or "#00703c",
        accent=row.accent or "#facc15",
        image=(row.image or "").strip()[:300],
        description=(row.description or "").strip()[:300],
        category=(row.category or "school").strip().lower()[:40],
        source="manual",
        layout_spec_json=row.layout_spec_json or "{}",
        content_json=row.content_json or "{}",
        # A copy must earn its own verification before it can serve clients.
        schema_status="draft",
        schema_score=0,
        schema_checked_at=None,
        is_active=False,
        is_system=False,
        sort_order=int(max_order) + 10,
    )
    db.add(clone)
    db.commit()
    db.refresh(clone)
    _theme_module_toggle(db, clone.theme_key, False)
    return {
        "message": f"“{clone.label}” created as a draft copy.",
        "theme": _theme_out(clone),
        "copied_from": row.theme_key,
    }


@router.get("/website/admin/themes/by-key/{theme_key}")
def admin_get_website_theme_by_key(
    theme_key: str,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Builder payload for ANY theme key, drafts (and off/legacy rows) included.

    `/public/theme-samples` only serves the catalogue, so a theme a Super Admin is
    still building — or reopened from an older link — would dead-end with
    "Theme not found" in the visual editor. Same response shape as the public
    sample, so the preview page needs no second code path.
    """
    try:
        return get_public_theme_sample(theme_key, db)
    except HTTPException:
        raise HTTPException(status_code=404, detail="Theme not found.")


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
        plan_code=(body.plan_code or "").strip().lower()[:40],
        source=(body.source or "demo").strip().lower()[:40] or "demo",
        notes=(body.note or "").strip()[:2000],
        status="new",
    )
    db.add(item)
    db.commit()
    db.refresh(item)

    # Platform's own enquiry (owner_key "platform"): instant reply + drip, so a
    # demo request from the marketing site is never left unanswered.
    try:
        from app.core.jobs import notify_async

        notify_async(
            None,
            name=item.name,
            email=item.email,
            phone=item.phone,
            source="saas_demo",
            source_id=item.id,
            summary=(
                f"Demo request · {item.school_name or 'business'} · {item.category or ''}"
                + (f" · plan {item.plan_code}" if item.plan_code else "")
            ).strip(),
        )
    except Exception:  # noqa: BLE001
        pass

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
    theme_row = _ensure_platform_theme(db)
    return {
        "content": content,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
        "theme": _theme_out(theme_row) if theme_row else None,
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
        if isinstance(section_data, dict):
            target = current.get(section_key)
            if not isinstance(target, dict):
                target = {}
            target.update(section_data)
            current[section_key] = target
        elif section_key == "nav_order" and isinstance(section_data, list):
            current["nav_order"] = [item for item in section_data if isinstance(item, str)]
    if isinstance(current.get("brand"), dict):
        current["brand"]["theme"] = _normalize_platform_theme(current["brand"].get("theme"))

    serialized = json.dumps(current, ensure_ascii=False)
    if not row:
        row = SaasSiteContent(site_key="main", content_json=serialized)
        db.add(row)
    else:
        row.content_json = serialized
    theme_row = _sync_platform_theme_from_saas(db, current)
    db.commit()
    db.refresh(row)
    return {
        "content": current,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "theme": _theme_out(theme_row) if theme_row else None,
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
    theme_row = _sync_platform_theme_from_saas(db, fresh)
    db.commit()
    db.refresh(row)
    return {
        "content": fresh,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "theme": _theme_out(theme_row) if theme_row else None,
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
                "plan_code": getattr(r, "plan_code", "") or "",
                "source": getattr(r, "source", "") or "demo",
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
    role_id: Optional[int] = None
    permissions: Optional[Dict[str, bool]] = None


class TeamMemberUpdateIn(BaseModel):
    name: Optional[str] = None
    role_label: Optional[str] = None
    role_id: Optional[int] = None
    permissions: Optional[Dict[str, bool]] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None


def _member_out(m: AdminTeamMember, db: Optional[Session] = None) -> dict:
    role = None
    if db is not None and getattr(m, "role_id", None):
        row = db.query(Role).filter(Role.id == m.role_id).first()
        if row is not None:
            role = {"id": row.id, "slug": row.slug, "name": row.name, "is_system": bool(row.is_system)}
    return {
        "id": m.id,
        "name": m.name,
        "email": m.email,
        "role_label": m.role_label or "manager",
        "role_id": getattr(m, "role_id", None),
        "role": role,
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
    platform_roles = [
        r
        for r in db.query(Role).filter(Role.school_id.is_(None)).order_by(Role.is_system.desc(), Role.slug.asc()).all()
        if _is_platform_role(db, r)
    ]
    return {
        "items": [_member_out(r, db) for r in rows],
        "presets": ROLE_PERM_PRESETS,
        "roles": [
            {"id": r.id, "slug": r.slug, "name": r.name, "is_system": bool(r.is_system)}
            for r in platform_roles
        ],
    }


PLATFORM_CODE_PREFIXES = ("platform.", "audit.", "settings.")


def _is_platform_role(db: Session, role) -> bool:
    """A platform role grants only platform-catalog codes — never tenant ones.

    Tenant roles share `school_id = NULL` when they are global system roles, so
    checking the slug family plus the granted codes is what keeps a tenant role
    from being bound to a platform team member.
    """
    if role is None or role.school_id is not None:
        return False
    if (role.slug or "").startswith("platform_"):
        return True
    codes = [
        row.permission_code
        for row in db.query(RolePermission).filter(RolePermission.role_id == role.id).all()
    ]
    return bool(codes) and all(code.startswith(PLATFORM_CODE_PREFIXES) for code in codes)


def _resolve_role_id(db: Session, role_id: Optional[int]) -> Optional[int]:
    """Only a platform-scope role may be bound to a platform team member."""
    if not role_id:
        return None
    row = db.query(Role).filter(Role.id == int(role_id)).first()
    if row is None or not _is_platform_role(db, row):
        raise HTTPException(status_code=400, detail="Unknown platform role.")
    return row.id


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
        role_id=_resolve_role_id(db, body.role_id),
        permissions_json=json.dumps(perms),
        is_active=True,
    )
    db.add(member)
    db.commit()
    db.refresh(member)
    return _member_out(member, db)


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
    if "role_id" in getattr(body, "model_fields_set", set()):
        member.role_id = _resolve_role_id(db, body.role_id)
    if body.is_active is not None:
        member.is_active = bool(body.is_active)
    if body.password is not None and body.password.strip():
        if len(body.password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        member.password_hash = hash_password(body.password.strip())
    db.commit()
    db.refresh(member)
    return _member_out(member, db)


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
        "team_members": [_member_out(m, db) for m in db.query(AdminTeamMember).all()],
    }


# ================= SUPER ADMIN: CLIENT ACCESS / USER CONTROL =================

# Designations + presets come from the RBAC catalogue (`db/auth_seed.py` via
# `core/perm_codes.py`). A local copy here used to disagree with the login path
# (`viewer` was all-False here and read-only-capable there), so the very same
# user saw two different sidebars depending on which screen resolved them.
CLIENT_DESIGNATIONS = {row["id"]: row["label"] for row in tenant_designations()}

DESIGNATION_PRESETS = tenant_role_presets()


class ClientStaffUpdateIn(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    role_label: Optional[str] = None
    role_id: Optional[int] = None
    permission_codes: Optional[List[str]] = None
    subject: Optional[str] = None
    password: Optional[str] = None
    is_active: Optional[bool] = None
    permissions: Optional[Dict[str, Any]] = None


class ClientStatusIn(BaseModel):
    is_active: bool


def _staff_out(m: SchoolStaffMember, school: Optional[School] = None, db: Optional[Session] = None) -> dict:
    perms: Dict[str, Any] = {}
    try:
        raw = json.loads(m.permissions_json or "{}")
        if isinstance(raw, dict):
            perms = {str(k): bool(v) for k, v in raw.items()}
    except Exception:
        perms = {}
    role = None
    codes: list[str] = []
    if db is not None:
        access = school_staff_access(db, m)
        perms = access["permissions"]
        codes = access["codes"]
        if getattr(m, "role_id", None):
            role = db.query(Role).filter(Role.id == m.role_id).first()
    else:
        try:
            raw_codes = json.loads(getattr(m, "permission_codes_json", "[]") or "[]")
            codes = [str(c) for c in raw_codes] if isinstance(raw_codes, list) else []
        except Exception:
            codes = []
    return {
        "user_id": m.id,
        "user_key": f"s{m.id}",
        "school_id": m.school_id,
        "school_name": school.school_name if school else "",
        "name": m.name,
        "email": m.email or "",
        "phone": m.phone or "",
        "designation": m.role_label or "",
        "designation_label": (role.name if role else CLIENT_DESIGNATIONS.get(m.role_label or "", m.role_label or "")),
        "role_id": getattr(m, "role_id", None),
        "role_name": role.name if role else "",
        "permission_codes": codes,
        "department": m.subject or "",
        "permissions": perms,
        "can_read": True,
        "can_write": bool(perms.get("manage_attendance") or perms.get("manage_materials") or perms.get("manage_students") or perms.get("manage_fees")),
        "can_update": bool(perms.get("manage_students") or perms.get("manage_website")),
        "can_delete": "auth.users.manage" in (codes or []),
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
        staff_by_school.setdefault(m.school_id, []).append(
            _staff_out(m, school_map.get(m.school_id), db)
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
                    "board": sch.board or (
                        "CBSE"
                        if (getattr(sch, "business_category", "") or "school") in ("school", "coaching", "university")
                        else ""
                    ),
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
                    "dns_target": (site.dns_target if site else _platform_cname()) or _platform_cname(),
                    "dns_verified_at": site.dns_verified_at.isoformat() if site and site.dns_verified_at else None,
                    "dns_last_check": _json_safe(site.dns_last_check_json) if site else {},
                    "gallery_photo_limit": int(site.gallery_photo_limit or 50) if site else 50,
                    "gallery_video_limit": int(site.gallery_video_limit or 50) if site else 50,
                    "portfolio_visible": bool(site.portfolio_visible) if site else False,
                    "portfolio_theme": (site.portfolio_theme or "") if site else "",
                    "featured_rank": int(getattr(site, "featured_rank", 0) or 0) if site else 0,
                    "social": _json_safe(site.social_json) if site else {},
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
    if body.subject is not None:
        m.subject = body.subject.strip()[:80]
    if (
        body.role_label is not None
        or body.role_id is not None
        or body.permission_codes is not None
        or body.permissions is not None
    ):
        from app.api.v1.school_team import _apply_access, _vocab

        school = db.query(School).filter(School.id == m.school_id).first()
        if not school:
            raise HTTPException(status_code=404, detail="Client school not found.")
        _apply_access(
            db,
            school,
            m,
            _vocab(db, school),
            role_id=body.role_id if body.role_id is not None else m.role_id,
            role_label=body.role_label,
            permission_codes=body.permission_codes,
            permissions=body.permissions,
        )
    if body.is_active is not None:
        m.is_active = bool(body.is_active)
    if body.password:
        if len(body.password) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
        m.password_hash = hash_password(body.password)
    db.commit()
    db.refresh(m)
    school = db.query(School).filter(School.id == m.school_id).first()
    return _staff_out(m, school, db)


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


class BulkDeleteClientsIn(BaseModel):
    """Ids ticked in the Clients list. Bounded: a mass wipe must be deliberate."""

    school_ids: List[int] = []


@router.post("/website/admin/clients/bulk-delete")
def admin_bulk_delete_clients(
    body: BulkDeleteClientsIn,
    request: Request,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Permanently remove several test clients in one call.

    Declared before `/{school_id}` so "bulk-delete" is never parsed as an id.
    The demo tenants and the platform account are refused by the purge guard, so
    a select-all can never take the public demo logins down.
    """
    from app.core.tenant_purge import purge_many

    ids = [int(i) for i in (body.school_ids or []) if str(i).strip()]
    if not ids:
        raise HTTPException(status_code=400, detail="Select at least one client to delete.")
    if len(ids) > 200:
        raise HTTPException(status_code=400, detail="Delete at most 200 clients per request.")
    # Dedupe while keeping order, so the response mirrors what was ticked.
    ids = list(dict.fromkeys(ids))

    result = purge_many(db, ids)
    write_audit(
        db,
        "admin.clients.bulk_deleted",
        target=f"{result['count']} clients",
        ip=(request.client.host if request.client else "")[:60],
        meta={
            "deleted": result["deleted"],
            "skipped": result["skipped"],
        },
    )
    db.commit()
    return result


@router.delete("/website/admin/clients/{school_id}")
def admin_delete_client_school(
    school_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Permanently remove a client school and every record that belongs to it."""
    from app.core.tenant_purge import guard_reason, purge_tenant

    school = db.query(School).filter(School.id == school_id).first()
    reason = guard_reason(school)
    if reason == "not_found":
        raise HTTPException(status_code=404, detail="Client school not found.")
    if reason == "protected:platform":
        raise HTTPException(status_code=400, detail="The platform account cannot be deleted.")
    if reason == "protected:demo":
        raise HTTPException(status_code=400, detail="Demo clients cannot be deleted.")

    result = purge_tenant(db, school_id)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail="Client school not found.")
    db.commit()

    write_audit(
        db,
        "admin.client.deleted",
        school_id=school_id,
        target=f"school:{school_id}",
        ip=(request.client.host if request.client else "")[:60],
        meta={
            "school_name": result.get("school_name"),
            "email": result.get("email"),
            "counts": result.get("counts"),
        },
    )
    db.commit()
    return {
        "deleted": True,
        "id": school_id,
        "school_name": result.get("school_name"),
        "removed": result.get("counts"),
    }


class ClientPortfolioIn(BaseModel):
    # None = leave the portfolio toggle untouched (ranking only changes the strip).
    visible: Optional[bool] = None
    theme_key: Optional[str] = ""
    # Home trust strip position (0 = not featured, 1 = first card).
    featured_rank: Optional[int] = None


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

    if body.visible is not None:
        site.portfolio_visible = bool(body.visible)
    if body.theme_key:
        site.portfolio_theme = _normalize_theme(body.theme_key, db, include_inactive=True)[:80]
    if body.featured_rank is not None:
        try:
            rank = int(body.featured_rank)
        except (TypeError, ValueError):
            rank = 0
        site.featured_rank = rank if 1 <= rank <= 9 else 0
    db.commit()
    return {
        "school_id": school.id,
        "slug": site.slug,
        "portfolio_visible": bool(site.portfolio_visible),
        "portfolio_theme": site.portfolio_theme or "",
        "featured_rank": int(getattr(site, "featured_rank", 0) or 0),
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
    board: Optional[str] = None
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
    linkedin_url: Optional[str] = ""
    twitter_url: Optional[str] = ""
    # Free-form list: [{"network": "facebook", "url": "https://..."}] — any number of links.
    social_links: Optional[List[Dict[str, str]]] = None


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
    # Add/remove social rows straight from the client profile pane.
    social_links: Optional[List[Dict[str, str]]] = None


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
    owner_email = (email or school.email or "").strip().lower()
    # Owner identity only. A staff AuthUser can share school_id and must not
    # receive the owner's email or password.
    user = None
    if owner_email:
        user = (
            db.query(AuthUser)
            .filter(AuthUser.email == owner_email, AuthUser.staff_member_id.is_(None))
            .first()
        )
    if user is None:
        user = (
            db.query(AuthUser)
            .filter(AuthUser.school_id == school.id, AuthUser.staff_member_id.is_(None))
            .first()
        )

    if user is not None and email and user.email != email:
        user.email = email
        result["auth_user"] = True

    if user is not None and password:
        user.perms_version = (user.perms_version or 1) + 1
        result["auth_user"] = True

    if fb.is_configured() and owner_email:
        uid = ""
        if user is not None and user.firebase_uid and not str(user.firebase_uid).startswith("legacy:"):
            uid = user.firebase_uid
        if not uid:
            uid = ((fb.get_user_by_email(owner_email) or {}).get("uid") or "")
        if email and uid:
            result["firebase"] = bool(fb.set_email(uid, email)) or result["firebase"]
        if password:
            if uid:
                result["firebase"] = bool(fb.set_password(uid, password))
            else:
                created = fb.create_user(owner_email, password) or ""
                result["firebase"] = bool(created)
                uid = created
        if user is not None and uid and user.firebase_uid != uid:
            user.firebase_uid = uid
            result["auth_user"] = True
    return result


def _digits(n: int) -> str:
    return "".join(str(uuid.uuid4().int)[i] for i in range(n))


def _email_taken(db: Session, email: str) -> bool:
    return bool(
        db.query(School).filter(School.email == email).first()
        or db.query(AdminTeamMember).filter(AdminTeamMember.email == email).first()
        or db.query(SchoolStaffMember).filter(SchoolStaffMember.email == email).first()
    )


def _site_seed_values(
    db: Session,
    school: School,
    *,
    brand_name: str = "",
    theme_key: str = "",
    tagline: str = "",
    hero_title: str = "",
    hero_subtitle: str = "",
    logo_url: str = "",
    address: str = "",
    school_hours: str = "",
    whatsapp: str = "",
    social: Optional[dict] = None,
    admission_session: str = "",
    classes_offered: str = "",
    board: str = "",
) -> Dict[str, Any]:
    """Every website field derivable from the tenant record, for one category.

    Kept separate from the row write so the same values serve both a brand-new
    site and the `only_empty` backfill (which must never overwrite client edits).
    """
    cat_key = (getattr(school, "business_category", "") or "school").strip().lower()
    if cat_key not in site_categories.CATEGORY_KEYS:
        cat_key = "school"
    cat_copy = site_categories.CATEGORY_COPY.get(cat_key, {})
    cat_leader = site_categories.LEADER_COPY.get(cat_key, {})
    is_edu = cat_key in ("school", "coaching", "university")

    brand = (brand_name or "").strip()[:180] or (school.school_name or "").strip()
    city = (getattr(school, "city", "") or "").strip()[:100]
    owner = (getattr(school, "principal_name", "") or "").strip()[:120]
    email = (getattr(school, "email", "") or "").strip()[:160]
    phone = (getattr(school, "phone", "") or "").strip()[:40]

    # Never hand a school theme to a tax/gym/hospital client: fall back to the
    # first active theme of the client's own category.
    resolved_theme = _normalize_theme(theme_key or "", db, include_inactive=True)
    theme_row = _theme_by_key(db, resolved_theme)
    if not theme_key or (theme_row is not None and (theme_row.category or "school") != cat_key):
        resolved_theme = _default_theme_for_category(db, cat_key) or resolved_theme

    site_board = (board or "").strip()[:80] or ((school.board or "CBSE").strip() if is_edu else "")
    if not is_edu:
        site_board = ""
    classes = (classes_offered or "").strip()[:200] or ("Playway to Class VIII" if is_edu else "")
    hours = (school_hours or "").strip()[:140] or (
        "Mon – Sat · 8:00 AM – 2:30 PM" if is_edu else "Mon – Sat · 10:00 AM – 7:00 PM"
    )
    addr = (address or "").strip()[:300] or city
    cat_label = site_categories.CATEGORY_BY_KEY.get(cat_key, {}).get("label") or "Our team"

    links: Dict[str, str] = {}
    for key, val in (social or {}).items():
        url = _normalize_social_url(val)
        net = str(key or "").strip().lower()[:30]
        if net and url:
            links[net] = url

    if (tagline or "").strip():
        auto_tagline = tagline.strip()[:220]
    elif site_board:
        auto_tagline = f"{site_board}-affiliated campus{(' in ' + city) if city else ''}"
    else:
        auto_tagline = f"{cat_label}{(' in ' + city) if city else ''}"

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
    sample_brand = str(cat_copy.get("brand") or "")
    sample_short = sample_brand.split(" ")[0] if len(sample_brand.split(" ")[0]) >= 4 else ""

    def _repl(text):
        out = str(text or "")
        for needle in (sample_brand, sample_short):
            if needle:
                out = out.replace(needle, brand)
        return out.replace("{brand}", brand).replace("{city}", city)

    faqs: List[Dict[str, Any]] = []
    if cat_copy:
        auto_tagline = (tagline or "").strip()[:220] or _repl(cat_copy.get("tagline") or auto_tagline)[:220]
        programs = [
            {
                **p,
                "title": _repl(p.get("title")),
                "description": _repl(p.get("description")),
                "meta": _repl(p.get("meta")),
            }
            for p in (cat_copy.get("programmes") or programs)
        ]
        classes = (classes_offered or "").strip()[:200] or _repl(
            (cat_copy.get("programmes") or [{}])[0].get("meta") or classes
        )
        # Starter FAQs give the client a populated FAQ section on day one; every
        # row is editable from My Website afterwards.
        for row in cat_copy.get("faqs") or []:
            q = _repl(row.get("question") if isinstance(row, dict) else "").strip()
            a = _repl(row.get("answer") if isinstance(row, dict) else "").strip()
            if q:
                faqs.append({"question": q[:300], "answer": a[:2000]})

    default_hero_title = _repl(cat_copy.get("hero_title") or "").strip() or _repl(f"Welcome to {brand}")
    default_hero_sub = _repl(cat_copy.get("hero_subtitle") or "").strip()
    about_title = _repl(cat_copy.get("about_title") or "").strip() or f"About {brand}"
    about_description = (
        _repl(cat_copy.get("about")).strip()
        if cat_copy.get("about")
        else (
            f"{brand}{(' in ' + city) if city else ''} delivers strong academic foundations, modern classrooms, "
            "dedicated mentorship, and all-round student development."
            if is_edu
            else f"{brand}{(' in ' + city) if city else ''} — {cat_label.lower()} focused on dependable service, "
            "clear communication and long-term relationships."
        )
    )

    return {
        "brand_name": brand,
        "theme_color": resolved_theme,
        "tagline": auto_tagline,
        "hero_title": (hero_title or "").strip()[:240] or default_hero_title,
        "hero_subtitle": (hero_subtitle or "").strip()[:2000]
        or (default_hero_sub if default_hero_sub else f"{cat_label}{(' in ' + city) if city else ''} — {auto_tagline}."),
        "logo_url": (logo_url or "").strip()[:300],
        "board": site_board[:80],
        "admission_session": (admission_session or current_session()).strip()[:40],
        "classes_offered": classes,
        "phone": phone,
        "whatsapp": (whatsapp or "").strip()[:40] or phone,
        "email": email,
        "city": city,
        "address": addr,
        "school_hours": hours,
        "social_json": json.dumps(links),
        "programs_json": json.dumps(programs),
        "faqs_json": json.dumps(faqs),
        "about_title": about_title[:200],
        "about_description": about_description[:4000],
        # Real clients start with NO demo quote / tenure: those are sample-preview
        # copy only and must never appear on a live tenant site.
        "principal_message": "",
        "leader_name": (
            "" if _is_placeholder_principal(owner, school.school_name or "") else owner[:120]
        ),
        "leader_designation": str(
            cat_leader.get("designation") or ("Principal" if is_edu else "Founder")
        )[:120],
        "leader_experience": "",
        "leader_quote": "",
        "review_label": site_categories.REVIEW_LABELS.get(cat_key, "Customers")[:60],
        "years_excellence": "",
    }


# Fields the backfill must never touch: identity, hosting and lifecycle state.
_SEED_PROTECTED_FIELDS = frozenset(
    {"slug", "is_published", "custom_domain", "domain_status", "request_status", "theme_color"}
)


def build_website_for_school(
    db: Session,
    school: School,
    *,
    brand_name: str = "",
    slug: str = "",
    theme_key: str = "",
    tagline: str = "",
    hero_title: str = "",
    hero_subtitle: str = "",
    logo_url: str = "",
    address: str = "",
    school_hours: str = "",
    whatsapp: str = "",
    social: Optional[dict] = None,
    admission_session: str = "",
    classes_offered: str = "",
    board: str = "",
    publish: bool = False,
    only_empty: bool = False,
) -> SchoolWebsite:
    """Create (or fill) the tenant's website from the data they already gave us.

    One builder for every entry point — public signup, Super Admin "new client",
    and the lazy `_admin_ensure_site` paths — so a client never lands on a blank
    school-template form after creating an account.

    `only_empty=True` is the safe backfill mode: it fills blanks on an existing
    site and leaves every field the client already wrote (plus slug, publish
    state, domain and request status) untouched.
    """
    seed_website_themes(db)
    values = _site_seed_values(
        db,
        school,
        brand_name=brand_name,
        theme_key=theme_key,
        tagline=tagline,
        hero_title=hero_title,
        hero_subtitle=hero_subtitle,
        logo_url=logo_url,
        address=address,
        school_hours=school_hours,
        whatsapp=whatsapp,
        social=social,
        admission_session=admission_session,
        classes_offered=classes_offered,
        board=board,
    )

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if site is None:
        brand = values["brand_name"] or school.school_name or f"school-{school.id}"
        desired = (slug or "").strip() or _slugify(brand, f"school-{school.id}")
        site = SchoolWebsite(
            school_id=school.id,
            slug=_unique_slug(db, desired, school.id),
            is_published=bool(publish),
            request_status="published" if publish else "not_requested",
            requested_theme=values["theme_color"],
            **values,
        )
        db.add(site)
        db.flush()
        return site

    if not only_empty:
        for key, val in values.items():
            setattr(site, key, val)
        site.requested_theme = values["theme_color"]
        if publish:
            site.is_published = True
            site.request_status = "published"
        return site

    # Backfill: only blanks, never identity/hosting/lifecycle fields.
    for key, val in values.items():
        if key in _SEED_PROTECTED_FIELDS:
            continue
        current = getattr(site, key, None)
        if isinstance(current, str):
            if current.strip():
                continue
        elif current not in (None, ""):
            continue
        setattr(site, key, val)
    # Theme is a visible design choice a published client may already have made
    # (a school may legitimately run a university design), so backfill never
    # rewrites it — the client can change it from All designs.
    return site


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
    is_edu = cat_key in ("school", "coaching", "university")
    # A board only exists for education clients — never stamp CBSE on a tax/gym/hospital tenant.
    default_board = ((body.board or "").strip() or "CBSE") if is_edu else ""

    school = School(
        school_name=name,
        principal_name=owner,
        email=email,
        password_hash=hash_password(password),
        phone=(body.phone or "").strip()[:40],
        city=(body.city or "").strip()[:100],
        board=default_board[:60],
        role="school",
        business_category=cat_key,
        is_active=True,
    )
    db.add(school)
    db.commit()
    db.refresh(school)

    # Every created tenant lands on the free tier immediately, same as the
    # register endpoint, so the instant-site flow is usable without approval.
    try:
        from app.core import plans as _plans

        _plans.ensure_entry_plan(db, school.id)
    except Exception as exc:  # noqa: BLE001 - signup must not fail on billing setup
        # Not fatal: `/auth/me` provisions the free tier on the first login.
        logger.warning("free plan provisioning failed for school %s: %s", school.id, exc)
        db.rollback()

    # ── Instant website: subdomain + theme + optional publish (demo hosting) ──
    # Always build it: an admin-created client must open My Website prefilled too,
    # not the school-template fallback. Publish stays explicit (default: draft).
    social = {
        "facebook": body.facebook_url,
        "instagram": body.instagram_url,
        "youtube": body.youtube_url,
        "linkedin": body.linkedin_url,
        "twitter": body.twitter_url,
    }
    # Explicit list wins: the New Client editor lets the admin add/remove rows
    # for any network. One live link per network (the footer shows one icon each).
    for row in body.social_links or []:
        if not isinstance(row, dict):
            continue
        net = str(row.get("network") or "").strip().lower()[:30]
        if net:
            social[net] = row.get("url")
    site = build_website_for_school(
        db,
        school,
        brand_name=body.brand_name or "",
        slug=body.slug or "",
        theme_key=body.theme_key or "",
        tagline=body.tagline or "",
        hero_title=body.hero_title or "",
        hero_subtitle=body.hero_subtitle or "",
        logo_url=body.logo_url or "",
        address=body.address or "",
        school_hours=body.school_hours or "",
        whatsapp=body.whatsapp or "",
        social=social,
        admission_session=body.admission_session or "",
        classes_offered=body.classes_offered or "",
        board=body.board or "",
        publish=bool(body.publish),
    )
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
            "board": (school.board or ""),
            "category": (school.business_category or "school"),
            "is_active": bool(school.is_active),
            "student_count": 0,
            "admission_count": 0,
        },
        "login_email": email,
        "temp_password": password,
        "message": f"{school.school_name} created. Share the login credentials with the client.",
    }
    if site is not None:
        data["website"] = _site_out(site, school, db)
        data["subdomain"] = site.slug
        data["subdomain_url"] = _subdomain_url(site.slug)
        data["hosted_url"] = _hosted_url(site.slug, school.business_category)
        data["is_published"] = bool(site.is_published)
        data["message"] = (
            f"{school.school_name} created"
            + (f" and published at {_subdomain_url(site.slug)}" if site.is_published else " with a draft website")
            + ". Share the login credentials with the client."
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
        edu = (body.category or school.business_category or "") in ("school", "coaching", "university")
        school.board = (body.board.strip() or ("CBSE" if edu else ""))[:60]
    if body.affiliation_no is not None:
        school.affiliation_no = body.affiliation_no.strip()[:80]
    if body.school_code is not None:
        school.school_code = body.school_code.strip()[:60]
    if body.category is not None:
        cat = (body.category or "").strip().lower()
        prev = school.business_category or "school"
        school.business_category = cat if cat in site_categories.CATEGORY_KEYS else "school"
        if school.business_category != prev:
            # Category drives the leader block + reviews wording on the live site.
            site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
            if site:
                old_copy = site_categories.LEADER_COPY.get(prev, {})
                new_copy = site_categories.LEADER_COPY.get(school.business_category, {})
                site.review_label = site_categories.REVIEW_LABELS.get(school.business_category, "Customers")[:60]
                if (site.leader_designation or "").strip() in ("", old_copy.get("designation", "")):
                    site.leader_designation = str(new_copy.get("designation") or "")[:120]
                if (site.leader_experience or "").strip() in ("", old_copy.get("experience", "")):
                    site.leader_experience = str(new_copy.get("experience") or "")[:160]
                if (site.principal_message or "").strip() in ("", old_copy.get("message", "")):
                    site.principal_message = str(new_copy.get("message") or "")[:2000]
                    site.leader_quote = str(new_copy.get("message") or "")[:300]
                # A school design must never stay applied to a tax/gym/hospital
                # client: repoint to the first active design of the new category.
                raw_theme = (site.theme_color or "").strip()
                if raw_theme and not _HEX_COLOR_RE.match(raw_theme):
                    current_theme = _theme_by_key(db, raw_theme)
                    if (current_theme is None) or (
                        (current_theme.category or "school") != school.business_category
                    ):
                        default_theme = _default_theme_for_category(db, school.business_category)
                        if default_theme:
                            site.theme_color = default_theme
                            site.requested_theme = default_theme
                            site.portfolio_theme = default_theme
    if body.social_links is not None:
        site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
        if site:
            # The editor loads every existing link and posts the full list back,
            # so this is a replace: rows removed in the UI disappear from the site.
            cleaned_links = {}
            for row in body.social_links:
                if not isinstance(row, dict):
                    continue
                net = str(row.get("network") or "").strip().lower()[:30]
                url = _normalize_social_url(row.get("url"))
                if net and url:
                    cleaned_links[net] = url
            site.social_json = json.dumps(cleaned_links, ensure_ascii=False)
    db.commit()
    db.refresh(school)
    return {
        "id": school.id,
        "school_name": school.school_name,
        "principal_name": school.principal_name,
        "email": school.email,
        "phone": school.phone or "",
        "city": school.city or "",
        "board": school.board or "",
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
    from app.core import plans as _P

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
            # Plan gate: adding a *new* domain spends a domain slot (0 = none).
            if new_domain != prev_domain:
                in_use = (
                    db.query(SchoolWebsite)
                    .filter(
                        SchoolWebsite.school_id == school.id,
                        SchoolWebsite.custom_domain.isnot(None),
                        SchoolWebsite.custom_domain != "",
                    )
                    .count()
                )
                _P.consume(db, school.id, "custom_domain", used=in_use)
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
        new_theme = _normalize_theme(body.theme_color or body.theme_key, db, include_inactive=True)
        prev_row = _theme_by_key(db, site.theme_color)
        new_row = _theme_by_key(db, new_theme)
        school_category = _category_key(getattr(school, "business_category", "") or "")
        prev_category = _category_key((prev_row.category if prev_row else "") or "") or school_category
        new_category = _category_key((new_row.category if new_row else "") or "") or school_category
        site.theme_color = new_theme
        site.requested_theme = site.theme_color
        # Applying a design from another industry must not keep the old
        # industry's uploaded photos on the live site.
        if new_category and prev_category and new_category != prev_category:
            site.theme_images_json = "{}"
            site.portfolio_theme = new_theme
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
        "theme_category": (applied_theme.category if applied_theme else "") or "",
        "theme_swatch": (applied_theme.swatch if applied_theme else "") or "",
        "theme_accent": (applied_theme.accent if applied_theme else "") or "",
        "theme_preview_url": f"{_public_site_path(getattr(school, 'business_category', ''), site.slug)}?preview_theme={site.theme_color}&own=1",
        "gallery_photo_limit": _gallery_limits(site)[0],
        "gallery_video_limit": _gallery_limits(site)[1],
        "dns_record_type": site.dns_record_type or "CNAME",
        "dns_host": site.dns_host or "www",
        "dns_target": site.dns_target or _platform_cname(),
        "dns_verified_at": site.dns_verified_at.isoformat() if site.dns_verified_at else None,
        "message": "Website settings updated.",
    }


class AdminClientDnsIn(BaseModel):
    custom_domain: Optional[str] = None
    dns_record_type: Optional[str] = "CNAME"
    dns_host: Optional[str] = None
    dns_target: Optional[str] = None


class AdminClientDnsApplyIn(BaseModel):
    """Optional overrides; by default the platform's own records are written."""

    records: Optional[list[dict]] = None
    overwrite: bool = False


class AdminClientDnsConnectIn(BaseModel):
    """Connect a client domain. Manual DNS records are the default path."""

    custom_domain: Optional[str] = None
    # `manual` (default) only saves the domain and hands back the records to
    # copy at the registrar. `delegation` additionally creates a platform zone
    # and asks the client to change nameservers — never implied.
    mode: Optional[str] = None
    # Nameserver delegation replaces the client's whole zone. It is only used
    # when the domain has no mail, or the operator explicitly accepted losing it.
    allow_delegation: Optional[bool] = False


def _store_mapping_result(site: SchoolWebsite, mapping: dict, db: Optional[Session] = None) -> None:
    """Persist the Google mapping snapshot next to the DNS check result."""
    try:
        site.domain_mapping_status = str(mapping.get("state") or "none")[:24]
        site.domain_mapping_json = json.dumps(mapping, ensure_ascii=False)[:20000]
        if db is not None:
            db.commit()
    except Exception as exc:  # noqa: BLE001
        logger.warning("could not persist domain mapping state: %s", exc)


def _site_mapping(site: Optional[SchoolWebsite]) -> dict:
    """Last known mapping snapshot (never raises, always shape-stable)."""
    if site is None:
        return {"state": "none", "ready": False, "ssl": "unknown", "message": "", "records": []}
    raw = (getattr(site, "domain_mapping_json", "") or "").strip()
    if raw and raw not in ("{}", "null"):
        try:
            data = json.loads(raw)
            if isinstance(data, dict) and data.get("state"):
                return data
        except Exception:  # noqa: BLE001
            pass
    state = str(getattr(site, "domain_mapping_status", "") or "none")
    return {
        "state": state if state in ("active", "provisioning", "error", "manual", "missing") else "none",
        "ready": state == "active",
        "ssl": {"active": "active", "provisioning": "provisioning", "error": "error"}.get(state, "unknown"),
        "message": "",
        "records": [],
    }


def _domains_summary() -> dict:
    """Automation config snapshot (provider / project / site / fallback records)."""
    try:
        from app.core import domains as _domains

        return _domains.summary()
    except Exception:  # noqa: BLE001
        return {"enabled": False, "problem": "module unavailable", "apex_ips": [], "cname": ""}


def _platform_cname() -> str:
    """CNAME every client points `www` at.

    With hosting automation on this is the provider's own target — for Firebase
    Hosting that is `<site>.web.app`, the exact record Google hands out. A
    deployment that fronts the app with its own load balancer overrides it via
    `SAAS_PLATFORM_CNAME`.
    """
    cfg = get_settings()
    raw = (getattr(cfg, "SAAS_PLATFORM_CNAME", "") or "").strip().lower().rstrip(".")
    if raw:
        return raw
    try:
        from app.core import domains as _domains

        if _domains.record_defaults_enabled():
            mapped = str(_domains.summary().get("cname") or "").strip().lower().rstrip(".")
            if mapped:
                return mapped
    except Exception:  # noqa: BLE001
        pass
    return f"cname.{_root_domain()}"


def _resolve_host(name: str) -> list[str]:
    """Resolve a hostname to a de-duplicated sorted list of IPs."""
    import socket

    try:
        infos = socket.getaddrinfo(name, None)
    except Exception:
        return []
    return sorted({ai[4][0] for ai in infos})


def _doh(name: str, rtype: str) -> list[str]:
    """DNS-over-HTTPS lookup (Cloudflare then Google).

    Returns the `data` of every answer record, so CNAME / TXT / A can all be
    inspected — `socket.getaddrinfo` hides CNAMEs and TXT entirely.
    """
    import httpx

    name = (name or "").strip().lower().rstrip(".")
    if not name:
        return []
    providers = (
        ("https://cloudflare-dns.com/dns-query", {"accept": "application/dns-json"}),
        ("https://dns.google/resolve", {}),
    )
    for url, headers in providers:
        try:
            with httpx.Client(timeout=6.0) as client:
                res = client.get(url, params={"name": name, "type": rtype}, headers=headers)
                if res.status_code != 200:
                    continue
                data = res.json()
                answers = data.get("Answer") or []
                out = [
                    str(a.get("data", "")).strip().strip('"').rstrip(".")
                    for a in answers
                    if a.get("type") in _DOH_TYPES.get(rtype, {})
                ]
                out = [v for v in out if v]
                if out or data.get("Status") in (0, 3):
                    return out
        except Exception:
            continue
    return []


_DOH_TYPES = {
    "A": {1},
    "CNAME": {5},
    "TXT": {16},
    "AAAA": {28},
    "MX": {15},
}


_MAIL_TTL = 300.0
_MAIL_CACHE: dict[str, tuple[float, dict]] = {}


def _mail_profile(domain: str, allow_network: bool = True) -> dict:
    """Does this domain run email? Nameserver delegation would erase these.

    MX and SPF live in the zone, so replacing the nameservers with ours makes
    them disappear — a school on Google Workspace or Zoho would silently stop
    receiving mail. Detected once here and cached: the panel is polled often.
    """
    import time as _time

    host = (domain or "").strip().lower().rstrip(".")
    if host.startswith("www."):
        host = host[4:]
    empty = {"has_mail": False, "mx": [], "spf": "", "providers": []}
    if not host:
        return empty
    cached = _MAIL_CACHE.get(host)
    if cached and (_time.time() - cached[0]) < _MAIL_TTL:
        return cached[1]
    if not allow_network:
        return empty

    mx: list[dict] = []
    for row in _doh(host, "MX"):
        parts = str(row).split()
        if len(parts) >= 2 and parts[0].isdigit():
            mx.append({"priority": int(parts[0]), "host": parts[1].lower().rstrip(".")})
    txt = _doh(host, "TXT")
    spf = next((v for v in txt if v.lower().startswith("v=spf1")), "")
    providers: list[str] = []
    for entry in mx:
        mail_host = entry["host"]
        for label, token in (
            ("Google Workspace", "google.com"),
            ("Google Workspace", "googlemail.com"),
            ("Microsoft 365", "outlook.com"),
            ("Microsoft 365", "protection.outlook.com"),
            ("Zoho Mail", "zoho."),
            ("Hostinger Email", "hostinger.com"),
            ("Namecheap Private Email", "privateemail.com"),
            ("GoDaddy Email", "secureserver.net"),
            ("Yahoo / AOL", "yahoodns.net"),
        ):
            if token in mail_host and label not in providers:
                providers.append(label)
    info = {
        "has_mail": bool(mx) or bool(spf),
        "mx": mx[:8],
        "spf": spf,
        "providers": providers[:4],
    }
    _MAIL_CACHE[host] = (_time.time(), info)
    return info


def _published_a_records() -> list[str]:
    """Apex IPs shipped in config — the floor when the provider knows nothing.

    `FIREBASE_HOSTING_A_RECORDS` is the documented Google address set, so it is
    always usable even on a runtime that cannot resolve DNS.
    """
    cfg = get_settings()
    ips = [
        ip.strip()
        for ip in (getattr(cfg, "FIREBASE_HOSTING_A_RECORDS", "") or "").split(",")
        if ip.strip()
    ]
    return ips[:4] or ["199.36.158.100"]


def _platform_a_records() -> list[str]:
    """IPv4s an apex `A` record should point at (never empty).

    Order of truth: explicit `SAAS_PLATFORM_IPS` → Google's domain-mapping IPs
 11219|    (valid for every mapped custom domain) → the published Firebase apex IP
    (`FIREBASE_HOSTING_A_RECORDS`) → live DNS resolution as a last resort.

    A DNS failure on the runtime must never shrink the panel's record set, so the
    documented platform IP is the floor: every domain shows the same A rows.
    """
    cfg = get_settings()
    raw = (getattr(cfg, "SAAS_PLATFORM_IPS", "") or "").strip()
    if raw:
        return [ip.strip() for ip in raw.split(",") if ip.strip()][:4]
    try:
        from app.core import domains as _domains

        if _domains.record_defaults_enabled():
            ips = [str(ip).strip() for ip in (_domains.summary().get("apex_ips") or []) if str(ip).strip()]
            if ips:
                return ips[:4]
    except Exception:  # noqa: BLE001
        pass
    published = _published_a_records()
    if published:
        return published
    return (_resolve_host(_platform_cname()) or _resolve_host(_root_domain()))[:4] or published


def _site_dns_token(site: SchoolWebsite, commit: bool = False, db: Optional[Session] = None) -> str:
    """Stable per-site ownership token used in the `_smartweb` TXT record."""
    token = (getattr(site, "dns_token", "") or "").strip()
    if token:
        return token
    import secrets as _secrets

    token = _secrets.token_hex(16)
    site.dns_token = token
    if commit and db is not None:
        db.commit()
    return token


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


class ThemeRestoreIn(BaseModel):
    """Which layer of this client's theme overrides to drop.

    Overrides live on the client's own `school_websites` row, never on the
    shared theme, so one school restoring never touches another school that
    picked the same design.
      images   → custom banner/hero/leader photos back to the theme's originals
      texts    → overridden copy back to the theme's original wording
      sections → hidden sections/cards shown again
      style    → brand colour, font and section skin back to the design
      all      → every theme override (business content such as phone/address
                 and gallery entries is always kept)
    """

    scope: str = "all"
    # `scope == "item"` restores exactly these override keys / element paths.
    keys: List[str] = []
    paths: List[str] = []


def _restore_theme_overrides(
    site: SchoolWebsite,
    scope: str,
    keys: Optional[List[str]] = None,
    paths: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Clear this client's theme overrides so the design renders as shipped.

    Never deletes business data (contact details, staff, gallery, FAQ); only the
    presentation layer that themes own and clients customise.

    `scope="item"` restores a single element instead of a whole layer: the
    per-element "Original" button in the inline editor sends that element's
    override key (plus its logical path), so a deleted hero photo or an edited
    stat comes back exactly as the shared theme ships it.
    """
    scope = (scope or "all").strip().lower()
    cleared: Dict[str, Any] = {}

    controls = _clean_theme_controls(_json_safe(getattr(site, "theme_controls_json", "{}")))
    images = _parse_theme_images(getattr(site, "theme_images_json", "{}"))

    if scope == "item":
        restored_keys: List[str] = []
        buckets = {
            "theme_controls.texts.": controls["texts"],
            "theme_controls.labels.": controls["labels"],
            "theme_controls.lists.": controls["lists"],
            "theme_controls.field_styles.": controls["field_styles"],
            "theme_controls.icons.": controls["icons"],
        }
        for raw in (keys or [])[:40]:
            key = str(raw or "").strip()
            if not key:
                continue
            if key.startswith("theme_images."):
                slot = key.split(".", 1)[1]
                if slot in images:
                    images.pop(slot)
                    restored_keys.append(key)
                continue
            hit = False
            for prefix, bucket in buckets.items():
                if key.startswith(prefix):
                    name = key[len(prefix):]
                    if name in bucket:
                        bucket.pop(name)
                        restored_keys.append(key)
                        hit = True
                    break
            if hit:
                continue
            # Bare key (no prefix): clear it wherever it lives.
            for prefix, bucket in buckets.items():
                if key in bucket:
                    bucket.pop(key)
                    restored_keys.append(prefix + key)
                    hit = True
            if not hit and key in images:
                images.pop(key)
                restored_keys.append(f"theme_images.{key}")
        # Bring back anything that was removed (a hidden stat row or field).
        targets = [str(p or "").strip() for p in (paths or [])] + [
            ".".join(str(k).split(".")[1:]) if str(k).startswith("theme_controls.") else str(k)
            for k in (keys or [])
        ]
        targets = [t for t in targets if t]
        before = len(controls["hidden_items"])
        controls["hidden_items"] = [
            h for h in controls["hidden_items"]
            if not any(t == h or t.startswith(f"{h}.") or h.startswith(f"{t}.") for t in targets)
        ]
        if len(controls["hidden_items"]) != before:
            cleared["hidden_items"] = before - len(controls["hidden_items"])
        # The element is back on the page, so its ledger row is done — drop it so
        # the "Removed" list never offers to restore something already restored.
        ledger = list(controls.get("removed_items") or [])
        kept_ledger = [
            row
            for row in ledger
            if not any(t and (row.get("path") or "") == t for t in targets)
        ]
        if len(kept_ledger) != len(ledger):
            cleared["removed_items"] = len(ledger) - len(kept_ledger)
            controls["removed_items"] = kept_ledger
        site.theme_images_json = json.dumps(images, ensure_ascii=False)
        site.theme_controls_json = json.dumps(_clean_theme_controls(controls), ensure_ascii=False)
        return {"restored": restored_keys, **cleared}

    if scope in ("images", "all"):
        cleared["images"] = sorted(images.keys())
        site.theme_images_json = "{}"

    if scope in ("texts", "all"):
        cleared["texts"] = sorted((controls.get("texts") or {}).keys())
        cleared["labels"] = sorted((controls.get("labels") or {}).keys())
        controls["texts"] = {}
        controls["labels"] = {}

    if scope in ("sections", "all"):
        cleared["sections"] = sorted((controls.get("sections") or {}).keys())
        cleared["hidden_tiles"] = list(controls.get("hidden_tiles") or [])
        cleared["hidden_gallery"] = list(controls.get("hidden_gallery") or [])
        controls["sections"] = {}
        controls["hidden_tiles"] = []
        controls["hidden_gallery"] = []

    # Elements deleted from the page itself (`hidden_items`) — their copy is kept,
    # so "Show removed elements" brings every one of them back.
    if scope in ("removed", "all"):
        cleared["hidden_items"] = list(controls.get("hidden_items") or [])
        cleared["removed_items"] = len(controls.get("removed_items") or [])
        controls["hidden_items"] = []
        controls["removed_items"] = []

    if scope in ("style", "all"):
        cleared["brand_color"] = controls.get("brand_color") or ""
        cleared["font"] = dict(controls.get("font") or {})
        cleared["section_style"] = dict(controls.get("section_style") or {})
        cleared["field_styles"] = dict(controls.get("field_styles") or {})
        controls["brand_color"] = ""
        controls["font"] = {}
        controls["section_style"] = {}
        controls["field_styles"] = {}

    site.theme_controls_json = json.dumps(_clean_theme_controls(controls), ensure_ascii=False)
    return {key: value for key, value in cleared.items() if value not in ("", [], {}, None)}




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
    leader_name: Optional[str] = None
    leader_designation: Optional[str] = None
    leader_photo_url: Optional[str] = None
    leader_experience: Optional[str] = None
    leader_quote: Optional[str] = None
    team: Optional[List[Dict[str, Any]]] = None
    review_label: Optional[str] = None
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
    "leader_name": 120,
    "leader_designation": 120,
    "leader_photo_url": 400,
    "leader_experience": 160,
    "leader_quote": 300,
    "review_label": 60,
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


# A whole-row hidden path (`programs.3`, `faqs.1`) is INDEX based, so it goes
# stale the moment a client adds or removes a row: the path then blanks a card
# nobody removed, while the row that was actually removed keeps rendering as an
# empty shell (an icon and a border, no text). Hiding a whole row is never a
# legitimate state — removing a row deletes it — so every save repairs them.
HIDDEN_ROW_GROUPS: Dict[str, tuple] = {
    # group: (tenant column that owns the rows, primary text field)
    "programs": ("programs_json", "title"),
    "programmes": ("programs_json", "title"),
    "faqs": ("faqs_json", "question"),
    "team": ("team_json", "name"),
    "stats": ("", "value"),
    "reviews": ("", "name"),
    "highlights": ("", ""),
}
HIDDEN_ROW_RE = re.compile(r"^([a-z_]{2,24})\.(\d{1,3})$")
# `blankRow()` seeds a visible placeholder so a new card cannot vanish on save.
# A placeholder with every other field empty is still a blank row — without this
# a repair would keep a card whose whole content is the words "New card".
HERO_PLACEHOLDERS = {
    "new card",
    "new item",
    "new question",
    "new plan",
    "new skill",
    "new step",
    "new tab",
    "new person",
    "new review",
    "new logo",
    "new",
    "name",
    "logo",
}


def _hidden_row_blank(row: Any, primary: str) -> bool:
    """True when a removed row carried no content of its own."""
    if isinstance(row, str):
        text = row.strip().lower()
        return not text or text in HERO_PLACEHOLDERS
    if not isinstance(row, dict):
        return True
    head = str(row.get(primary or "", "") or "").strip()
    others = [
        str(value or "").strip()
        for key, value in row.items()
        if key != primary and isinstance(value, str)
    ]
    if not head:
        return not any(others)
    if head.lower() in HERO_PLACEHOLDERS:
        return not any(others)
    return False


def _repair_hidden_rows(site: SchoolWebsite) -> None:
    """Un-hide every row that still has copy; drop the blank rows that were
    removed. Runs on save, so an index path written by the old Remove button can
    never blank a card the client never touched."""
    controls = _json_safe(site.theme_controls_json)
    hidden = controls.get("hidden_items")
    if not isinstance(hidden, list) or not hidden:
        return
    stale: Dict[str, set] = {}
    kept: List[Any] = []
    for raw in hidden:
        match = HIDDEN_ROW_RE.match(str(raw or "").strip())
        group = match.group(1) if match else ""
        if group in HIDDEN_ROW_GROUPS:
            stale.setdefault(group, set()).add(int(match.group(2)))
            continue
        kept.append(raw)
    if not stale:
        return

    collections = controls.get("collections")
    if not isinstance(collections, dict):
        collections = {}

    for group, indexes in stale.items():
        column, primary = HIDDEN_ROW_GROUPS[group]
        saved = collections.get(group)
        if isinstance(saved, list):
            # An override array wins over the tenant column, so the row lives here.
            rows = saved
            trimmed = [
                row for i, row in enumerate(rows)
                if not (i in indexes and _hidden_row_blank(row, primary))
            ]
            if len(trimmed) != len(rows):
                collections[group] = trimmed
            continue
        if not column:
            continue
        try:
            rows = json.loads(getattr(site, column, "") or "[]")
        except (TypeError, ValueError):
            rows = []
        if not isinstance(rows, list):
            continue
        trimmed = [
            row for i, row in enumerate(rows)
            if not (i in indexes and _hidden_row_blank(row, primary))
        ]
        if len(trimmed) != len(rows):
            setattr(site, column, json.dumps(trimmed, ensure_ascii=False))

    controls["hidden_items"] = kept
    controls["collections"] = collections
    # A stale element entry would re-hide a DIFFERENT card on Restore, so the
    # ledger drops the ones that pointed at a whole row.
    removed = controls.get("removed_items")
    if isinstance(removed, list):
        controls["removed_items"] = [
            entry
            for entry in removed
            if not (
                isinstance(entry, dict)
                and str(entry.get("kind") or "") == "element"
                and str(entry.get("path") or "").split(".")[0] in stale
            )
        ]
    site.theme_controls_json = json.dumps(controls, ensure_ascii=False)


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

    if body.team is not None:
        cleaned_team = []
        for member in body.team[:12]:
            if not isinstance(member, dict):
                continue
            name = str(member.get("name", "") or "").strip()[:120]
            if not name:
                continue
            cleaned_team.append(
                {
                    "name": name,
                    "role": str(member.get("role", "") or "").strip()[:120],
                    "photo_url": str(member.get("photo_url", "") or "").strip()[:400],
                    "note": str(member.get("note", "") or "").strip()[:240],
                }
            )
        site.team_json = json.dumps(cleaned_team, ensure_ascii=False)

    if body.programs is not None:
        site.programs_json = json.dumps(
            [
                {
                    "title": (p.title or "").strip()[:140],
                    "description": (p.description or "").strip()[:400],
                    "category": (p.category or "").strip()[:60],
                    "meta": (p.meta or "").strip()[:80],
                }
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
    # Last, so it sees the arrays/controls this save just wrote.
    _repair_hidden_rows(site)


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
    _: dict = Depends(require_admin_perm("manage_themes")),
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
    _: dict = Depends(require_admin_perm("manage_themes")),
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


@router.post("/website/admin/clients/{school_id}/theme-restore")
def admin_restore_client_theme(
    school_id: int,
    body: ThemeRestoreIn,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_themes")),
):
    """Put this client's theme back to the design as shipped.

    Shared themes stay untouched: every override lives on the client's own row,
    so restoring Kumar's hero never changes another school on the same design.
    """
    school = _lock_target_school(db, school_id)
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=404, detail="This client has no website yet.")
    cleared = _restore_theme_overrides(site, body.scope, body.keys, body.paths)
    db.commit()
    db.refresh(site)
    return {
        "message": f"Theme restored ({body.scope or 'all'}) — {school.school_name} now renders the original design.",
        "cleared": cleared,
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


@router.get("/website/me/preview", dependencies=[Depends(require_feature("website"))])
def get_my_website_preview(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Everything the dashboard needs to open the client's own website safely.

    The public route only serves *published* sites, so a draft tenant's preview
    used to render the public "Website Not Found" page. This returns a signed
    owner token for drafts (a long TTL — a dashboard tab outlives 15 minutes),
    and no token at all once the site is live.
    """
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    if not site or not site.slug:
        return {
            "exists": False,
            "is_published": False,
            "slug": "",
            "preview_path": "",
            "preview_token": "",
            "expires_in": 0,
        }
    path = _public_site_path(getattr(current, "business_category", ""), site.slug)
    token = "" if site.is_published else _make_preview_token(current.id, ttl=OWNER_PREVIEW_TOKEN_TTL)
    return {
        "exists": True,
        "is_published": bool(site.is_published),
        "slug": site.slug,
        "preview_path": path,
        "preview_token": token,
        "expires_in": OWNER_PREVIEW_TOKEN_TTL if token else 0,
    }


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


@router.put("/website/me/site-content", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("site_editor"))])
def save_my_site_content(
    body: AdminSiteContentIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_website")),
):
    """Client edits every page field of their own website — no school_id in the body."""
    site = _my_site(db, current, create=True)
    _apply_site_content(site, body)
    if not site.is_published:
        site.request_status = "requested"
    db.commit()
    db.refresh(site)
    return {"message": "Website content saved.", "website": _site_out(site, current, db)}


@router.post("/website/me/theme-restore", dependencies=[Depends(require_feature("website"))])
def restore_my_theme(
    body: ThemeRestoreIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("manage_website")),
):
    """Client self-service: undo their own theme customisations.

    The shared design is never modified — only this school's overrides — so a
    parent theme stays identical for every other client using it.
    """
    site = _my_site(db, current)
    if not site:
        raise HTTPException(status_code=404, detail="Your website has not been created yet.")
    cleared = _restore_theme_overrides(site, body.scope, body.keys, body.paths)
    db.commit()
    db.refresh(site)
    return {
        "message": f"Theme restored ({body.scope or 'all'}).",
        "cleared": cleared,
        "website": _site_out(site, current, db),
    }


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
    current: School = Depends(require_school_perm_school("manage_website")),
):
    site = _my_site(db, current, create=True)
    from app.core import plans as _P

    next_controls = _clean_theme_controls(body.theme_controls)
    stored_controls = _clean_theme_controls(_json_safe(getattr(site, "theme_controls_json", "{}")))
    if next_controls != stored_controls:
        theme_key = (site.theme_color or "").strip().lower()
        ok, reason, _usage = _P.theme_can_be_edited(db, current.id, theme_key, require_editor=True)
        if not ok:
            raise HTTPException(status_code=402, detail=reason)
        _P.record_theme_edit(db, current.id, theme_key)
    site.theme_controls_json = json.dumps(next_controls, ensure_ascii=False)
    db.commit()
    db.refresh(site)
    return {
        "message": "Theme content controls saved.",
        "theme_controls": _clean_theme_controls(_json_safe(site.theme_controls_json)),
        "website": _site_out(site, current, db),
    }


# ---------------------------------------------------------------------------
# Customer reviews — client dashboard (view, add, approve, edit, hide, delete)
# ---------------------------------------------------------------------------
class ReviewCreateIn(BaseModel):
    name: str
    role: Optional[str] = ""
    rating: Optional[int] = 5
    message: Optional[str] = ""
    photo_url: Optional[str] = ""


class ReviewUpdateIn(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    rating: Optional[int] = None
    message: Optional[str] = None
    photo_url: Optional[str] = None
    status: Optional[str] = None  # pending | approved | hidden
    is_featured: Optional[bool] = None


def _clean_review_status(value: Optional[str]) -> str:
    val = str(value or "").strip().lower()
    return val if val in {"pending", "approved", "hidden"} else "approved"


@router.get("/website/me/reviews", dependencies=[Depends(require_feature("website"))])
def list_my_reviews(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
    _perm=Depends(require_website_reviews),
):
    """Every review for this tenant — pending first so moderation is fast."""
    rows = (
        db.query(WebsiteReview)
        .filter(WebsiteReview.school_id == current.id)
        .order_by(WebsiteReview.status.asc(), WebsiteReview.created_at.desc())
        .all()
    )
    reviews = [_review_out(r) for r in rows]
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    return {
        "reviews": reviews,
        "review_label": (getattr(site, "review_label", "") or "") if site else "",
        "summary": _review_summary([r for r in reviews if r["status"] == "approved"]),
        "counts": {
            "total": len(reviews),
            "pending": sum(1 for r in reviews if r["status"] == "pending"),
            "approved": sum(1 for r in reviews if r["status"] == "approved"),
            "hidden": sum(1 for r in reviews if r["status"] == "hidden"),
        },
    }


@router.get(
    "/website/me/theme-report",
    dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("theme_reports"))],
)
def get_my_theme_report(
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
):
    """Growth feature: per-theme views, leads and conversion for this + last month.

    Views are counted on every published public page hit; leads are counted when
    the enquiry form is submitted on that design.
    """
    from app.models.models import WebsiteThemeStat

    now_period = _P.period_now()
    year, month = (int(x) for x in now_period.split("-"))
    prev_period = f"{year - 1}-12" if month == 1 else f"{year}-{month - 1:02d}"

    rows = (
        db.query(WebsiteThemeStat)
        .filter(
            WebsiteThemeStat.school_id == current.id,
            WebsiteThemeStat.period.in_([now_period, prev_period]),
        )
        .all()
    )
    labels: Dict[str, str] = {}
    try:
        for row in db.query(WebsiteTheme).all():
            if row.theme_key:
                labels[row.theme_key] = row.label or row.theme_key
    except Exception:  # noqa: BLE001
        labels = {}

    buckets: Dict[str, Dict[str, Dict[str, int]]] = {}
    for row in rows:
        key = row.theme_key or ""
        if not key:
            continue
        stat = buckets.setdefault(key, {})
        bucket = stat.setdefault(row.period, {"views": 0, "leads": 0})
        bucket["views"] += int(row.views or 0)
        bucket["leads"] += int(row.leads or 0)

    def _pack(bucket: Dict[str, int]) -> Dict[str, Any]:
        views = int(bucket.get("views") or 0)
        leads = int(bucket.get("leads") or 0)
        return {
            "views": views,
            "leads": leads,
            "conversion": round((leads / views) * 100, 1) if views else 0.0,
        }

    themes = []
    for key, periods in buckets.items():
        current_pack = _pack(periods.get(now_period, {}))
        previous_pack = _pack(periods.get(prev_period, {}))
        themes.append(
            {
                "theme_key": key,
                "label": labels.get(key, key.replace("-", " ").title()),
                "current": current_pack,
                "previous": previous_pack,
                "trend": current_pack["views"] - previous_pack["views"],
            }
        )
    themes.sort(key=lambda t: (t["current"]["views"], t["current"]["leads"]), reverse=True)

    return {
        "period": now_period,
        "previous_period": prev_period,
        "themes": themes,
        "totals": {
            "views": sum(t["current"]["views"] for t in themes),
            "leads": sum(t["current"]["leads"] for t in themes),
        },
    }


@router.post("/website/me/reviews", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("site_editor"))])
def create_my_review(
    body: ReviewCreateIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
    _perm=Depends(require_website_reviews),
):
    """Client adds a customer review directly — auto-approved and published."""
    name = (body.name or "").strip()[:140]
    message = (body.message or "").strip()[:1500]
    if not name or not message:
        raise HTTPException(status_code=400, detail="Reviewer name and review text are required.")
    site = _my_site(db, current, create=True)
    row = WebsiteReview(
        school_id=current.id,
        website_id=site.id,
        name=name,
        role=(body.role or "").strip()[:140],
        rating=max(1, min(5, int(body.rating or 5))),
        message=message,
        photo_url=(body.photo_url or "").strip()[:400],
        source="client",
        status="approved",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"message": "Review published.", "review": _review_out(row)}


@router.put("/website/me/reviews/{review_id}", dependencies=[Depends(require_feature("website")), Depends(_P.require_entitlement("site_editor"))])
def update_my_review(
    review_id: int,
    body: ReviewUpdateIn,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
    _perm=Depends(require_website_reviews),
):
    row = (
        db.query(WebsiteReview)
        .filter(WebsiteReview.id == review_id, WebsiteReview.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Review not found.")
    if body.name is not None:
        row.name = body.name.strip()[:140] or row.name
    if body.role is not None:
        row.role = body.role.strip()[:140]
    if body.rating is not None:
        row.rating = max(1, min(5, int(body.rating or 5)))
    if body.message is not None:
        row.message = body.message.strip()[:1500]
    if body.photo_url is not None:
        row.photo_url = body.photo_url.strip()[:400]
    if body.status is not None:
        row.status = _clean_review_status(body.status)
    if body.is_featured is not None:
        row.is_featured = bool(body.is_featured)
    db.commit()
    db.refresh(row)
    return {"message": "Review updated.", "review": _review_out(row)}


@router.delete("/website/me/reviews/{review_id}", dependencies=[Depends(require_feature("website"))])
def delete_my_review(
    review_id: int,
    db: Session = Depends(get_db),
    current: School = Depends(get_current_school),
    _perm=Depends(require_website_reviews),
):
    row = (
        db.query(WebsiteReview)
        .filter(WebsiteReview.id == review_id, WebsiteReview.school_id == current.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Review not found.")
    db.delete(row)
    db.commit()
    return {"message": "Review deleted."}


def _client_site(db: Session, school: School) -> SchoolWebsite:
    """The client's website row, created on demand (every client gets one)."""
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        site = SchoolWebsite(
            school_id=school.id,
            slug=_slugify(school.school_name or "", f"school-{school.id}"),
            brand_name=school.school_name,
            request_status="not_requested",
        )
        db.add(site)
        db.commit()
        db.refresh(site)
    return site


def _apply_client_domain(
    db: Session,
    school: School,
    site: SchoolWebsite,
    raw_domain: Optional[str],
) -> dict:
    """Persist a client's custom domain and register it with the hosting provider.

    Shared by `PUT /dns` (save only) and `POST /dns/connect` (save + write +
    verify) so both endpoints can never drift apart.
    """
    # Records are generated by the platform (apex A + www CNAME + TXT), so the
    # old single-record fields are kept for compatibility but never trusted.
    record_type = "CNAME"
    previous_domain = (site.custom_domain or "").strip().lower()

    domain = _normalize_client_domain(raw_domain)
    if domain:
        owner = _domain_in_use(db, domain, school.id)
        if owner:
            raise HTTPException(status_code=409, detail=f"{domain} is already mapped to {owner}.")

    target = _platform_cname()
    host = "www"

    changed = (
        (site.custom_domain or "") != domain
        or (site.dns_record_type or "CNAME") != record_type
        or (site.dns_host or "www") != host
        or (site.dns_target or _platform_cname()) != (target or _platform_cname())
    )

    site.custom_domain = domain
    site.dns_record_type = record_type
    site.dns_host = host
    site.dns_target = target or _platform_cname()
    if changed:
        site.dns_verified_at = None
        site.dns_last_check_json = "{}"
    if not domain:
        site.domain_status = "none"
        site.dns_verified_at = None
        site.dns_last_check_json = "{}"
        # Drop the delegation zone a previous connect may have created, so the
        # panel does not keep showing "Nameservers pending" for a removed domain.
        if previous_domain:
            try:
                from app.core import zone_dns as _zone

                if _zone.enabled():
                    _zone.delete_zone(previous_domain, include_active=True)
            except Exception as exc:  # noqa: BLE001 - cleanup is best-effort
                logger.warning("delegation zone cleanup skipped for %s: %s", previous_domain, exc)
    elif changed or site.domain_status in (None, "", "none"):
        site.domain_status = "pending_dns"

    try:
        db.commit()
    except IntegrityError:
        # The partial unique index is the final guard against two concurrent
        # saves giving one host to two clients; report it like the pre-check.
        db.rollback()
        raise HTTPException(status_code=409, detail=f"{domain} is already mapped to another client.")
    db.refresh(site)

    # Automatic hosting: register the domain with Google (managed SSL, no gcloud)
    # and drop the old mapping when the domain was replaced or removed.
    # The old domain's delegation zone would otherwise linger as a ghost
    # "Nameservers pending" row inside our Cloudflare account.
    if previous_domain and previous_domain != domain:
        try:
            from app.core import zone_dns as _zone

            if _zone.enabled():
                _zone.delete_zone(previous_domain, include_active=True)
        except Exception as exc:  # noqa: BLE001 - cleanup is best-effort
            logger.warning("delegation zone cleanup skipped for %s: %s", previous_domain, exc)

    mapping = None
    try:
        from app.core import domains as _domains

        if _domains.enabled():
            if previous_domain and previous_domain != domain:
                _domains.delete_mapping(previous_domain)
            if domain and (changed or not (site.domain_mapping_json or "").strip() or site.domain_mapping_json == "{}"):
                mapping = _domains.ensure_mapping(domain)
            elif domain:
                mapping = _domains.get_mapping(domain)
        elif domain:
            # Automation off: still report *why* so the panel never looks broken.
            mapping = _domains.get_mapping(domain)
    except Exception as exc:  # noqa: BLE001
        logger.warning("domain mapping automation skipped for %s: %s", domain, exc)

    if mapping is not None:
        _store_mapping_result(site, mapping, db)

    return {
        "domain": domain,
        "previous_domain": previous_domain,
        "changed": changed,
        "mapping": mapping,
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

    site = _client_site(db, school)
    result = _apply_client_domain(
        db, school, site, body.custom_domain if body.custom_domain is not None else site.custom_domain
    )
    mapping = result["mapping"]

    return {
        "school_id": school.id,
        "custom_domain": site.custom_domain or "",
        "dns_record_type": site.dns_record_type or "CNAME",
        "dns_host": site.dns_host or "www",
        "dns_target": site.dns_target or _platform_cname(),
        "domain_status": site.domain_status or "none",
        "dns_verified_at": site.dns_verified_at.isoformat() if site.dns_verified_at else None,
        "dns": _dns_instructions(site, school, db, mapping=mapping),
        "mapping": mapping or _site_mapping(site),
        "hosting": _domains_summary(),
        "message": "DNS configuration saved." if result["domain"] else "Custom domain removed.",
    }


@router.get("/website/admin/clients/{school_id}/dns")
def admin_get_client_dns(
    school_id: int,
    domain: Optional[str] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Live domain status plus the exact DNS records to share with the client.

    The mapping is re-read from the hosting provider on every call (a stored
    snapshot can be from a previous provider), and `?domain=` previews the
    records for a typed-but-unsaved domain without writing anything.
    """
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=404, detail="This client has no website yet.")

    preview = _normalize_client_domain(domain) if (domain or "").strip() else ""
    stored = (site.custom_domain or "").strip().lower()
    if stored.startswith("www."):
        stored = stored[4:]
    is_preview = bool(preview and preview != stored)

    mapping = _site_mapping(site)
    if stored and not is_preview:
        try:
            from app.core import domains as _domains

            fresh = _domains.get_mapping(stored, include_www=True)
        except Exception as exc:  # noqa: BLE001
            logger.warning("domain mapping refresh skipped for %s: %s", stored, exc)
            fresh = None
        if fresh:
            mapping = fresh
            _store_mapping_result(site, fresh, db)

    return {
        "school_id": school.id,
        "school_name": school.school_name,
        "subdomain": site.slug,
        "subdomain_url": _subdomain_url(site.slug),
        "is_published": bool(site.is_published),
        "custom_domain": site.custom_domain or "",
        "domain_status": site.domain_status or "none",
        "preview_domain": preview,
        "dns": _dns_instructions(
            site,
            school,
            db,
            mapping={} if is_preview else mapping,
            domain_override=preview or None,
        ),
        "mapping": {} if is_preview else mapping,
        "hosting": _domains_summary(),
    }


_CLOUDFLARE_PROXY_RANGES = (
    ("104.16.0.0", "104.31.255.255"),
    ("172.64.0.0", "172.71.255.255"),
    ("188.114.96.0", "188.114.111.255"),
    ("190.93.240.0", "190.93.255.255"),
    ("198.41.128.0", "198.41.255.255"),
    ("162.158.0.0", "162.159.255.255"),
    ("173.245.48.0", "173.245.63.255"),
    ("103.21.244.0", "103.22.200.255"),
    ("141.101.64.0", "141.101.127.255"),
)


def _ipv4_int(value: str) -> Optional[int]:
    parts = str(value or "").strip().split(".")
    if len(parts) != 4:
        return None
    try:
        octets = [int(p) for p in parts]
    except ValueError:
        return None
    if any(o < 0 or o > 255 for o in octets):
        return None
    return (octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]


def _is_cloudflare_ip(value: str) -> bool:
    """True for an IPv4 inside Cloudflare's published proxy ranges.

    A proxied ("orange cloud") apex answers with Cloudflare edge IPs instead of
    the hosting IP we issued, which used to read as a plain "Wrong value".
    """
    ip = _ipv4_int(value)
    if ip is None:
        return False
    for low, high in _CLOUDFLARE_PROXY_RANGES:
        lo, hi = _ipv4_int(low), _ipv4_int(high)
        if lo is not None and hi is not None and lo <= ip <= hi:
            return True
    return False


def _verify_site_dns_records(site: SchoolWebsite, db: Session) -> dict:
    """Vercel-style check: ownership TXT + apex A + www CNAME, persisted on the site.

    Two ownership proofs are accepted: Firebase's `hosting-site` TXT (what Google
    actually requires) or our own `_smartweb` token. A live hosting mapping also
    counts, so a working domain can never be reported as unverified.
    """
    import time as _time

    domain = (site.custom_domain or "").strip().lower()
    if domain.startswith("www."):
        domain = domain[4:]
    token = _site_dns_token(site, commit=True, db=db)
    expected_txt = f"smartweb-verify={token}"

    # Expected values come from the same helper the panel renders, so the client
    # is never told "wrong value" for a row the panel itself shows (or vice
    # versa: a correct paste can never pass against a different expectation).
    mapping = _site_mapping(site)
    if _mapping_is_stale(mapping):
        mapping = {}
    rows = _expected_dns_rows(site, domain, live=mapping, token=token)
    target = next((r["value"] for r in rows if r["key"] == "www"), _platform_cname())
    apex_ips = [r["value"] for r in rows if r["key"] == "apex"]
    provider_ready = bool(mapping.get("ready"))
    summary = _domains_summary()
    expected_platform = next((r["value"] for r in rows if r["key"] == "platform"), "")

    started = _time.perf_counter()
    txt_host = f"_smartweb.{domain}"
    found_txt = _doh(txt_host, "TXT")
    found_apex_txt = _doh(domain, "TXT")
    found_cname = _doh(f"www.{domain}", "CNAME")
    found_apex = _doh(domain, "A")
    www_ips = _doh(f"www.{domain}", "A")
    elapsed_ms = int((_time.perf_counter() - started) * 1000)

    token_ok = any(expected_txt in v for v in found_txt)
    platform_ok = bool(expected_platform) and any(expected_platform in v for v in found_apex_txt)
    ownership_ok = token_ok or platform_ok or provider_ready
    # Only the issued target counts. `www.<domain>` used to be accepted too, which
    # let a self-referencing (or otherwise wrong) CNAME pass and publish the site.
    cname_ok = any(
        v.lower().rstrip(".") == target or target in v.lower() for v in found_cname
    ) or bool(set(www_ips) & set(apex_ips))
    # Every A record the panel shows must be live: Google issues more than one and
    # half the set is the classic "works for some visitors" failure.
    apex_ok = bool(apex_ips) and set(apex_ips) <= set(found_apex)
    # A proxied ("orange cloud") apex answers with Cloudflare edge IPs, so the
    # owner sees "Wrong value" on a record they pasted correctly. Name the cause.
    proxied = (
        bool(found_apex)
        and not apex_ok
        and all(_is_cloudflare_ip(ip) for ip in found_apex)
    )

    checks = [
        {
            "key": "ownership",
            "type": "TXT",
            "host": txt_host,
            "expected": expected_txt,
            "found": found_txt,
            "ok": token_ok or provider_ready,
            "label": "Ownership token",
        },
        {
            "key": "platform",
            "type": "TXT",
            "host": "@",
            "expected": expected_platform or "(not required)",
            "found": found_apex_txt,
            "ok": platform_ok or not expected_platform or provider_ready,
            "label": "Hosting ownership",
        },
        {
            "key": "apex",
            "type": "A",
            "host": "@",
            "expected": ", ".join(apex_ips),
            "found": found_apex,
            "ok": apex_ok,
            "label": "Apex domain",
        },
        {
            "key": "www",
            "type": "CNAME",
            "host": "www",
            "expected": target,
            "found": found_cname or www_ips,
            "ok": cname_ok,
            "label": "www subdomain",
        },
    ]

    # Both rows the panel showed must be live. Apex-only used to count as routed,
    # which reported "Connected" while `https://www.<domain>` was still broken.
    routing_ok = apex_ok and cname_ok
    ok = routing_ok and ownership_ok
    any_found = any(c["found"] for c in checks)

    if ok:
        status = "verified_ssl"
        message = (
            "Domain verified — the hosting certificate is live."
            if provider_ready
            else "Domain verified — TXT ownership and routing both match SmartWeb."
        )
    elif any_found or provider_ready:
        status = "misconfigured"
        message = (
            "The apex resolves to Cloudflare proxy IPs — open the record and switch the orange "
            "cloud off (DNS only), then check again."
            if proxied
            else "Some records resolve but do not match yet — copy the exact values shown."
        )
    else:
        status = "pending_dns"
        message = "No records found yet — add the TXT, A and CNAME records at the registrar."

    now = datetime.now(timezone.utc)
    matched = sorted(set(found_apex) & set(apex_ips))
    result = {
        "checked_at": now.isoformat(),
        "elapsed_ms": elapsed_ms,
        "record_type": (site.dns_record_type or "CNAME").upper(),
        "host": "www",
        "target": target,
        "domain_ips": found_apex or www_ips,
        "target_ips": apex_ips,
        "matched_ips": matched,
        "checks": checks,
        "ownership_ok": ownership_ok,
        "token_ok": token_ok,
        "platform_ok": platform_ok,
        "routing_ok": routing_ok,
        "ok": ok,
        "status": status,
        "provider_ready": provider_ready,
        "proxied": proxied,
        "message": message,
    }

    site.dns_last_check_json = json.dumps(result, ensure_ascii=False)
    site.domain_status = status
    site.dns_verified_at = now if ok else None
    if ok and not site.is_published:
        site.is_published = True
        site.request_status = "published"

    # The panel decides its badge from `connection`, so it is stored with the
    # check — otherwise a live domain kept rendering "Not mapped".
    result["connection"] = _connection_state(site, mapping, _registrar_info(domain), bool(domain))
    result["mapping"] = mapping
    result["hosting"] = summary
    site.dns_last_check_json = json.dumps(result, ensure_ascii=False)
    db.commit()
    return result


@router.post("/website/admin/clients/{school_id}/dns/verify")
def admin_verify_client_dns(
    school_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Vercel-style check: TXT ownership + apex A + www CNAME, each reported separately."""
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site or not (site.custom_domain or "").strip():
        raise HTTPException(status_code=400, detail="Add a custom domain before verifying DNS.")

    domain = site.custom_domain.strip().lower()

    # Refresh the hosting mapping first so the check compares against the exact
    # records the provider wants (and so SSL progress is never one click stale).
    mapping = None
    try:
        from app.core import domains as _domains

        if _domains.enabled():
            mapping = _domains.ensure_mapping(domain, wait_seconds=4)
            # Apex can be live while the separate www certificate is pending.
            try:
                mapping = _domains.get_mapping(domain, include_www=True) or mapping
            except Exception:  # noqa: BLE001 - informational only
                pass
        else:
            mapping = _domains.get_mapping(domain, include_www=True)
    except Exception as exc:  # noqa: BLE001
        logger.warning("domain mapping verify skipped for %s: %s", domain, exc)

    if mapping is not None:
        _store_mapping_result(site, mapping, db)
    else:
        mapping = _site_mapping(site)

    result = _verify_site_dns_records(site, db)
    current = mapping if mapping and not _mapping_is_stale(mapping) else _site_mapping(site)
    if _mapping_is_stale(current):
        current = {}

    return {
        **result,
        "domain_status": site.domain_status,
        "is_published": bool(site.is_published),
        "live_url": (
            (current or {}).get("live_url")
            or (f"https://{site.custom_domain}" if site.domain_status == "verified_ssl" else "")
        ),
        "dns": _dns_instructions(site, school, db, mapping=current),
        "mapping": current,
        "hosting": _domains_summary(),
    }


@router.post("/website/admin/clients/{school_id}/dns/auto-apply")
def admin_auto_apply_client_dns(
    school_id: int,
    request: Request,
    body: Optional[AdminClientDnsApplyIn] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Write the platform's DNS records straight into the client's registrar.

    The domain is registered with the hosting provider first (so the records are
    the exact ones Google issued), the registrar is detected from its nameservers,
    and only then are the records pushed. Anything unexpected returns `manual`
    with the record list instead of failing — the panel can always fall back to
    "Copy all".
    """
    from app.core import hostinger_dns as _hostinger

    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site or not (site.custom_domain or "").strip():
        raise HTTPException(status_code=400, detail="Add a custom domain before configuring DNS.")

    domain = site.custom_domain.strip().lower()
    if domain.startswith("www."):
        domain = domain[4:]

    # 1) Make sure the provider knows the domain, so its `requiredDnsUpdates` exist.
    mapping = None
    try:
        from app.core import domains as _domains

        mapping = _domains.ensure_mapping(domain) if _domains.enabled() else _domains.get_mapping(domain)
    except Exception as exc:  # noqa: BLE001
        logger.warning("auto-apply mapping skipped for %s: %s", domain, exc)
    if mapping is not None:
        _store_mapping_result(site, mapping, db)

    instructions = _dns_instructions(site, school, db, mapping=mapping)
    records = (body.records if body and body.records else instructions.get("records")) or []

    # 2) Only write to a registrar we recognise, and only what we generated.
    registrar = _hostinger.registrar(domain)
    if registrar != "hostinger":
        result = {
            "ok": False,
            "state": "unsupported",
            "message": (
                f"{domain} is not delegated to Hostinger — add the records below at its DNS provider."
                if registrar == ""
                else f"Automatic DNS is not wired for {registrar} yet — add the records below."
            ),
            "applied": [],
        }
    elif not _hostinger.enabled():
        result = {
            "ok": False,
            "state": "manual",
            "message": _hostinger.problem(),
            "applied": [],
        }
    else:
        result = _hostinger.apply_records(
            domain, records, overwrite=bool(body.overwrite) if body else False
        )

    write_audit(
        db,
        "admin.client.dns_auto_applied",
        school_id=school.id,
        target=domain,
        ip=(request.client.host if request.client else "")[:60],
        meta={
            "state": result.get("state"),
            "ok": result.get("ok"),
            "applied": result.get("applied"),
        },
    )
    db.commit()

    return {
        **result,
        "registrar": registrar,
        "school_id": school.id,
        "custom_domain": domain,
        "dns": instructions,
        "mapping": _site_mapping(site),
        "hosting": _domains_summary(),
    }


@router.post("/website/admin/clients/{school_id}/dns/connect")
def admin_connect_client_domain(
    school_id: int,
    request: Request,
    body: Optional[AdminClientDnsConnectIn] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """Connect a client domain, Vercel-style: save, register and verify.

    Manual DNS records are the only default path. `mode="delegation"` is the
    explicit Advanced opt-in that additionally stages a platform zone:

      1. Hostinger zone + token      -> records written, zero client action
      2. mode=delegation             -> zone staged, client pastes 2 nameservers
      3. anything else               -> `manual` with the copy-paste records
    """
    school = db.query(School).filter(School.id == school_id, School.role != "super_admin").first()
    if not school:
        raise HTTPException(status_code=404, detail="Client school not found.")

    site = _client_site(db, school)
    raw = body.custom_domain if body and body.custom_domain is not None else site.custom_domain
    allow_delegation = bool(body.allow_delegation) if body else False
    wants_delegation = str(body.mode or "").strip().lower() == "delegation" if body else False
    if not _normalize_client_domain(raw):
        raise HTTPException(status_code=400, detail="Enter the domain the client owns first.")

    applied = _apply_client_domain(db, school, site, raw)
    domain = applied["domain"]
    mapping = applied["mapping"]

    instructions = _dns_instructions(site, school, db, mapping=mapping)
    records = instructions.get("records") or []

    from app.core import hostinger_dns as _hostinger
    from app.core import zone_dns as _zone

    registrar = _registrar_info(domain)
    registrar_id = str(registrar.get("id") or "")
    mail = _mail_profile(domain)

    result: dict = {"ok": False, "state": "manual", "message": "", "applied": []}

    # 1) Registrar API we already hold a token for (adds rows, never moves NS).
    if _hostinger.registrar(domain) == "hostinger" and _hostinger.enabled():
        result = _hostinger.apply_records(domain, records, overwrite=False)
        result["mode"] = "registrar"
    # 2) Delegation only when explicitly requested. It replaces the whole zone,
    #    so a domain that still runs email needs a second, separate consent.
    elif wants_delegation and _zone.enabled() and (not mail.get("has_mail") or allow_delegation):
        zone = _zone.write_records(domain, records)
        result = {
            "ok": bool(zone.get("ok")),
            "state": "delegation" if zone.get("ok") else str(zone.get("state") or "manual"),
            "message": zone.get("message") or "",
            "applied": zone.get("applied") or [],
            "nameservers": zone.get("nameservers") or [],
            "mode": "delegation",
        }
        if not zone.get("ok"):
            # Never leave the operator with an error toast and nothing to do.
            result["state"] = "manual"
            result["message"] = zone.get("message") or "Could not stage the records — copy them below."
    elif wants_delegation and mail.get("has_mail"):
        mx_list = ", ".join(f"{m['host']} ({m['priority']})" for m in mail.get("mx") or [])
        result = {
            "ok": False,
            "state": "manual",
            "message": (
                "This domain receives email"
                + (f" ({mx_list})" if mx_list else "")
                + " — changing nameservers would stop it. Add the records below instead."
            ),
            "applied": [],
            "mode": "manual",
            "blocked_by_mail": True,
        }
    else:
        if _hostinger.registrar(domain) == "hostinger" and not _hostinger.enabled():
            # The one registrar we *can* write to — say why we did not.
            reason = _hostinger.problem()
        else:
            reason = (
                f"Add these records in {registrar.get('label') or registrar_id or 'the registrar panel'} — "
                "the domain then verifies in a few minutes."
            )
        result = {
            "ok": False,
            "state": "manual",
            "message": reason,
            "applied": [],
            "mode": "manual",
        }

    # Firebase refuses a hostname that another project still owns. Surface that as
    # its own state instead of blaming the records the operator just pasted.
    if str(result.get("state") or "") != "conflict" and _mapping_is_conflict(mapping or {}):
        result = {
            "ok": False,
            "state": "conflict",
            "message": (
                "This domain is already connected to a different Firebase project. "
                "Remove it there first, then connect it again."
            ),
            "applied": result.get("applied") or [],
            "mode": result.get("mode") or "manual",
        }

    # A connect that ends up manual (or refused) must not leave a half-made
    # delegation zone behind — it would keep the panel on "Nameservers pending".
    if str(result.get("state") or "") in ("manual", "conflict", "error"):
        try:
            _zone.delete_zone(domain)
        except Exception as exc:  # noqa: BLE001 - cleanup is best-effort
            logger.warning("delegation zone cleanup skipped for %s: %s", domain, exc)

    # 3) Verify right away so one click ends on a real status.
    verified = _verify_site_dns_records(site, db)
    instructions = _dns_instructions(site, school, db, mapping=mapping)

    write_audit(
        db,
        "admin.client.domain_connect",
        school_id=school.id,
        target=domain,
        ip=(request.client.host if request.client else "")[:60],
        meta={
            "mode": result.get("mode"),
            "state": result.get("state"),
            "ok": result.get("ok"),
            "applied": result.get("applied"),
            "connection": (instructions.get("connection") or {}).get("state"),
        },
    )
    db.commit()

    return {
        **result,
        "school_id": school.id,
        "school_name": school.school_name,
        "custom_domain": domain,
        "registrar": registrar_id,
        "registrar_label": registrar.get("label") or "",
        "domain_status": site.domain_status or "none",
        "is_published": bool(site.is_published),
        "dns": instructions,
        "connection": instructions.get("connection") or {},
        "verified": {k: verified.get(k) for k in ("ok", "status", "message", "checked_at")},
        "mapping": _site_mapping(site),
        "hosting": _domains_summary(),
        "message": result.get("message") or "Domain connected.",
    }


@router.post("/website/admin/domain-mappings/reconcile")
def admin_reconcile_domain_mappings(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_perm("manage_schools")),
):
    """One-click automation pass: map every client domain that is missing or stale.

    Safe to run any time (idempotent). Google creates a mapping per hostname and
    issues the managed certificate; nothing here touches DNS, so a client that has
    not added their records yet simply shows `provisioning`.
    """
    from app.core import domains as _domains

    sites = (
        db.query(SchoolWebsite)
        .filter(SchoolWebsite.custom_domain.isnot(None), SchoolWebsite.custom_domain != "")
        .all()
    )
    results = []
    for site in sites:
        domain = (site.custom_domain or "").strip().lower()
        if domain.startswith("www."):
            domain = domain[4:]
        if not domain:
            continue
        try:
            mapping = _domains.ensure_mapping(domain) if _domains.enabled() else _domains.get_mapping(domain)
        except Exception as exc:  # noqa: BLE001
            logger.warning("reconcile failed for %s: %s", domain, exc)
            mapping = {"state": "error", "ready": False, "ssl": "error", "message": str(exc), "records": []}
        _store_mapping_result(site, mapping, db)
        results.append(
            {
                "school_id": site.school_id,
                "domain": domain,
                "dns_status": site.domain_status or "none",
                "mapping": mapping.get("state"),
                "ssl": mapping.get("ssl"),
            }
        )
    return {
        "checked": len(results),
        "active": sum(1 for r in results if r["mapping"] == "active"),
        "hosting": _domains_summary(),
        "items": results,
    }


# ================= SUPER ADMIN FULL CONTROL ENDPOINTS =================

@router.get("/website/admin/all")
def admin_list_all_school_websites(
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin_any("manage_schools", "manage_ai_studio")),
):
    schools = (
        db.query(School)
        .filter(School.role != "super_admin")
        .order_by(School.created_at.desc())
        .all()
    )
    # A Plugins-console sandbox is a QA tenant, never a client in the roster.
    from app.core.plugin_registry import is_sandbox_school

    schools = [s for s in schools if not is_sandbox_school(s)]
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
                "board": sch.board or (
                    "CBSE"
                    if (getattr(sch, "business_category", "") or "school") in ("school", "coaching", "university")
                    else ""
                ),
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
        {
            "title": p.title.strip()[:140],
            "description": (p.description or "").strip()[:400],
            "category": (p.category or "").strip()[:60],
            "meta": (p.meta or "").strip()[:80],
        }
        for p in body.programs
        if p.title and p.title.strip()
    ]  # explicit list wins, including an empty one (no demo rows)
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
    ]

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


def _send_website_link(
    db: Session,
    school: School,
    body: Optional["SendWebsiteEmailIn"] = None,
) -> Dict[str, Any]:
    """Email the client their live website link (+ mark the site published).

    Shared by the Super Admin "Send link" action and the design-request queue's
    "Deliver & notify", so the client always receives the same message.
    """
    body = body or SendWebsiteEmailIn()
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site:
        raise HTTPException(status_code=400, detail="Configure & save the school website before sending the link.")

    cfg = get_settings()
    smtp = current_settings()
    to_email = (body.to_email or site.email or school.email or "").strip()
    if not to_email:
        raise HTTPException(status_code=400, detail="Recipient email is required.")

    base_url = cfg.PUBLIC_APP_URL.rstrip("/")
    hosted_url = f"{base_url}{_public_site_path(getattr(school, 'business_category', ''), site.slug)}"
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

    if is_configured(smtp):
        ok, detail = send_mail(
            to_email,
            subject,
            email_body,
            from_name=site.brand_name or "EduVault",
            reply_to=site.email or "",
            cfg=smtp,
        )
        if ok:
            smtp_sent = True
            smtp_note = f"Email dispatched via SMTP to {to_email}."
        else:
            smtp_note = f"SMTP dispatch failed ({detail}). Use 'Open Mail Client' below."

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
    return _send_website_link(db, school, body)


# ================= PUBLIC SCHOOL WEBSITE ENDPOINTS =================

@router.get("/public/hosting-settings")
def public_hosting_settings():
    """Root domain + list of live subdomains (used by the SPA host router)."""
    return {
        "root_domain": _root_domain(),
        "scheme": _public_scheme(),
        "base_url": _hosting_base_url(),
    }


def _public_site_for_host(db: Session, raw_host: str) -> Tuple[Optional[SchoolWebsite], str]:
    """The published site served on `raw_host`, plus how the host matched.

    Subdomain label first, then a client's own domain with or without `www`.
    An unpublished site never matches, so a draft stays unreachable from the
    internet. Callers that need to distinguish "no site here" from "draft here"
    still get the `kind`, so the panel copy can stay specific.
    """
    bare = _clean_domain(raw_host)
    if not bare:
        return None, "none"
    label = _subdomain_from_host(bare)
    if label:
        site = db.query(SchoolWebsite).filter(SchoolWebsite.slug == label).first()
        if site and site.is_published:
            return site, "subdomain"
        return None, "subdomain"
    candidates = {bare, bare[4:] if bare.startswith("www.") else f"www.{bare}"}
    site = (
        db.query(SchoolWebsite)
        .filter(func.lower(SchoolWebsite.custom_domain).in_(list(candidates)), SchoolWebsite.is_published.is_(True))
        .first()
    )
    return (site, "custom_domain") if site else (None, "none")


@router.get("/public/resolve-host")
def public_resolve_host(request: Request, host: Optional[str] = Query(None), db: Session = Depends(get_db)):
    """Map a request host (subdomain or custom domain) to a published school slug.

    `app_base_url` is the origin the SPA must send sign-in traffic to. A client
    domain cannot host the app's login page (only the public site is served
    there), and the apex is the marketing site, so the client's browser has no way
    to guess the real app host — it has to be told.
    """
    raw_host = _request_public_host(request, host)
    if not raw_host:
        raise HTTPException(status_code=400, detail="Host is required.")

    def _out(matched: bool, slug: str, kind: str) -> dict:
        return {
            "matched": matched,
            "slug": slug,
            "kind": kind,
            "root_domain": _root_domain(),
            "app_base_url": _hosting_base_url(),
        }

    site, kind = _public_site_for_host(db, raw_host)
    if site:
        return _out(True, site.slug, kind)
    return _out(False, "", kind)


# ---- HTML shell meta for client hosts ------------------------------------
# Social crawlers (WhatsApp, Facebook, Instagram, X, LinkedIn) do not run JS, so
# a client link preview is decided by the first HTML response — the SPA's own
# document.title/og tags are invisible to them. The shell is rendered per
# request, so the client's brand and share card are injected there instead.
_SHELL_DESCRIPTION_LIMIT = 200


def _abs_media_url(value: str, host: str, scheme: str) -> str:
    """Make a stored media path absolute; crawlers reject relative og:image URLs."""
    url = str(value or "").strip()
    if not url:
        return ""
    if url.startswith("//"):
        return f"{scheme}:{url}"
    if re.match(r"^https?://", url, re.I):
        return url
    if url.startswith("/"):
        return f"{scheme}://{host}{url}"
    return url


def _first_media_url(values) -> str:
    """First usable image URL from a mix of strings and media dicts."""
    for value in values:
        if isinstance(value, dict):
            value = value.get("url") or value.get("image_url") or value.get("photo_url") or ""
        text = str(value or "").strip()
        if text:
            return text
    return ""


def _shell_description(*candidates: str) -> str:
    for raw in candidates:
        text = re.sub(r"\s+", " ", str(raw or "")).strip()
        if not text:
            continue
        if len(text) <= _SHELL_DESCRIPTION_LIMIT:
            return text
        return text[: _SHELL_DESCRIPTION_LIMIT].rstrip() + "…"
    return ""


def _shell_image(site: SchoolWebsite) -> str:
    """The client's own picture for the share card: hero, photo, gallery, logo.

    Every uploaded slot counts, not just the hero: a client whose only artwork is
    a leader photo or a custom banner still deserves their own card instead of the
    platform's.
    """
    slots = _parse_theme_images(getattr(site, "theme_images_json", ""))
    hero = slots.get("hero_campus", "")
    other_slots = [value for key, value in slots.items() if key != "hero_campus"]
    photos = _first_media_url(_list_from_json(getattr(site, "photos_json", "")))
    gallery = ""
    raw_gallery = getattr(site, "gallery_json", "")
    if raw_gallery and not _is_empty_json_list(raw_gallery):
        gallery = _first_media_url(
            row.get("photo_url") for row in _parse_gallery(raw_gallery) if isinstance(row, dict)
        )
    return _first_media_url([hero, *other_slots, photos, gallery, getattr(site, "logo_url", "")])


def public_shell_meta(request: Request, db: Session) -> Optional[Dict[str, Any]]:
    """Own title, description, share card and canonical for a client host.

    Returns `None` on the platform's own hosts so SmartWeb keeps its own tags.
    """
    host = _clean_domain(_request_public_host(request))
    if not host:
        return None
    site, _kind = _public_site_for_host(db, host)
    if not site:
        return None

    school = db.query(School).filter(School.id == site.school_id).first()
    category = (getattr(school, "business_category", "") or "") if school else ""
    scheme = _public_scheme()
    # A client's own domain is already their home: `www.` and the apex must not
    # become two different canonical URLs.
    site_host = host[4:] if host.startswith("www.") else host
    brand = (site.brand_name or "").strip() or (school.school_name if school else "") or site.slug
    tagline = (site.tagline or "").strip()
    title = f"{brand} | {tagline}" if tagline else brand
    theme = _theme_by_key(db, site.theme_color) if db is not None else None
    icon = _abs_media_url(site.logo_url or "", site_host, scheme) or f"{_hosting_base_url()}/favicon.svg"
    return {
        "host": site_host,
        "title": title,
        "description": _shell_description(site.hero_subtitle, site.about_description, tagline),
        "site_name": brand,
        "image": _abs_media_url(_shell_image(site), site_host, scheme)
        or f"{_hosting_base_url()}/og/smartweb-share.png",
        "canonical": f"{scheme}://{site_host}{_public_site_path(category, site.slug)}",
        "icon": icon,
        "theme_color": (theme.accent if theme and theme.accent else ""),
    }


@router.get("/public/school-by-host")
def get_public_school_by_host(
    request: Request,
    host: Optional[str] = Query(None),
    preview_theme: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Serve the full public payload straight from the Host header (wildcard subdomains)."""
    raw_host = _request_public_host(request, host)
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
    own_category = _category_key(site_payload.get("theme_category") or "")
    preview_category = ""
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
        preview_category = _category_key((preview_row.category if preview_row else "") or preview_key)
        if preview_category and preview_category == own_category:
            preview_category = ""

    site_payload = _apply_category_defaults(site_payload, preview_category, force=bool(preview_category))
    notice_category = site_payload.get("theme_category") or (school.business_category if school else "") or "school"

    return {
        "website": site_payload,
        "notice_meta": notice_meta(db, notice_category),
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


def _theme_key_of(site: SchoolWebsite, school: Optional[School] = None) -> str:
    """Stable key for the design a site is currently rendering."""
    raw = (getattr(site, "theme_color", "") or "").strip()
    return raw[:60] if raw else "default"


def _bump_theme_stat(db: Session, school_id: int, theme_key: str, field: str) -> None:
    """Increment a per-theme monthly counter (views | leads). Never raises."""
    try:
        from app.models.models import WebsiteThemeStat

        key = (theme_key or "").strip()[:60]
        if not key:
            return
        period = _P.period_now()
        row = (
            db.query(WebsiteThemeStat)
            .filter(
                WebsiteThemeStat.school_id == int(school_id),
                WebsiteThemeStat.theme_key == key,
                WebsiteThemeStat.period == period,
            )
            .first()
        )
        if row is None:
            row = WebsiteThemeStat(school_id=int(school_id), theme_key=key, period=period, views=0, leads=0)
            db.add(row)
        setattr(row, field, int(getattr(row, field) or 0) + 1)
        db.commit()
    except Exception:  # noqa: BLE001 - analytics must never break the page
        db.rollback()


def _inquiries_allowed(db: Session, school: Optional[School]) -> bool:
    """Plan gate for the public enquiry form / admission application."""
    if school is None:
        return False
    from app.api.v1.features import module_enabled_for_school

    try:
        return bool(module_enabled_for_school(db, school, "inquiries"))
    except Exception:  # noqa: BLE001
        return False


def _require_inquiries(db: Session, school: Optional[School]) -> None:
    if _inquiries_allowed(db, school):
        return
    raise HTTPException(
        status_code=402,
        detail={
            "message": "The enquiry form is not included in this website's plan. Upgrade the plan to accept online enquiries.",
            "code": "entitlement",
            "feature": "inquiries",
        },
    )


@router.get("/public/school/{slug}")
def get_public_school_website(
    slug: str,
    preview_theme: Optional[str] = Query(None),
    preview_token: Optional[str] = Query(None),
    own: Optional[str] = Query(None),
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
    own_category = _category_key(site_payload.get("theme_category") or "")
    # Draft AI content is overlaid FIRST, so an explicit `preview_theme` can
    # still win (theme gallery) while the draft copy stays visible.
    # `own=1` means "show MY saved site", so the AI draft overlay is skipped:
    # the client dashboard must never preview an unrelated generated draft.
    if preview_school_id and own != "1":
        build = db.query(AiWebsiteBuild).filter(AiWebsiteBuild.school_id == preview_school_id).first()
        if build and (build.status or "") == "draft":
            site_payload = _overlay_preview(site_payload, _builder_preview(build, site, school, db))
            # The draft picks its own theme — load that design's spec + navbar.
            design_row = _theme_by_key(db, _normalize_theme(site_payload.get("theme_color"), db))
            if design_row is not None:
                site_payload["theme_color"] = design_row.theme_key
                site_payload["theme_category"] = design_row.category or ""
                site_payload["theme_design"] = _localize_stock_media(_safe_json_obj(design_row.layout_spec_json))
                site_payload["theme_content"] = _safe_json_obj(design_row.content_json)

    preview_category = ""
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
        preview_category = _category_key((preview_row.category if preview_row else "") or preview_key)
        if preview_category and preview_category == own_category:
            preview_category = ""

    site_payload = _apply_category_defaults(site_payload, preview_category, force=bool(preview_category))
    notice_category = site_payload.get("theme_category") or (school.business_category if school else "") or "school"
    # A draft built for a shop/clinic/agency must not inherit the school's
    # published "Admissions Open" notice (the live site keeps its own list).
    if str(site_payload.get("category") or "school") not in ("school", "coaching", "university"):
        notices = [n for n in notices if "admission" not in (n.title or "").lower()]

    # Plan gate: the free tier sells a website, not lead capture. The page hides
    # the forms and falls back to phone / WhatsApp instead.
    inquiries_enabled = _inquiries_allowed(db, school)

    # Theme performance report source: count published page views only.
    if site.is_published and preview_school_id is None and not preview_theme:
        _bump_theme_stat(db, site.school_id, _theme_key_of(site, school), "views")

    return {
        "website": site_payload,
        "inquiries_enabled": inquiries_enabled,
        "notice_meta": notice_meta(db, notice_category),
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


@router.post("/public/school/{slug}/review")
def submit_public_school_review(
    slug: str,
    body: ReviewCreateIn,
    db: Session = Depends(get_db),
):
    """Customer submits a review from the public website.

    Tenant is resolved from the published site only; the row is stamped with the
    server-side `school_id` and held as `pending` until the client approves it.
    """
    site = (
        db.query(SchoolWebsite)
        .filter(SchoolWebsite.slug == slug.strip().lower(), SchoolWebsite.is_published.is_(True))
        .first()
    )
    if not site:
        raise HTTPException(status_code=404, detail="Website not found.")

    name = (body.name or "").strip()[:140]
    message = (body.message or "").strip()[:1500]
    if not name:
        raise HTTPException(status_code=400, detail="Your name is required.")
    if len(message) < 10:
        raise HTTPException(status_code=400, detail="Please write at least a sentence about your experience.")

    duplicate = (
        db.query(WebsiteReview)
        .filter(
            WebsiteReview.school_id == site.school_id,
            WebsiteReview.name == name,
            WebsiteReview.message == message,
        )
        .first()
    )
    if duplicate:
        return {"message": "Thanks — we already received this review.", "status": duplicate.status}

    row = WebsiteReview(
        school_id=site.school_id,
        website_id=site.id,
        name=name,
        role=(body.role or "").strip()[:140],
        rating=max(1, min(5, int(body.rating or 5))),
        message=message,
        photo_url=(body.photo_url or "").strip()[:400],
        source="public",
        status="pending",
    )
    db.add(row)
    db.commit()
    return {
        "message": "Thank you! Your review has been submitted and will appear once the team approves it.",
        "status": "pending",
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
    school = db.query(School).filter(School.id == site.school_id).first()
    _require_inquiries(db, school)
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

    # Same instant acknowledgement as the enquiry form — an applicant should not
    # wait for a human to confirm receipt.
    try:
        from app.core.jobs import notify_async

        notify_async(
            site.school_id,
            name=row.parent_name or row.student_name,
            email=row.email,
            phone=row.phone,
            source="admission",
            source_id=row.id,
            summary=f"Admission application {app_no} for {row.student_name} ({row.applying_class}).",
        )
    except Exception:  # noqa: BLE001
        pass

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
    school = db.query(School).filter(School.id == site.school_id).first()
    _require_inquiries(db, school)
    # An enquiry form needs a name + phone (it is a callback request). A
    # newsletter signup only has an email, so it is validated on email instead —
    # otherwise a "Subscribe" box could never submit.
    from app.core.enquiry_validation import validate_public_inquiry_lead

    is_newsletter = (body.source_page or "").strip().lower() == "newsletter"
    lead_name = body.name.strip()
    lead_phone = body.phone.strip()
    lead_email = (body.email or "").strip()
    lead_message = (body.message or "").strip()
    if is_newsletter and not lead_name and lead_email:
        lead_name = lead_email.split("@")[0][:140]
    err = validate_public_inquiry_lead(
        name=lead_name,
        phone=lead_phone,
        email=lead_email,
        message=lead_message,
        is_newsletter=is_newsletter,
    )
    if err:
        raise HTTPException(status_code=400, detail=err)
    lead_email = lead_email[:160]

    # Persist every enquiry so the school sees it in its dashboard inbox.
    row = WebsiteInquiry(
        school_id=site.school_id,
        website_id=site.id,
        theme_key=(site.theme_color or "")[:60],
        name=lead_name[:140],
        phone=lead_phone[:40],
        email=lead_email,
        message=lead_message[:5000],
        source_page=(body.source_page or "school_website").strip()[:60] or "school_website",
        status="new",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    _bump_theme_stat(db, site.school_id, _theme_key_of(site, school), "leads")

    # Instant acknowledgement ("same time reply"): the lead gets the category
    # copy immediately and is enrolled for the 48h / 7-day follow-ups. Runs in a
    # daemon thread so a slow SMTP handshake never delays the visitor.
    try:
        from app.core.jobs import notify_async

        notify_async(
            site.school_id,
            name=row.name,
            email=row.email,
            phone=row.phone,
            source="website_inquiry",
            source_id=row.id,
            summary=row.message,
        )
    except Exception:  # noqa: BLE001 - ack must never break the submit
        pass

    return {
        "status": "received",
        "inquiry_id": row.id,
        "message": (
            f"You are subscribed! Updates from {site.brand_name} will arrive at {lead_email}."
            if is_newsletter
            else (
                f"Dear {lead_name}, thank you! {site.brand_name} will call you on {lead_phone} shortly. "
                f"Kind regards, {site.brand_name}."
            )
        ),
    }


class TenantSmtpIn(BaseModel):
    is_enabled: bool = False
    host: Optional[str] = ""
    port: Optional[int] = 587
    smtp_user: Optional[str] = ""
    password: Optional[str] = ""
    from_email: Optional[str] = ""
    from_name: Optional[str] = ""


def _smtp_row(db: Session, school_id: int):
    from app.models.models import TenantSmtpConfig

    row = db.query(TenantSmtpConfig).filter(TenantSmtpConfig.school_id == school_id).first()
    if row is None:
        row = TenantSmtpConfig(school_id=school_id)
        db.add(row)
        db.flush()
    return row


def _smtp_out(db: Session, school: School) -> dict:
    from app.core.mailer import is_configured, settings_for_school
    from app.models.models import TenantSmtpConfig

    row = db.query(TenantSmtpConfig).filter(TenantSmtpConfig.school_id == school.id).first()
    cfg, transport = settings_for_school(db, school.id)
    return {
        "is_enabled": bool(row.is_enabled) if row else False,
        "host": (row.host or "") if row else "",
        "port": int(row.port or 587) if row else 587,
        "smtp_user": (row.smtp_user or "") if row else "",
        "from_email": (row.from_email or "") if row else "",
        "from_name": (row.from_name or "") if row else "",
        "has_password": bool(row and (row.password_enc or "").strip()),
        "transport": transport,
        "platform_ready": bool(is_configured(cfg)) if transport == "platform" else True,
        "ready": bool(is_configured(cfg)),
    }


@router.get(
    "/website/email-smtp",
    dependencies=[Depends(_P.require_entitlement("email_send"))],
)
def get_website_email_smtp(
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("website.manage")),
):
    return _smtp_out(db, current)


@router.put(
    "/website/email-smtp",
    dependencies=[Depends(_P.require_entitlement("email_send"))],
)
def save_website_email_smtp(
    body: TenantSmtpIn,
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("website.manage")),
):
    from app.core.secrets_store import encrypt_secret

    row = _smtp_row(db, current.id)
    row.is_enabled = bool(body.is_enabled)
    row.host = (body.host or "").strip()[:180]
    row.port = int(body.port or 587)
    row.smtp_user = (body.smtp_user or "").strip()[:180]
    row.from_email = (body.from_email or "").strip()[:160]
    row.from_name = (body.from_name or "").strip()[:120]
    password = (body.password or "").strip()
    if password:
        row.password_enc = encrypt_secret(password)
    if row.is_enabled and not (row.host and row.smtp_user and row.password_enc and row.from_email):
        raise HTTPException(
            status_code=400,
            detail="SMTP host, login, password and from address are required to enable your mailbox.",
        )
    db.commit()
    return _smtp_out(db, current)


@router.post(
    "/website/email-smtp/test",
    dependencies=[Depends(_P.require_entitlement("email_send"))],
)
def test_website_email_smtp(
    db: Session = Depends(get_db),
    current: School = Depends(require_school_perm_school("website.manage")),
):
    from app.core.mailer import is_configured, send_email, settings_for_school

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == current.id).first()
    to_email = ((site.email if site else "") or current.email or "").strip()
    if not to_email or "@" not in to_email:
        raise HTTPException(status_code=400, detail="Add a website or account email to receive the test message.")
    cfg, transport = settings_for_school(db, current.id)
    brand = ((site.brand_name if site else "") or current.school_name or "SmartWeb").strip()
    ok, detail = send_email(
        to_email,
        f"SMTP test — {brand}",
        f"This is a test message from {brand}. Enquiry mail will use {transport.replace('_', ' ')}.",
        from_name=brand,
        reply_to=to_email,
        cfg=cfg,
    )
    live = is_configured(cfg)
    return {
        "ok": bool(ok),
        "transport": transport,
        "to_email": to_email,
        "status": "sent" if ok else ("test_mode" if not live else "failed"),
        "detail": detail,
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


def _inquiry_mail_fallback_from(db: Session, school_id: int, transport: str) -> str:
    from app.core.mailer import sender_address, settings_for_school
    from app.models.models import TenantSmtpConfig

    if (transport or "") == "tenant_smtp":
        row = db.query(TenantSmtpConfig).filter(TenantSmtpConfig.school_id == school_id).first()
        if row and (row.from_email or "").strip():
            return (row.from_email or "").strip()
    cfg, _transport = settings_for_school(db, school_id)
    return sender_address(cfg)


def _inquiry_mail_map(db: Session, school_id: int, inquiry_ids: list[int]) -> dict:
    from app.models.models import EnquiryMailLog

    if not inquiry_ids:
        return {}
    rows = (
        db.query(EnquiryMailLog)
        .filter(
            EnquiryMailLog.school_id == school_id,
            EnquiryMailLog.inquiry_id.in_(inquiry_ids),
            EnquiryMailLog.role == "customer",
        )
        .order_by(EnquiryMailLog.id.desc())
        .all()
    )
    latest = {}
    for row in rows:
        if row.inquiry_id not in latest:
            latest[row.inquiry_id] = row
    return latest


def _inquiry_out(
    r: WebsiteInquiry,
    site: Optional[SchoolWebsite] = None,
    mail=None,
    fallback_from: str = "",
) -> dict:
    status = (getattr(mail, "status", None) or "").strip() if mail is not None else ""
    transport = (getattr(mail, "transport", None) or "").strip() if mail is not None else ""
    from_email = (getattr(mail, "from_email", None) or "").strip() if mail is not None else ""
    if mail is not None and not from_email:
        from_email = fallback_from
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
        "email_sent": status == "sent",
        "email_status": status or "not_sent",
        "email_from": from_email,
        "email_transport": transport,
    }


@router.get(
    "/website/inquiries",
    dependencies=[Depends(require_feature("inquiries")), Depends(require_school_perm("manage_inquiries"))],
)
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
    mail_map = _inquiry_mail_map(db, current.id, [r.id for r in rows])
    fallback_by_transport = {}
    out = []
    for r in rows:
        mail = mail_map.get(r.id)
        fallback = ""
        if mail is not None and not (mail.from_email or "").strip():
            key = mail.transport or "platform"
            if key not in fallback_by_transport:
                fallback_by_transport[key] = _inquiry_mail_fallback_from(db, current.id, key)
            fallback = fallback_by_transport[key]
        out.append(_inquiry_out(r, mail=mail, fallback_from=fallback))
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


@router.put(
    "/website/inquiries/{inquiry_id}",
    dependencies=[Depends(require_feature("inquiries")), Depends(require_school_perm("manage_inquiries"))],
)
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


@router.delete(
    "/website/inquiries/{inquiry_id}",
    dependencies=[Depends(require_feature("inquiries")), Depends(require_school_perm("manage_inquiries"))],
)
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


@router.post(
    "/website/inquiries/{inquiry_id}/convert",
    dependencies=[Depends(require_feature("inquiries")), Depends(require_school_perm("manage_inquiries"))],
)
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
