"""The SmartWeb SaaS landing page, expressed as a visual-editor theme.

The public landing page is edited from Super Admin -> My Website (a marketing
shaped `saas_site` JSON). The theme registry speaks a different, schema-shaped
`design` + `content` contract. This module is the single translation layer
between the two so one theme controls the landing page and the same theme card
shows up in Super Admin -> Website Themes.

Round-trip is lossless: `headline_parts` keeps the three-tone headline split
that the theme contract can only store as one `hero_title` string.
"""

from __future__ import annotations

import copy
from typing import Any, Dict, List

PLATFORM_THEME_KEY = "smartweb-platform"
PLATFORM_THEME_CATEGORY = "saas"
PLATFORM_THEME_LABEL = "SmartWeb Platform"

PLATFORM_THEME_DESIGN: Dict[str, Any] = {
    "layout": "royal",
    "hero_style": "split",
    "nav_style": "topbar",
    "card_style": "soft",
    "density": "balanced",
    "font_pair": "modern",
    "radius": 18,
    "image_variant": 0,
    "sections": [
        "hero",
        "trust-stats",
        "about",
        "programmes",
        "gallery",
        "testimonials",
        "faq",
        "contact",
    ],
}


def _clean(value: Any) -> str:
    return str(value or "").strip()


def _rows(value: Any) -> List[Dict[str, Any]]:
    return [r for r in (value or []) if isinstance(r, dict)]


def saas_to_theme_content(saas: Dict[str, Any]) -> Dict[str, Any]:
    """Landing-page copy -> theme `content_json`."""
    src = saas if isinstance(saas, dict) else {}
    brand = src.get("brand") if isinstance(src.get("brand"), dict) else {}
    home = src.get("home") if isinstance(src.get("home"), dict) else {}
    features = src.get("features") if isinstance(src.get("features"), dict) else {}
    websites = src.get("websites") if isinstance(src.get("websites"), dict) else {}
    reviews_src = src.get("testimonials") if isinstance(src.get("testimonials"), dict) else {}
    faqs_src = src.get("faqs") if isinstance(src.get("faqs"), dict) else {}
    contact = src.get("contact") if isinstance(src.get("contact"), dict) else {}

    name = _clean(brand.get("name")) or "SmartWeb"
    prefix = _clean(home.get("headline_prefix"))
    highlight = _clean(home.get("headline_highlight"))
    suffix = _clean(home.get("headline_suffix"))
    hero_title = " ".join(p for p in (prefix, highlight, suffix) if p) or name

    programmes: List[Dict[str, Any]] = []
    for step in _rows(features.get("steps")):
        programmes.append(
            {
                "title": _clean(step.get("title")),
                "description": _clean(step.get("desc")),
                "meta": _clean(step.get("badge")),
                "category": "How it works",
            }
        )
    for card in _rows(features.get("campus_cards")):
        programmes.append(
            {
                "title": _clean(card.get("title")),
                "description": _clean(card.get("tag")),
                "meta": "Included",
                "category": "Included in every plan",
            }
        )

    stats = [
        {"value": _clean(s.get("value")), "label": _clean(s.get("label"))}
        for s in _rows(home.get("campus_kpis"))
        if _clean(s.get("value")) or _clean(s.get("label"))
    ]
    highlights = [_clean(p) for p in (home.get("flow_pills") or []) if _clean(p)]
    trust = [
        {"badge": _clean(t.get("badge")), "name": _clean(t.get("name"))}
        for t in _rows(home.get("trust_strip"))
        if _clean(t.get("name"))
    ]
    reviews = [
        {
            "name": _clean(r.get("name")),
            "role": _clean(r.get("role")),
            "meta": _clean(r.get("meta")),
            "rating": int(r.get("rating") or 5),
            "quote": _clean(r.get("quote")),
        }
        for r in _rows(reviews_src.get("items"))
        if _clean(r.get("quote"))
    ]
    faqs = [
        {"question": _clean(f.get("question")), "answer": _clean(f.get("answer"))}
        for f in _rows(faqs_src.get("items"))
        if _clean(f.get("question"))
    ]
    emails = [_clean(e) for e in (contact.get("emails") or []) if _clean(e)]
    powered_by = _clean(brand.get("powered_by")).replace("by ", "").strip() or "SELECTION AIM"

    return {
        "brand_name": name,
        "tagline": _clean(home.get("secondary_cta")) or "One login, every category",
        "hero_title": hero_title,
        "hero_subtitle": _clean(home.get("subtitle")),
        "primary_cta": _clean(home.get("primary_cta")),
        "secondary_cta": _clean(home.get("secondary_cta")),
        "about_title": _clean(features.get("heading")) or f"Inside {name}",
        "about": _clean(features.get("subtitle")),
        "leader": {
            "name": powered_by,
            "designation": "Platform Team",
            "experience": f"{max(len(stats), 1)} platform pillars",
            "message": _clean(websites.get("heading")) or _clean(features.get("heading")),
            "quote": _clean(reviews_src.get("subtitle")),
        },
        "section_titles": {
            "programmes": _clean(features.get("heading")) or "What you get",
            "gallery": _clean(websites.get("heading")) or "Design gallery",
            "testimonials": _clean(reviews_src.get("heading")) or "Client reviews",
            "faq": _clean(faqs_src.get("heading")) or "Frequently asked questions",
            "contact": _clean(contact.get("heading")) or "Talk to us",
            "about": _clean(websites.get("eyebrow")) or "Inside the platform",
        },
        "stats": stats,
        "programmes": programmes,
        "highlights": highlights,
        "reviews": reviews,
        "review_label": "Customers",
        "faqs": faqs,
        "contact": {
            "phone": _clean(contact.get("phone")),
            "email": emails[0] if emails else "",
            "address": _clean(contact.get("address")),
        },
        "footer_note": _clean(contact.get("copyright_text")),
        # Explicit copy overrides: without these the platform theme would inherit
        # the school-oriented catalog defaults ("Programmes", "Apply for …").
        "texts": {
            "hero_cta_primary": _clean(home.get("primary_cta")),
            "hero_cta_secondary": _clean(home.get("secondary_cta")),
            "programmes_title": _clean(features.get("heading")),
            "site_gallery_title": _clean(websites.get("heading")),
            "reviews_title": _clean(reviews_src.get("heading")),
            "faq_title": _clean(faqs_src.get("heading")),
            "contact_title": _clean(contact.get("heading")),
            "footer_col1_title": "Explore",
            "footer_col2_title": "Contact",
            "nav_home": "Home",
            "nav_about": "About",
            "nav_academics": "Platform",
            "nav_gallery": "Designs",
            "nav_admissions": "Request Demo",
            "nav_contact": "Contact",
            "nav_notices": "Updates",
        },
        # Lossless round-trip: the theme can only store one hero_title string.
        "headline_parts": {"prefix": prefix, "highlight": highlight, "suffix": suffix},
        "trust_strip": trust,
    }


