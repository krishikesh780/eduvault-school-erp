from __future__ import annotations

import json
import re
from typing import Any, Dict, Optional, Tuple

import httpx
from app.core import site_categories

PROVIDER_DEFAULTS: Dict[str, Tuple[str, str]] = {
    "openai": ("https://api.openai.com/v1", "gpt-4o-mini"),
    "openrouter": ("https://openrouter.ai/api/v1", "openai/gpt-4o-mini"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.0-flash"),
    "groq": ("https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
    "custom": ("", ""),
}

PROVIDER_LABELS = {
    "openai": "OpenAI",
    "openrouter": "OpenRouter",
    "gemini": "Google Gemini",
    "groq": "Groq",
    "custom": "Custom / OpenAI-compatible",
}

SYSTEM_PROMPT = (
    "You are an expert school website copywriter. You write warm, professional, factually "
    "plausible website content for K-12 schools in India. Never invent contact details that "
    "were not provided. Reply with valid JSON only."
)

SCHEMA_HINT = """{
  "tagline": "short campus tagline (max 12 words)",
  "hero_title": "powerful hero heading (max 14 words)",
  "hero_subtitle": "2 sentence hero description",
  "board": "e.g. CBSE Affiliated",
  "admission_notice": "1 sentence admissions announcement",
  "classes_offered": "class range with streams",
  "admission_fee_note": "1 short line about registration / campus tour",
  "about_title": "About <school name>",
  "about_description": "2-3 sentence school introduction",
  "principal_message": "2 sentence message from the principal",
  "years_excellence": "e.g. 18+ Years of Academic Excellence",
  "transport_note": "1 line about school transport",
  "school_hours": "e.g. Mon – Sat · 8:00 AM – 2:30 PM",
  "footer_note": "1 short publish-ready line used in the website footer",
  "theme": "one of royal | emerald | crimson | indigo",
  "seo": {"title": "SEO page title (max 60 chars)", "description": "meta description (max 155 chars)"},
  "highlights": ["4 to 6 short trust highlights, max 8 words each"],
  "programs": [{"title": "Programme name", "description": "1 sentence"}],
  "gallery": [{"student_name": "First name only", "class_or_batch": "Class X · 2025", "achievement": "short achievement", "category": "Board Topper | Olympiad | Sports | Arts", "quote": "student quote"}],
  "faqs": [{"question": "parent question", "answer": "1-2 sentence answer"}]
}"""


def default_endpoint(provider: str) -> Tuple[str, str]:
    return PROVIDER_DEFAULTS.get((provider or "openai").strip().lower(), PROVIDER_DEFAULTS["custom"])


def build_brief_text(brief: Dict[str, Any]) -> str:
    rows = []
    labels = {
        "school_name": "School name",
        "board": "Board",
        "city": "City",
        "address": "Address",
        "principal_name": "Principal",
        "phone": "Phone",
        "email": "Email",
        "classes": "Classes offered",
        "subjects": "Subjects / streams",
        "facilities": "Facilities",
        "tagline": "Existing tagline",
        "theme": "Preferred theme",
        "language": "Content language",
        "extra_notes": "Additional notes",
    }
    for key, label in labels.items():
        val = str(brief.get(key) or "").strip()
        if val:
            rows.append(f"- {label}: {val}")
    return "\n".join(rows) or "- School name: Unnamed School"


def build_prompt(brief: Dict[str, Any]) -> str:
    return (
        "Create complete website content for this school using ONLY the details below.\n\n"
        f"{build_brief_text(brief)}\n\n"
        "Rules:\n"
        "- Write content for every page: Home, About Us, Academics, Admissions, Gallery, Contact Us.\n"
        "- 4 to 6 programmes that map to the classes and subjects given.\n"
        "- 3 gallery achiever cards with realistic Indian student names.\n"
        "- 4 parent FAQs.\n"
        "- The header brand and footer note must use the exact school name given.\n"
        "- Keep every text field concise and ready to publish.\n"
        "- If no 'Preferred theme' is given, pick the single best theme for this school's positioning "
        "(royal = premium legacy, emerald = modern growth, crimson = traditional academic, indigo = STEM/tech) "
        "and return it in `theme`.\n"
        f"- Return JSON exactly in this shape:\n{SCHEMA_HINT}"
    )


def _extract_json(raw: str) -> Dict[str, Any]:
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = re.sub(r"```$", "", text).strip()
    try:
        data = json.loads(text)
        return data if isinstance(data, dict) else {}
    except Exception:
        pass
    match = re.search(r"\{[\s\S]*\}", text)
    if match:
        try:
            data = json.loads(match.group(0))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}
    return {}


async def call_ai(
    api_key: str,
    base_url: str,
    model: str,
    prompt: str,
    timeout: float = 90.0,
    max_tokens: int = 2200,
) -> str:
    url = base_url.rstrip("/") + "/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://eduvault.in",
        "X-Title": "EduVault AI Website Builder",
    }
    payload = {
        "model": model,
        "temperature": 0.7,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            # Retry once without response_format for providers that reject it
            payload.pop("response_format", None)
            resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            detail = resp.text[:300]
            raise RuntimeError(f"AI provider error ({resp.status_code}): {detail}")
        data = resp.json()

    choices = data.get("choices") or []
    if not choices:
        raise RuntimeError("AI provider returned an empty response.")
    message = choices[0].get("message") or {}
    content = message.get("content")
    if isinstance(content, list):
        content = "".join(
            part.get("text", "") for part in content if isinstance(part, dict)
        )
    if not str(content or "").strip():
        # Reasoning models may return the answer in a side channel.
        alt = message.get("reasoning_content") or message.get("reasoning")
        if isinstance(alt, str) and alt.strip():
            content = alt
    return str(content or "")


async def generate_site_content(
    api_key: str,
    base_url: Optional[str],
    model: Optional[str],
    brief: Dict[str, Any],
) -> Dict[str, Any]:
    if not api_key:
        raise RuntimeError("AI API key is not configured.")
    resolved_model = (model or "").strip() or "gpt-4o-mini"
    raw = await call_ai(
        api_key,
        base_url or "https://api.openai.com/v1",
        resolved_model,
        build_prompt(brief),
        timeout=150.0,
        max_tokens=8000,
    )
    data = _extract_json(raw)
    if not data:
        raise RuntimeError(
            f"AI response could not be parsed as JSON. Try another model. (chars={len(raw)})"
        )
    return data


# ================= 1-CLICK QUICK GENERATE · SECTION REWRITE =================

PRESETS: Dict[str, Dict[str, str]] = {
    "cbse": {
        "label": "CBSE K-12 School",
        "board": "CBSE",
        "classes": "Nursery to Class XII",
        "subjects": "Science, Commerce, Humanities",
        "notes": "CBSE affiliated K-12 school with strong board results, STEM labs, sports and co-curricular excellence.",
    },
    "icse": {
        "label": "ICSE School",
        "board": "ICSE",
        "classes": "Nursery to Class X",
        "subjects": "English medium, Science, Commerce",
        "notes": "ICSE school known for English-medium academics, balanced arts and sports, and personal mentoring.",
    },
    "ib": {
        "label": "IB / Cambridge School",
        "board": "IB / Cambridge",
        "classes": "Pre-Primary to Grade XII",
        "subjects": "IB PYP, MYP, DP · Cambridge IGCSE",
        "notes": "International IB and Cambridge school with inquiry-based learning, global curriculum and modern campus.",
    },
}


def preset_details(preset: str) -> Dict[str, str]:
    return PRESETS.get((preset or "").strip().lower(), {})


def build_quick_prompt(one_liner: str, preset: str, brief: Dict[str, Any]) -> Dict[str, Any]:
    """Merge a one-line prompt + preset defaults into a normal builder brief."""
    merged: Dict[str, Any] = dict(brief or {})
    preset_data = preset_details(preset)
    for key in ("board", "classes", "subjects"):
        if preset_data.get(key) and not str(merged.get(key) or "").strip():
            merged[key] = preset_data[key]

    one_liner = (one_liner or "").strip()
    notes = [str(merged.get("extra_notes") or "").strip()]
    if preset_data.get("notes"):
        notes.append(preset_data["notes"])
    if one_liner:
        notes.insert(0, one_liner)
    merged["extra_notes"] = " ".join(n for n in notes if n)[:600]
    return merged


def rewrite_prompt(section: str, current_text: str, tone: str, brief: Dict[str, Any]) -> str:
    tone_text = (tone or "warm, professional").strip()
    school = str(brief.get("school_name") or "the school").strip()
    return (
        f"Rewrite this {section} text for {school} in a {tone_text} tone.\n"
        "Keep the same meaning and facts. Do not invent phone, email or address. "
        "Return ONLY the rewritten text, no quotes, no labels, no JSON.\n\n"
        f"Current text:\n{current_text.strip()[:1200]}"
    )


async def rewrite_section(
    api_key: str,
    base_url: Optional[str],
    model: Optional[str],
    section: str,
    current_text: str,
    tone: str,
    brief: Dict[str, Any],
) -> str:
    if not api_key:
        raise RuntimeError("AI API key is not configured.")
    resolved_model = (model or "").strip() or "gpt-4o-mini"
    prompt = rewrite_prompt(section, current_text, tone, brief)
    raw = await call_ai(
        api_key,
        base_url or "https://api.openai.com/v1",
        resolved_model,
        prompt,
        timeout=90.0,
        max_tokens=2500,
    )
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = re.sub(r"```$", "", text).strip()

    # Some models ignore "plain text only" and wrap the rewrite in JSON.
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            for val in parsed.values():
                if isinstance(val, str) and val.strip():
                    return val.strip()[:900]
        elif isinstance(parsed, str) and parsed.strip():
            return parsed.strip()[:900]
    except Exception:
        pass
    match = re.search(r'"\s*:\s*"([^"]{3,})"', text)
    if match and text.startswith("{"):
        return match.group(1).strip()[:900]

    return text.strip().strip('"').strip()[:900]


# ================= AI THEME DESIGNER (category → layout + colours + copy) =================

THEME_SYSTEM_PROMPT = (
    "You are a senior product designer and brand strategist for Indian and US businesses: schools, "
    "coaching institutes, universities, marketing agencies, real-estate brands, pharmacies, "
    "diagnostic labs, tax & accounting firms, gyms and hospitals/clinics. You design complete website themes: section layout, colour tokens, "
    "typography pairing and publish-ready copy. Colours must be accessible (WCAG AA contrast on "
    "white). Reply with valid JSON only."
)

# Colour direction per industry — keeps generated palettes credible and premium.
CATEGORY_PALETTE_HINT: Dict[str, str] = {
    "school": "deep heritage green/navy with warm gold accents; avoid neon and pure black",
    "coaching": "high-contrast crimson or royal blue with amber/orange accents for CTAs",
    "university": "oxford navy, deep maroon or forest green with restrained gold accents",
    "digital_marketing": "bold violet, electric blue or charcoal with a bright neon accent",
    "real_estate": "charcoal, deep forest or navy with champagne/sandstone gold accents",
    "pharmacy": "clinical teal or medical blue with fresh green accents; clean and hygienic",
    "pathology": "lab blue or deep teal with a warm orange accent for urgent CTAs",
    "tax": "deep navy or charcoal with a restrained gold accent; add a green or amber CTA for refund/deadline urgency",
    "gym": "near-black charcoal or deep forest with a high-energy amber/lime accent; bold and high contrast",
    "hospital": "clinical blue or healing teal with a warm orange/amber accent for emergency and appointment CTAs; clean, calm, high-trust",
}

CATEGORY_PRESETS: Dict[str, Dict[str, str]] = {
    "school": {
        "label": "K-12 School",
        "audience": "parents of nursery to class XII students",
        "sections": "hero, trust-stats, about, programmes, admissions, gallery, testimonials, faq, contact",
        "tone": "warm, trustworthy, achievement-led",
        "sample_brand": "Your School Name",
    },
    "coaching": {
        "label": "Coaching / Test Prep",
        "audience": "students and parents preparing for JEE, NEET, CUET, board exams",
        "sections": "hero, result-stats, toppers, courses, faculty, demo-class, testimonials, faq, contact",
        "tone": "high-energy, result-focused, aspirational",
        "sample_brand": "Your Coaching Institute",
    },
    "university": {
        "label": "University / College",
        "audience": "class XII students, graduates and working professionals choosing a degree",
        "sections": "hero, trust-stats, about, programmes, gallery, testimonials, faq, contact",
        "tone": "authoritative, research-led, career-focused",
        "sample_brand": "Your University",
    },
    "digital_marketing": {
        "label": "Digital Marketing Agency",
        "audience": "founders and marketing heads buying performance, SEO and creative",
        "sections": "hero, trust-stats, programmes, gallery, testimonials, faq, contact",
        "tone": "confident, data-driven, modern",
        "sample_brand": "Your Agency",
    },
    "real_estate": {
        "label": "Real Estate",
        "audience": "home buyers and investors comparing projects and localities",
        "sections": "hero, trust-stats, programmes, gallery, about, faq, contact",
        "tone": "premium, reassuring, evidence-led",
        "sample_brand": "Your Property Brand",
    },
    "pharmacy": {
        "label": "Pharmacy",
        "audience": "families ordering medicines, wellness products and refills",
        "sections": "hero, trust-stats, programmes, about, faq, contact",
        "tone": "caring, clinical, trustworthy",
        "sample_brand": "Your Pharmacy",
    },
    "pathology": {
        "label": "Pathology / Diagnostics",
        "audience": "patients and doctors booking tests and home sample collection",
        "sections": "hero, trust-stats, programmes, about, faq, contact",
        "tone": "precise, clinical, reassuring",
        "sample_brand": "Your Diagnostics Lab",
    },
    "tax": {
        "label": "Tax & Accounting",
        "audience": "individuals, freelancers and small-business owners filing US returns or Indian ITR",
        "sections": "hero, trust-stats, programmes, about, testimonials, faq, contact",
        "tone": "credible, precise, deadline-reassuring",
        "sample_brand": "Your Tax & Accounting Firm",
    },
    "gym": {
        "label": "Gym / Fitness Studio",
        "audience": "beginners, lifters and busy professionals choosing a gym or personal trainer",
        "sections": "hero, trust-stats, programmes, gallery, testimonials, faq, contact",
        "tone": "high-energy, motivating, coaching-led",
        "sample_brand": "Your Gym or Fitness Studio",
    },
    "hospital": {
        "label": "Hospital / Clinic",
        "audience": "patients and families choosing a hospital, specialist or clinic nearby",
        "sections": "hero, trust-stats, programmes, about, faq, contact",
        "tone": "calm, clinical, reassuring, accreditation-led",
        "sample_brand": "Your Hospital or Clinic",
    },
}

THEME_SCHEMA_HINT = """{
  "label": "<Theme N · a fresh, category-appropriate design name you invent>",
  "tag": "<Theme N · short category tag>",
  "category": "<one of: school, coaching, university, digital_marketing, real_estate, pharmacy, pathology, tax, gym, hospital>",
  "design": {
    "layout": "<one of: emerald, crimson, royal, indigo>",
    "hero_style": "<one of: split, full-image, gradient, minimal>",
    "nav_style": "<one of: topbar, pill, centered>",
    "card_style": "<one of: soft, sharp, glass>",
    "density": "<one of: airy, balanced, compact>",
    "font_pair": "<one of: modern, classic, editorial, geometric>",
    "radius": "<integer 6-28>",
    "sections": ["<ordered section ids, allowed: hero, trust-stats, about, programmes, gallery, testimonials, faq, contact, admissions, results>"]
  },
  "colors": {"primary": "<#hex you design>", "accent": "<#hex you design>", "surface": "<#hex>", "ink": "<#hex>"},
  "content": {
    "brand_name": "<brand name — use the one provided, else a plausible placeholder>",
    "tagline": "<max 12 words, unique to this brand>",
    "hero_title": "<max 14 words, unique>",
    "hero_subtitle": "<2 sentences>",
    "primary_cta": "<category-appropriate CTA>",
    "secondary_cta": "<category-appropriate CTA>",
    "nav": ["<5-6 nav labels matching the sections>"],
    "about_title": "<heading>",
    "about": "<2-3 sentences>",
    "section_titles": {"programmes": "<heading>", "gallery": "<heading>", "faq": "<heading>"},
    "stats": [{"value": "<e.g. 98%>", "label": "<metric name>"}],
    "programmes": [{"title": "<offering>", "description": "<1 sentence>", "meta": "<eligibility / duration / batch>"}],
    "highlights": ["<4-6 short trust points, max 8 words each>"],
    "faqs": [{"question": "<real buyer question>", "answer": "<1-2 sentences>"}],
    "contact": {"phone": "+91 90000 00000", "email": "info@example.in", "address": "<city, state>"},
    "footer_note": "<1 short line>"
  }
}"""


def theme_prompt(
    category: str,
    brand_name: str = "",
    notes: str = "",
    language: str = "English",
    base_layout: str = "",
) -> str:
    preset = CATEGORY_PRESETS.get((category or "").strip().lower(), CATEGORY_PRESETS["school"])
    palette = CATEGORY_PALETTE_HINT.get((category or "").strip().lower(), "")
    existing = ", ".join(v["name"] for v in site_categories.VARIANTS.get((category or "").strip().lower(), []))
    layout_hint = (
        f"Use the '{base_layout}' base layout skeleton."
        if base_layout
        else "Choose the base layout that best fits this industry (emerald, crimson, royal or indigo)."
    )
    return (
        f"Design a complete premium website theme for a {preset['label']} in India.\n"
        f"Target audience: {preset['audience']}.\n"
        f"Recommended section set: {preset['sections']}.\n"
        f"Tone of voice: {preset['tone']}.\n"
        f"Colour direction: {palette or 'premium, industry-appropriate palette'}.\n"
        f"Starter designs already shipped (create a clearly different fifth direction): {existing or 'none'}.\n"
        f"Write all copy in {language}.\n"
        f"{layout_hint}\n"
        f"Brand / institute name: {brand_name or preset['sample_brand']}.\n"
        f"Extra brief: {notes or 'none'}.\n\n"
        "Design rules:\n"
        "- Colours must be industry-appropriate, premium and readable (primary dark enough for white text).\n"
        "- radius between 6 and 28.\n"
        "- sections: ordered array using these allowed ids only: hero, trust-stats, about, programmes, "
        "gallery, testimonials, faq, contact, admissions, results.\n"
        "- 3 to 4 programmes/courses, 3 to 4 stats, 4 to 6 highlights, 3 faqs.\n"
        "- Never invent real phone numbers of existing institutions; use placeholder demo values.\n\n"
        f"Return JSON exactly in this shape:\n{THEME_SCHEMA_HINT}"
    )


async def generate_theme_design(
    api_key: str,
    base_url: Optional[str],
    model: Optional[str],
    category: str,
    brand_name: str = "",
    notes: str = "",
    language: str = "English",
    base_layout: str = "",
) -> Dict[str, Any]:
    if not api_key:
        raise RuntimeError("AI API key is not configured.")
    resolved_model = (model or "").strip() or "gpt-4o-mini"
    raw = await call_ai(
        api_key,
        base_url or "https://api.openai.com/v1",
        resolved_model,
        theme_prompt(category, brand_name, notes, language, base_layout),
        timeout=150.0,
        max_tokens=4000,
    )
    data = _extract_json(raw)
    if not data:
        raise RuntimeError(
            f"AI theme design could not be parsed as JSON. Try another model. (chars={len(raw)})"
        )
    return data