def theme_to_saas_patch(content: Dict[str, Any]) -> Dict[str, Any]:
    """Theme `content_json` -> partial `saas_site` sections to merge back."""
    src = content if isinstance(content, dict) else {}
    if not src:
        return {}

    texts = src.get("texts") if isinstance(src.get("texts"), dict) else {}

    def copy_of(key: str, fallback: Any = "") -> str:
        """Inline-editor override first, then the theme's declared section title."""
        saved = _clean(texts.get(key))
        return saved or _clean(fallback)

    home: Dict[str, Any] = {}
    parts = src.get("headline_parts") if isinstance(src.get("headline_parts"), dict) else {}
    combined = " ".join(
        p for p in (_clean(parts.get("prefix")), _clean(parts.get("highlight")), _clean(parts.get("suffix"))) if p
    )
    hero_override = _clean(texts.get("hero_title"))
    if hero_override and hero_override != combined:
        # The visual editor edits the headline as one string, so it wins and the
        # three-tone split collapses instead of silently ignoring the edit.
        home["headline_prefix"] = hero_override
        home["headline_highlight"] = ""
        home["headline_suffix"] = ""
    elif parts:
        home["headline_prefix"] = _clean(parts.get("prefix"))
        home["headline_highlight"] = _clean(parts.get("highlight"))
        home["headline_suffix"] = _clean(parts.get("suffix"))
    elif _clean(src.get("hero_title")):
        home["headline_prefix"] = _clean(src.get("hero_title"))
    if copy_of("hero_subtitle", src.get("hero_subtitle")):
        home["subtitle"] = copy_of("hero_subtitle", src.get("hero_subtitle"))
    if copy_of("hero_cta_primary", src.get("primary_cta")):
        home["primary_cta"] = copy_of("hero_cta_primary", src.get("primary_cta"))
    if copy_of("hero_cta_secondary", src.get("secondary_cta")):
        home["secondary_cta"] = copy_of("hero_cta_secondary", src.get("secondary_cta"))
    stats = _rows(src.get("stats"))
    if stats:
        home["campus_kpis"] = [
            {"value": _clean(s.get("value")), "label": _clean(s.get("label"))} for s in stats
        ]
    if isinstance(src.get("highlights"), list) and src.get("highlights"):
        home["flow_pills"] = [_clean(h) for h in src["highlights"] if _clean(h)]
    if isinstance(src.get("trust_strip"), list) and src.get("trust_strip"):
        home["trust_strip"] = [
            {"badge": _clean(t.get("badge")), "name": _clean(t.get("name"))}
            for t in _rows(src["trust_strip"])
        ]

    titles = src.get("section_titles") if isinstance(src.get("section_titles"), dict) else {}

    programmes = _rows(src.get("programmes"))
    steps = [p for p in programmes if _clean(p.get("category")) == "How it works"]
    cards = [p for p in programmes if _clean(p.get("category")) == "Included in every plan"]
    features: Dict[str, Any] = {}
    if copy_of("programmes_title", titles.get("programmes")) or _clean(src.get("about_title")):
        features["heading"] = copy_of("programmes_title", titles.get("programmes")) or _clean(src.get("about_title"))
    if copy_of("about_description", src.get("about")):
        features["subtitle"] = copy_of("about_description", src.get("about"))
    if steps:
        features["steps"] = [
            {
                "emoji": "•",
                "badge": _clean(p.get("meta")),
                "title": _clean(p.get("title")),
                "desc": _clean(p.get("description")),
            }
            for p in steps
        ]
    if cards:
        features["campus_cards"] = [
            {
                "image": "",
                "emoji": "•",
                "title": _clean(p.get("title")),
                "tag": _clean(p.get("description")),
            }
            for p in cards
        ]

    reviews = _rows(src.get("reviews"))
    testimonials: Dict[str, Any] = {}
    if copy_of("reviews_title", titles.get("testimonials")):
        testimonials["heading"] = copy_of("reviews_title", titles.get("testimonials"))
    if reviews:
        testimonials["items"] = [
            {
                "name": _clean(r.get("name")),
                "role": _clean(r.get("role")),
                "meta": _clean(r.get("meta")),
                "rating": int(r.get("rating") or 5),
                "quote": _clean(r.get("quote")),
            }
            for r in reviews
        ]

    faqs_src = src.get("faqs")
    faqs: Dict[str, Any] = {}
    if copy_of("faq_title", titles.get("faq")):
        faqs["heading"] = copy_of("faq_title", titles.get("faq"))
    if isinstance(faqs_src, list) and faqs_src:
        faqs["items"] = [
            {"question": _clean(f.get("question")), "answer": _clean(f.get("answer"))}
            for f in _rows(faqs_src)
        ]

    contact_src = src.get("contact") if isinstance(src.get("contact"), dict) else {}
    contact: Dict[str, Any] = {}
    if _clean(contact_src.get("phone")):
        contact["phone"] = _clean(contact_src.get("phone"))
    if _clean(contact_src.get("email")):
        contact["emails"] = [_clean(contact_src.get("email"))]
    if _clean(contact_src.get("address")):
        contact["address"] = _clean(contact_src.get("address"))
    if copy_of("contact_title", titles.get("contact")):
        contact["heading"] = copy_of("contact_title", titles.get("contact"))
    if _clean(src.get("footer_note")):
        contact["copyright_text"] = _clean(src.get("footer_note"))

    websites: Dict[str, Any] = {}
    if copy_of("site_gallery_title", titles.get("gallery")):
        websites["heading"] = copy_of("site_gallery_title", titles.get("gallery"))
    if copy_of("about_title", titles.get("about")):
        websites["eyebrow"] = copy_of("about_title", titles.get("about"))

    patch: Dict[str, Any] = {}
    for key, section in (
        ("home", home),
        ("features", features),
        ("websites", websites),
        ("testimonials", testimonials),
        ("faqs", faqs),
        ("contact", contact),
    ):
        if section:
            patch[key] = section
    return patch


def platform_theme_row(
    saas: Dict[str, Any], swatch: str = "#1D2B4F", accent: str = "#EE6330"
) -> Dict[str, Any]:
    """A ready-to-insert `WebsiteTheme` payload for the landing page."""
    content = saas_to_theme_content(saas)
    design = copy.deepcopy(PLATFORM_THEME_DESIGN)
    design["colors"] = {
        "primary": swatch or "#1D2B4F",
        "accent": accent or "#EE6330",
        "surface": "#ffffff",
        "ink": "#0f172a",
    }
    return {
        "theme_key": PLATFORM_THEME_KEY,
        "label": PLATFORM_THEME_LABEL,
        "tag": "Platform · SaaS Landing",
        "layout": "royal",
        "swatch": swatch or "#1D2B4F",
        "accent": accent or "#EE6330",
        "image": "",
        "description": (
            "The live SmartWeb SaaS landing page as an editable theme — hero, stats, "
            "platform modules, reviews, FAQ and contact stay in sync with My Website."
        ),
        "category": PLATFORM_THEME_CATEGORY,
        "source": "manual",
        "layout_spec_json": design,
        "content_json": content,
        "is_active": True,
        "is_system": False,
        "sort_order": 5,
        "schema_score": 100,
        "schema_status": "verified",
    }
