from __future__ import annotations

import asyncio
import hashlib
import json
import re
import time
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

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
    "You are an expert website copywriter for Indian and US businesses and institutions — "
    "schools, coaching institutes, universities, digital agencies, real-estate firms, "
    "pharmacies, pathology labs, tax & accounting firms, gyms, hospitals/clinics, MSME factories, "
    "salons and local services, solo trade practices, and other local businesses. "
    "Write warm, professional, factually plausible website content for the business category "
    "given in the brief. Never invent contact details that were not provided. "
    "Reply with valid JSON only."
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
  "leader_name": "principal / director full name",
  "leader_designation": "Principal / Director / Founder",
  "leader_experience": "e.g. 18 years in K-12 education",
  "leader_quote": "1 short inspirational line from the leader",
  "years_excellence": "e.g. 18+ Years of Academic Excellence",
  "transport_note": "1 line about school transport",
  "school_hours": "e.g. Mon – Sat · 8:00 AM – 2:30 PM",
  "footer_note": "1 short publish-ready line used in the website footer",
  "theme": "exactly one of the allowed theme keys listed below",
  "seo": {"title": "SEO page title (max 60 chars)", "description": "meta description (max 155 chars)"},
  "highlights": ["4 to 6 short trust highlights, max 8 words each"],
  "programs": [{"title": "Programme name", "description": "1 sentence"}],
  "gallery": [{"student_name": "First name only", "class_or_batch": "Class X · 2025", "achievement": "short achievement", "category": "Board Topper | Olympiad | Sports | Arts", "quote": "student quote"}],
  "faqs": [{"question": "parent question", "answer": "1-2 sentence answer"}]
}"""

# Non-education categories get their own field contract: asking a restaurant for
# "board" or a law firm for "principal" is what produced CBSE leakage before.
SCHEMA_HINT_BUSINESS = """{
  "tagline": "short business tagline (max 12 words)",
  "hero_title": "powerful hero heading (max 14 words)",
  "hero_subtitle": "2 sentence hero description",
  "board": "certification, accreditation or licence (or blank)",
  "admission_notice": "1 sentence booking / enquiry / season announcement",
  "classes_offered": "services or packages offered, comma separated",
  "admission_fee_note": "1 short line about pricing, booking or consultation",
  "about_title": "About <business name>",
  "about_description": "2-3 sentence business introduction",
  "principal_message": "2 sentence message from the owner / founder / director",
  "leader_name": "owner / founder / director full name",
  "leader_designation": "Owner / Founder / Director / Managing Partner",
  "leader_experience": "e.g. 12 years in this business",
  "leader_quote": "1 short quote from the owner",
  "years_excellence": "e.g. 12 Years Serving the Neighbourhood",
  "transport_note": "1 line about delivery, home visit, service area or visit note",
  "school_hours": "e.g. Mon – Sat · 9:00 AM – 8:00 PM",
  "footer_note": "1 short publish-ready line used in the website footer",
  "theme": "exactly one of the allowed theme keys listed below",
  "seo": {"title": "SEO page title (max 60 chars)", "description": "meta description (max 155 chars)"},
  "highlights": ["4 to 6 short trust highlights, max 8 words each"],
  "programs": [{"title": "Service or package name", "description": "1 sentence"}],
  "gallery": [{"student_name": "Customer first name", "class_or_batch": "Service · period", "achievement": "short result", "category": "Service | Result | Review", "quote": "customer quote"}],
  "faqs": [{"question": "customer question", "answer": "1-2 sentence answer"}]
}"""


def default_endpoint(provider: str) -> Tuple[str, str]:
    return PROVIDER_DEFAULTS.get((provider or "openai").strip().lower(), PROVIDER_DEFAULTS["custom"])


def _category_meta(brief: Dict[str, Any]) -> Tuple[str, str]:
    """(category key, human label) from the brief — defaults to school."""
    try:
        from app.core import category_detect

        key = str(brief.get("category") or "school").strip().lower() or "school"
        label = category_detect.label_for(key) or key.replace("_", " ").title()
        return key, label
    except Exception:
        return "school", "Schools"


def build_brief_text(brief: Dict[str, Any]) -> str:
    rows = []
    _key, cat_label = _category_meta(brief)
    labels = {
        "category": "Business category",
        "school_name": "Business / institution name",
        "board": "Board / accreditation (if any)",
        "city": "City",
        "address": "Address",
        "principal_name": "Owner / leader name",
        "phone": "Phone",
        "email": "Email",
        "classes": "Programmes / services",
        "subjects": "Specialities",
        "facilities": "Facilities",
        "tagline": "Existing tagline",
        "theme": "Preferred theme",
        "language": "Content language",
        "usp": "What makes this business the obvious choice (USP)",
        "extra_notes": "Additional notes",
    }
    for key, label in labels.items():
        val = str(brief.get(key) or "").strip()
        if key == "category":
            val = cat_label
        if val:
            rows.append(f"- {label}: {val}")
    return "\n".join(rows) or f"- Business category: {cat_label}\n- Name: Unnamed business"


def _category_vocabulary(key: str) -> str:
    """Reference vocabulary from the shipped category demo, used as a style seed."""
    row = site_categories.CATEGORY_COPY.get(key) or {}
    if not row:
        return ""
    programmes = [str(p.get("title") or "") for p in (row.get("programmes") or []) if isinstance(p, dict)]
    highlights = [str(h) for h in (row.get("highlights") or [])][:5]
    faqs = [str(f.get("question") or "") for f in (row.get("faqs") or []) if isinstance(f, dict)][:3]
    parts = []
    if programmes:
        parts.append(f"typical offerings: {', '.join(programmes[:4])}")
    if highlights:
        parts.append(f"typical trust points: {', '.join(highlights)}")
    if faqs:
        parts.append(f"typical buyer questions: {' | '.join(faqs)}")
    return "; ".join(parts)


def build_prompt(brief: Dict[str, Any]) -> str:
    key, cat_label = _category_meta(brief)
    tone = str(brief.get("tone") or "warm, professional").strip()
    language = str(brief.get("language") or "English").strip() or "English"
    vocab = _category_vocabulary(key)
    usp = re.sub(r"\s+", " ", str(brief.get("usp") or "")).strip()[:240]
    # The studio and the theme catalogue share one allowlist: a generated site
    # must be able to use any design the client's plan actually unlocks, not
    # just the four legacy keys.
    themes = [str(t).strip() for t in (brief.get("allowed_themes") or []) if str(t).strip()]
    theme_hint = (
        "one of " + " | ".join(themes)
        if themes
        else "one of royal | emerald | crimson | indigo"
    )
    if key == "school":
        rules = (
            "Create complete website content for this school using ONLY the details below.\n\n"
            "Rules:\n"
            "- Write content for every page: Home, About Us, Academics, Admissions, Gallery, Contact Us.\n"
            "- 4 to 6 programmes that map to the classes and subjects given.\n"
            "- 3 gallery achiever cards with realistic Indian student names.\n"
            "- 4 parent FAQs.\n"
            "- The header brand and footer note must use the exact school name given.\n"
        )
    else:
        rules = (
            f"Create complete website content for this {cat_label} business using ONLY the details below.\n\n"
            "Rules:\n"
            "- Write content for every page: Home, About, Services/Programmes, Gallery, Appointments/Enquiry, Contact.\n"
            "- Never use school-only words (classes, board results, admissions) unless the category is education.\n"
            "- 4 to 6 programmes/services that match this business category and the services given.\n"
            "- 3 gallery cards showcasing real work, team or facility.\n"
            "- 4 customer FAQs for this category.\n"
            "- Field names stay the same, but their meaning follows the category: "
            "`classes_offered` = programmes/services, `school_hours` = opening/OPD hours, "
            "`transport_note` = delivery / home-visit / visit note, `board` = certification or blank.\n"
            "- The header brand and footer note must use the exact business name given.\n"
        )
    quality = (
        f"- Tone: {tone}. Language: {language}.\n"
        + (f"- Use this industry vocabulary for inspiration, never copy it verbatim: {vocab}.\n" if vocab else "")
        + (
            f"- The client's differentiator (the reason people choose them): {usp}. Build the hero "
            "headline, about and at least two highlights around this promise.\n"
            if usp
            else ""
        )
        + "- Every headline must be specific to this business; no generic filler like 'Welcome to our website'.\n"
        "- Mention the city naturally in at least one section when it is known.\n"
        "- Never invent a phone number, email or address that is not in the brief; leave them blank instead.\n"
        "- No emojis. No markdown. Plain publish-ready text only.\n"
        "- Completeness: tagline, hero_title, hero_subtitle, about_title, about_description, "
        "principal_message, admission_notice, footer_note, seo, highlights, programs, gallery, faqs "
        "must ALL be present and non-empty.\n"
    )
    schema = SCHEMA_HINT if key == "school" else SCHEMA_HINT_BUSINESS
    return (
        f"{rules}{quality}\n{build_brief_text(brief)}\n\n"
        "- Keep every text field concise and ready to publish.\n"
        "- If no 'Preferred theme' is given, pick the single best theme for this positioning "
        f"and return it in `theme`.\n"
        "- Allowed theme keys (return exactly one of these): " + theme_hint + "\n"
        f"- Return JSON exactly in this shape:\n{schema}"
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
    system: Optional[str] = None,
    json_mode: bool = True,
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
        "messages": [
            {"role": "system", "content": system or SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    if json_mode:
        payload["response_format"] = {"type": "json_object"}
    # Industry-grade resilience: retry transient provider failures with backoff.
    last_error = "AI provider error"
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(3):
            try:
                resp = await client.post(url, headers=headers, json=payload)
            except httpx.HTTPError as exc:
                last_error = f"AI provider unreachable: {exc}"
                await asyncio.sleep(0.8 * (2**attempt))
                continue
            if resp.status_code >= 400:
                # Retry once without response_format for providers that reject it
                if "response_format" in payload:
                    payload.pop("response_format", None)
                    try:
                        resp = await client.post(url, headers=headers, json=payload)
                    except httpx.HTTPError as exc:
                        last_error = f"AI provider unreachable: {exc}"
                        await asyncio.sleep(0.8 * (2**attempt))
                        continue
                if resp.status_code in (408, 409, 425, 429, 500, 502, 503, 504):
                    last_error = f"AI provider error ({resp.status_code}): {resp.text[:300]}"
                    await asyncio.sleep(0.9 * (2**attempt))
                    continue
                raise RuntimeError(f"AI provider error ({resp.status_code}): {resp.text[:300]}")
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                last_error = "AI provider returned an empty response."
                await asyncio.sleep(0.6)
                continue
            message = choices[0].get("message") or {}
            content = message.get("content")
            if isinstance(content, list):
                content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
            if not str(content or "").strip():
                # Reasoning models may return the answer in a side channel.
                alt = message.get("reasoning_content") or message.get("reasoning")
                if isinstance(alt, str) and alt.strip():
                    content = alt
            if str(content or "").strip():
                return str(content)
            last_error = "AI provider returned an empty response."
    raise RuntimeError(last_error)



async def generate_site_content(
    api_key: str,
    base_url: Optional[str],
    model: Optional[str],
    brief: Dict[str, Any],
) -> Dict[str, Any]:
    if not api_key:
        raise RuntimeError("AI API key is not configured.")
    resolved_model = (model or "").strip() or "gpt-4o-mini"
    prompt = build_prompt(brief)
    cached = _cache_get(prompt)
    if cached is not None:
        return json.loads(json.dumps(cached))
    raw = await call_ai(
        api_key,
        base_url or "https://api.openai.com/v1",
        resolved_model,
        prompt,
        timeout=150.0,
        max_tokens=8000,
    )
    data = _extract_json(raw)
    if not data:
        raise RuntimeError(
            f"AI response could not be parsed as JSON. Try another model. (chars={len(raw)})"
        )
    data = normalize_site_content(
        data,
        brief,
        [str(t) for t in (brief.get("allowed_themes") or []) if str(t).strip()] or None,
    )
    _cache_put(prompt, data)
    return json.loads(json.dumps(data))


# ================= SCALE & STABILITY LAYER =================
# Identical briefs inside a short window reuse the same generation, which keeps
# repeat builds instant and protects the provider from burst traffic.
_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_CACHE_TTL = 900.0
_CACHE_MAX = 200


def _cache_key(prompt: str) -> str:
    return hashlib.sha1(prompt.encode("utf-8", "ignore")).hexdigest()


def _cache_get(prompt: str) -> Optional[Dict[str, Any]]:
    key = _cache_key(prompt)
    hit = _CACHE.get(key)
    if not hit:
        return None
    stamp, payload = hit
    if time.time() - stamp > _CACHE_TTL:
        _CACHE.pop(key, None)
        return None
    return payload


def _cache_put(prompt: str, payload: Dict[str, Any]) -> None:
    if len(_CACHE) >= _CACHE_MAX:
        for k in sorted(_CACHE, key=lambda k: _CACHE[k][0])[: _CACHE_MAX // 4]:
            _CACHE.pop(k, None)
    _CACHE[_cache_key(prompt)] = (time.time(), payload)


def _s(value: Any, limit: int = 400) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:limit]


def _clean_rows(items: Any, keys: List[str], limit: int) -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict):
            continue
        row = {k: _s(item.get(k), 220) for k in keys}
        if any(row.values()):
            rows.append(row)
        if len(rows) >= limit:
            break
    return rows


def normalize_site_content(
    data: Dict[str, Any],
    brief: Dict[str, Any],
    theme_keys: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Make any provider's output publish-safe: fixed shape, sane lengths, no ghosts."""
    out: Dict[str, Any] = dict(data or {})
    brand = _s(brief.get("school_name") or brief.get("brand_name"), 120)

    for key, limit in (
        ("tagline", 120),
        ("hero_title", 160),
        ("hero_subtitle", 400),
        ("board", 60),
        ("admission_notice", 300),
        ("classes_offered", 200),
        ("admission_fee_note", 240),
        ("about_title", 140),
        ("about_description", 900),
        ("principal_message", 700),
        ("leader_name", 90),
        ("leader_designation", 90),
        ("leader_experience", 120),
        ("leader_quote", 200),
        ("years_excellence", 90),
        ("transport_note", 200),
        ("school_hours", 120),
        ("footer_note", 200),
    ):
        out[key] = _s(out.get(key), limit)

    if brand:
        out.setdefault("about_title", f"About {brand}")
        out["about_title"] = out["about_title"] or f"About {brand}"
    # Never let the model invent contact details that were not supplied.
    contact = out.get("contact") if isinstance(out.get("contact"), dict) else {}
    for key in ("phone", "email", "address", "city"):
        given = _s(brief.get(key), 200)
        contact[key] = given or (_s(contact.get(key), 200) if given else "")
    out["contact"] = contact

    seo = out.get("seo") if isinstance(out.get("seo"), dict) else {}
    out["seo"] = {
        "title": _s(seo.get("title") or (f"{brand} — {out.get('tagline')}" if brand else out.get("tagline")), 60),
        "description": _s(seo.get("description") or out.get("hero_subtitle"), 155),
    }

    highlights = out.get("highlights")
    out["highlights"] = [_s(h, 80) for h in (highlights if isinstance(highlights, list) else []) if _s(h)][:6]
    out["programs"] = _clean_rows(out.get("programs"), ["title", "description", "category", "meta"], 12)
    if not out["programs"]:
        out["programs"] = _clean_rows(out.get("programmes"), ["title", "description", "meta"], 8)
    out.pop("programmes", None)
    out["gallery"] = _clean_rows(
        out.get("gallery"),
        ["student_name", "class_or_batch", "achievement", "category", "quote"],
        6,
    )
    out["faqs"] = _clean_rows(out.get("faqs"), ["question", "answer"], 8)

    theme = _s(out.get("theme"), 40).lower()
    allowed = [str(k).strip().lower() for k in (theme_keys or []) if str(k).strip()]
    if not allowed:
        allowed = ["royal", "emerald", "crimson", "indigo"]
    out["theme"] = theme if theme in allowed else ""
    return out


# ---- progressive generation (SSE) ----
_STAGE_LABELS = [
    ("brief", "Reading your brief and business profile"),
    ("theme", "Choosing the theme and photos"),
    ("copy", "Writing headlines, about and programmes"),
    ("pages", "Filling FAQs, gallery and contact"),
    ("polish", "Checking everything before review"),
]
# Labels stay in one place: the stream and the checklist must not drift apart.
_STAGE_TEXT = dict(_STAGE_LABELS)

_PARTIAL_KEYS = (
    "theme",
    "tagline",
    "hero_title",
    "hero_subtitle",
    "about_title",
    "about_description",
    "principal_message",
    "admission_notice",
    "classes_offered",
    "school_hours",
    "footer_note",
)


def _partial_fields(buffer: str) -> Dict[str, str]:
    """Pull finished string fields out of a half-written JSON object."""
    found: Dict[str, str] = {}
    for key in _PARTIAL_KEYS:
        match = re.search(rf'"{key}"\s*:\s*"((?:[^"\\]|\\.)*)"', buffer)
        if match:
            try:
                found[key] = json.loads(f'"{match.group(1)}"')[:400]
            except Exception:
                found[key] = match.group(1)[:400]
    return found


async def stream_site_content(
    api_key: str,
    base_url: Optional[str],
    model: Optional[str],
    brief: Dict[str, Any],
    timeout: float = 180.0,
) -> AsyncIterator[Dict[str, Any]]:
    """Yield staged progress + finished fields while the model is still writing.

    The caller persists the draft at the end (`done` event), so the browser shows
    real content appearing instead of a spinner.
    """
    if not api_key:
        raise RuntimeError("AI API key is not configured.")
    prompt = build_prompt(brief)
    cached = _cache_get(prompt)
    if cached is not None:
        yield {"event": "stage", "stage": "cache", "pct": 96}
        yield {"event": "done", "data": json.loads(json.dumps(cached)), "cached": True}
        return
    # One truthful starting point. The rest of the stages are emitted from inside
    # the token loop at the moment the corresponding content exists — never all at
    # once up front, which made an 8 % → 72 % jump look like a fake progress bar.
    yield {"event": "stage", "stage": "brief", "label": _STAGE_TEXT["brief"], "pct": 8}

    url = base_url.rstrip("/") + "/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://eduvault.in",
        "X-Title": "EduVault AI Website Builder",
    }
    payload = {
        "model": (model or "").strip() or "gpt-4o-mini",
        "temperature": 0.7,
        "max_tokens": 8000,
        "stream": True,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    buffer: List[str] = []
    seen: Dict[str, str] = {}
    streamed_any = False
    chars = 0
    last_pct = 8
    theme_done = False
    copy_done = False
    pages_done = False
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code >= 400:
                    await resp.aread()
                    raise RuntimeError(f"AI provider error ({resp.status_code}): {resp.text[:300]}")
                async for line in resp.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    chunk = line[5:].strip()
                    if not chunk or chunk == "[DONE]":
                        continue
                    try:
                        frame = json.loads(chunk)
                    except Exception:
                        continue
                    choices = frame.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    piece = delta.get("content")
                    if isinstance(piece, list):
                        piece = "".join(p.get("text", "") for p in piece if isinstance(p, dict))
                    if not piece:
                        continue
                    streamed_any = True
                    buffer.append(str(piece))
                    chars += len(str(piece))
                    joined = "".join(buffer)
                    found = _partial_fields(joined)
                    # Milestones follow real content: the design is settled as soon
                    # as the model commits to a theme, copy starts on that same
                    # first delta, and the remaining sections appear later.
                    if not theme_done and found.get("theme"):
                        theme_done = True
                        yield {
                            "event": "stage",
                            "stage": "theme",
                            "label": _STAGE_TEXT["theme"],
                            "pct": 18,
                        }
                        last_pct = 18
                    if not copy_done:
                        copy_done = True
                        yield {
                            "event": "stage",
                            "stage": "copy",
                            "label": _STAGE_TEXT["copy"],
                            "pct": 24,
                        }
                        last_pct = 24
                    if not pages_done and ('"faqs"' in joined or '"programmes"' in joined):
                        pages_done = True
                        yield {
                            "event": "stage",
                            "stage": "pages",
                            "label": _STAGE_TEXT["pages"],
                            "pct": max(last_pct, 74),
                        }
                        last_pct = max(last_pct, 74)
                    # Progress is a function of bytes actually received (a full
                    # build is 4–8k chars), throttled to ~3 % so it never floods
                    # the stream with frames the browser cannot show.
                    pct = 24 + int(64 * min(1.0, chars / 6000.0))
                    if pct >= last_pct + 3:
                        last_pct = pct
                        yield {
                            "event": "stage",
                            "stage": "pages" if pages_done else "copy",
                            "label": (
                                "Filling FAQs, gallery and contact"
                                if pages_done
                                else "Writing headlines, about and programmes"
                            ),
                            "pct": pct,
                        }
                    for key, value in found.items():
                        # A half-parsed design key would swap the canvas to a
                        # theme the client cannot publish; only forward a plausible
                        # key and let `normalize_site_content` be the real gate.
                        if key == "theme" and not re.fullmatch(r"[a-z0-9_-]{3,40}", value.strip().lower()):
                            continue
                        if seen.get(key) != value and value.strip():
                            seen[key] = value
                            yield {"event": "field", "key": key, "value": value}
    except httpx.HTTPError as exc:
        raise RuntimeError(f"AI provider unreachable: {exc}") from exc

    # Reached only after the provider finishes sending, so this is not a timer.
    yield {"event": "stage", "stage": "polish", "label": _STAGE_TEXT["polish"], "pct": 90}
    raw = "".join(buffer)
    data = _extract_json(raw) if raw else {}
    if not data:
        if not streamed_any:
            data = await generate_site_content(api_key, base_url, model, brief)
        else:
            raise RuntimeError("AI stream finished but the content was not valid JSON. Please retry.")
    data = normalize_site_content(
        data,
        brief,
        [str(t) for t in (brief.get("allowed_themes") or []) if str(t).strip()] or None,
    )
    _cache_put(prompt, data)
    yield {"event": "done", "data": json.loads(json.dumps(data))}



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


def _clean_rewrite(raw: str) -> str:
    """Turn a model reply into the one line of copy the section needs.

    Reasoning-tuned models occasionally answer with their thinking instead of the
    rewrite ("The user wants a rewrite of a hero_title text..."). Publishing that
    into a hero would be worse than not rewriting at all, so meta lines are
    dropped and only the actual copy survives.
    """
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = re.sub(r"```$", "", text).strip()

    # Some models wrap the rewrite in JSON.
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            for val in parsed.values():
                if isinstance(val, str) and val.strip():
                    text = val.strip()
                    break
        elif isinstance(parsed, str) and parsed.strip():
            text = parsed.strip()
    except Exception:
        pass

    META = re.compile(
        r"^(the user|user wants|we need|we should|i need|i will|i'll|let me|sure[!,]|okay[!,]|"
        r"certainly[!,]|here(?:'s| is)|note:|output:|rewritten(?: text)?:|current text:|"
        r"keep the same|return only|tone:|section:|hmm|wait[,.!]|actually[,.!]|thinking|"
        r"this is|we are asked|task:)",
        re.I,
    )
    lines = [ln.strip() for ln in text.splitlines()]
    keep = [ln for ln in lines if ln and not META.match(ln) and "current text" not in ln.lower()]
    cleaned = " ".join(keep).strip().strip('"').strip()
    if not cleaned:
        cleaned = " ".join(ln for ln in lines if ln).strip().strip('"')
    # A model that echoed the prompt ends with the actual rewrite in the last
    # paragraph; take that instead of fusing the old copy with the new one.
    if any(re.match(r"^current text:?$", ln.strip(), re.I) for ln in lines):
        paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
        if len(paras) > 1:
            cleaned = paras[-1].strip().strip('"')
    # "Bold, punchy: \"Shaping…" — drop a short label the model prepended and the
    # dangling quote it opened.
    label = re.match(r"^([A-Za-z][A-Za-z ,'+-]{1,28}):\s*(.+)$", cleaned, re.S)
    if label and len(label.group(1).split()) <= 3:
        cleaned = label.group(2).strip()
    cleaned = cleaned.strip().strip('"').strip()
    if cleaned.count('"') % 2:
        cleaned = cleaned.replace('"', "").strip()
    # Still talking about the task instead of writing the copy: refuse it. The
    # caller turns an empty rewrite into a retryable error, which is far better
    # than publishing the model's thinking into a hero heading.
    if re.search(
        r"\b(system prompt|the user wants|as an ai|instruction|we need to|rewrite this|"
        r"current text|i cannot|i can't)\b",
        cleaned,
        re.I,
    ):
        return ""
    return re.sub(r"\s{2,}", " ", cleaned)[:900]


# Sections that must land as one short line, so reasoning leakage is obvious.
SHORT_SECTIONS = {"tagline", "hero_title", "hero_subtitle", "about_title"}
SHORT_WORDS = 18


def _valid_rewrite(text: str, section: str) -> bool:
    if not text:
        return False
    # Reasoning/instruction echoes ("Write warm friendly version, keep facts: …").
    if re.search(
        r"->|=>|\bmaybe\b|sure thing|i think|\bwe need\b|^write\b|^rewrite\b|keep (the )?(same )?facts|"
        r"keep (the )?meaning|current text|the user|as an ai|instruction",
        text,
        re.I,
    ):
        return False
    if section in SHORT_SECTIONS:
        return len(text.split()) <= SHORT_WORDS and len(text) <= 160
    return len(text) <= 900


REWRITE_SYSTEM = (
    "You are a senior copy editor for a company website. "
    "You rewrite exactly the one line you are given and reply with the finished copy only: "
    "no options, no quotes, no labels, no notes, no explanation, never JSON."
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
    strict = (
        "Rewrite this {section} text for {school} in a {tone} tone.\n"
        "Answer with the finished copy only — no quotes, no options, no explanation, "
        "no reasoning, at most {limit} words.\n\n"
        "Current text:\n{text}"
    )
    base_prompt = rewrite_prompt(section, current_text, tone, brief)
    strict_prompt = strict.format(
        section=section,
        school=str(brief.get("school_name") or "the school").strip(),
        tone=(tone or "warm, professional").strip(),
        limit=14 if section in SHORT_SECTIONS else 70,
        text=current_text.strip()[:1200],
    )
    # A reasoning model sometimes answers with its thinking; one stricter retry
    # is cheaper than publishing gibberish, and an honest error beats both.
    for attempt, prompt in enumerate((base_prompt, strict_prompt), start=1):
        raw = await call_ai(
            api_key,
            base_url or "https://api.openai.com/v1",
            resolved_model,
            prompt,
            timeout=90.0,
            max_tokens=2500 if attempt == 1 else 400,
            system=REWRITE_SYSTEM,
            json_mode=False,
        )
        cleaned = _clean_rewrite(raw)
        if _valid_rewrite(cleaned, section):
            return cleaned
    raise RuntimeError("The AI did not return usable copy for this section. Please try again.")


# ================= AI FIELD COPY (Write with AI / Fill with AI inside the visual editor) =================

FIELD_SYSTEM_PROMPT = (
    "You are a senior conversion copywriter and brand strategist for Indian and US businesses: "
    "schools, coaching institutes, universities, digital marketing agencies, real-estate brands, "
    "pharmacies, pathology labs, tax & accounting firms, gyms, hospitals/clinics, MSME factories, "
    "salons and local services, solo trade practices, and other local businesses. "
    "You write publish-ready website copy for ONE field at a time, tuned to the business category, "
    "the page section and the exact purpose of that field. "
    "Never invent phone numbers, emails, prices, addresses, staff names or awards. "
    "Reply with valid JSON only."
)

# What each field is for — keeps the model on-purpose instead of generic filler.
FIELD_PURPOSE: Dict[str, str] = {
    "hero_kicker": "small eyebrow label above the main headline (2-5 words)",
    "hero_title": "main hero headline: benefit-led, specific, max 12 words",
    "hero_subtitle": "hero supporting sentence, 1-2 sentences, 15-30 words",
    "hero_cta_primary": "primary call-to-action button label, 2-4 words",
    "hero_cta_secondary": "secondary call-to-action label, 2-4 words",
    "trusted_title": "trust banner heading, 2-5 words, all caps energy",
    "trusted_body": "why families/clients trust this brand: 1-2 sentences, 20-40 words",
    "intro_title": "introduction section heading, max 14 words",
    "about_title": "about section heading, 2-6 words",
    "about_description": "about paragraph: 2-3 sentences, 35-70 words, concrete and human",
    "about_heading": "about section heading, 2-6 words",
    "about_cta": "button label, 2-4 words",
    "labs_title": "programmes / facilities section heading, max 12 words",
    "labs_sub": "one supporting sentence under that heading, 15-30 words",
    "campus_explore_title": "campus or location card heading, max 10 words",
    "campus_branch_badge": "short badge text, e.g. curriculum or city, 1-4 words",
    "faq_title": "FAQ section heading, 2-5 words",
    "reviews_title": "reviews section heading, 3-8 words",
    "reviews_sub": "one supporting line under the reviews heading, 10-20 words",
    "reviews_empty": "polite empty-state line shown before any review exists, max 8 words",
    "footer_note": "one short publish-ready footer line, max 16 words",
    "footer_col1_title": "footer column heading, 1-3 words",
    "footer_col2_title": "footer column heading, 1-3 words",
    "footer_rights": "legal rights line, e.g. All rights reserved.",
    "btn_admission": "admissions button label, 1-3 words",
    "btn_apply_now": "apply button label, 1-3 words",
    "btn_enquire": "enquiry button label, 1-3 words",
    "btn_chat_us": "chat button label, 1-3 words",
    "btn_need_help": "sticky side-tab label, max 3 words",
    "btn_submit_inquiry": "form submit button label, 2-4 words",
    "form_name": "form label for the visitor's name",
    "form_phone": "form label for the phone number",
    "form_inquiry": "form label for the enquiry textarea",
    "form_inquiry_placeholder": "placeholder hint inside the enquiry textarea, max 18 words",
    "contact_title": "contact page heading, 2-5 words",
    "contact_subtitle": "one supporting line under the contact heading, 10-25 words",
    "board_label": "field label for the board / accreditation",
    "affiliation_label": "field label for the affiliation number",
    "school_code_label": "field label for the institution code",
    "grades_label": "field label for the classes / grades offered",
    "timings_label": "field label for the working hours",
    "principal_message_title": "heading above the leader's message",
    "principal_label": "role label of the leader, e.g. Principal",
    "vision_title": "vision section heading",
    "mission_title": "mission section heading",
    "classes_offered": "classes / programmes range, e.g. Nursery to Class XII",
    "admission_session": "academic session year range, e.g. 2026-27",
    "session_label": "short label above the session year",
    "timings_value": "working hours value, e.g. 08:00 AM - 02:30 PM",
    "grades_value": "grades value, e.g. Pre-Nursery - Grade XII",
    "board_value": "board or accreditation value",
}

FIELD_KIND_RULES: Dict[str, str] = {
    "longtext": "Write 2-4 sentences (35-80 words). No bullet points, no markdown.",
    "text": "Write in 1 line only. Short and punchy: max 10 words unless the purpose says otherwise.",
    "list": (
        "Write 4-6 separate short lines, one point per line. "
        "No numbering, no bullet characters, no markdown — plain text lines only."
    ),
    "icon": "Not applicable.",
}

AI_MODE_RULES: Dict[str, str] = {
    "rewrite": (
        "IMPROVE the existing text. Keep every real fact, name and number that appears in it. "
        "Make it sharper, more specific and more persuasive. Never add invented facts."
    ),
    "generate": (
        "Write the field from scratch. Use only the supplied business facts and the category "
        "vocabulary. Keep it publish-ready for the current year."
    ),
    "fill": (
        "Write fresh copy for each requested field. Keep every field consistent with the others "
        "in the same section: same voice, same promise, no repeated wording."
    ),
}


def _field_purpose(key: str, label: str = "") -> str:
    base = str(key or "").split(".")[-1]
    if base in ("items", "highlights", "points"):
        return "one short highlight / bullet point, 6-14 words"
    if base in ("cta_title", "cta_label"):
        return "a short call-to-action button or heading, max 6 words"
    if base == "cta_body":
        return "one warm closing line inviting the visitor to get in touch, 12-25 words"
    if base in FIELD_PURPOSE:
        return FIELD_PURPOSE[base]
    if base.startswith("faq_q_"):
        return "a single realistic question a prospective customer/parent would ask"
    if base.startswith("faq_a_"):
        return "a direct answer to that question, 1-2 sentences, 15-40 words"
    if base.startswith("faq_"):
        return "a realistic FAQ question or its short answer"
    if base.startswith("program") or base.startswith("programme"):
        return "a programme / service name or its one-line description"
    if base.startswith("review"):
        return "a genuine-sounding review line, 12-30 words, no superlative stuffing"
    if base.startswith("achiever"):
        return "an achiever card label, name, achievement or batch, max 8 words"
    if base.startswith("footer_"):
        return "a short footer line, max 10 words"
    if base.startswith("nav_"):
        return "a menu label, 1-2 words"
    if base.startswith("mission"):
        return "mission copy, 1-2 sentences, 20-40 words"
    if base.startswith("vision"):
        return "vision copy, 1-2 sentences, 20-40 words"
    if base.startswith("why_"):
        return "a reason-to-choose point, 8-20 words"
    return f'a website {label or "text"} for this section, short and publish-ready'


def field_copy_prompt(payload: Dict[str, Any]) -> str:
    """Build ONE prompt that returns JSON {key: copy} for every requested field."""
    brief = dict(payload or {})
    category = str(brief.get("category") or "school").strip().lower()
    preset = CATEGORY_PRESETS.get(category) or CATEGORY_PRESETS["school"]
    vocab = _category_vocabulary(category)
    brand = str(brief.get("brand") or preset.get("sample_brand") or "the business").strip()
    section = str(brief.get("section") or "General").strip()
    tone = str(brief.get("tone") or preset.get("tone") or "warm, professional").strip()
    mode = str(brief.get("mode") or "rewrite").strip().lower()
    if mode not in AI_MODE_RULES:
        mode = "rewrite"
    instruction = str(brief.get("instruction") or "").strip()[:400]
    language = str(brief.get("language") or "English").strip() or "English"
    context = str(brief.get("context") or "").strip()[:700]
    fields = [f for f in (brief.get("fields") or []) if isinstance(f, dict)][:12]
    if not fields:
        fields = [{"key": "value", "label": "Website text", "kind": "text", "current": ""}]

    lines: List[str] = []
    lines.append(f"Business: {brand}")
    lines.append(f"Business category: {preset.get('label')} ({category})")
    lines.append(f"Primary audience: {preset.get('audience')}")
    if vocab:
        lines.append(f"Category reference vocabulary: {vocab}")
    lines.append(f"Website section: {section}")
    lines.append(f"Brand tone: {tone}")
    lines.append(f"Language: {language}")
    lines.append(f"Task: {AI_MODE_RULES[mode]}")
    if context:
        lines.append(f"Known facts (use only these, do not contradict or extend): {context}")
    if instruction:
        lines.append(f"Extra instruction from the editor: {instruction}")

    lines.append("")
    lines.append("Fields to write:")
    for idx, f in enumerate(fields, start=1):
        key = str(f.get("key") or f"field_{idx}")
        kind = str(f.get("kind") or "text").lower()
        current = str(f.get("current") or "").strip()[:600]
        lines.append(
            f'{idx}. key="{key}" | field: {f.get("label") or key} | purpose: {_field_purpose(key, str(f.get("label") or ""))}'
        )
        lines.append(f"   length/style: {FIELD_KIND_RULES.get(kind, FIELD_KIND_RULES['text'])}")
        if current:
            lines.append(f"   current text: {current}")

    lines.append("")
    lines.append(
        "Return ONLY a JSON object where every key is exactly the field key above and every value is "
        'the finished copy. Example: {"hero_title": "...", "hero_subtitle": "..."}'
    )
    lines.append("No markdown, no commentary, no extra keys.")
    return "\n".join(lines)


def _coerce_text(value: Any) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, list):
        return "\n".join(_coerce_text(v) for v in value if _coerce_text(v))
    if isinstance(value, dict):
        for k in ("text", "value", "copy", "answer", "value_text"):
            if k in value:
                return _coerce_text(value[k])
    return ""


def normalize_field_values(raw: str, requested: List[str]) -> Dict[str, str]:
    """Map the model reply onto the requested keys, tolerant of near-miss keys."""
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = re.sub(r"```$", "", text).strip()
    data: Any = {}
    try:
        data = json.loads(text)
    except Exception:
        data = _extract_json(text) or {}
    # A single field + a plain-prose reply (model ignored the JSON rule) still works.
    if not isinstance(data, dict):
        plain = _coerce_text(data)
        if plain and len(requested) == 1:
            return {requested[0]: plain[:1500]}
        data = {}
    # Some models wrap the payload: {"fields": {...}} / {"result": {...}}
    for wrapper in ("fields", "result", "content", "data"):
        inner = data.get(wrapper)
        if isinstance(inner, dict) and inner:
            data = inner
            break

    out: Dict[str, str] = {}
    lower_map = {str(k).lower(): v for k, v in data.items()}
    for key in requested:
        val = data.get(key)
        if val is None:
            val = lower_map.get(str(key).lower())
        if val is None:
            # faq_q_1 ↔ faq_0_q_1 style near matches
            base = str(key).split(".")[-1]
            for k, v in data.items():
                if str(k).lower().endswith(base.lower()):
                    val = v
                    break
        value = _coerce_text(val)
        if value:
            out[key] = value[:1500]
    # Single field with a single stray string value: accept it.
    if not out and len(requested) == 1:
        for v in data.values():
            value = _coerce_text(v)
            if value:
                out[requested[0]] = value[:1500]
                break
    return out


async def compose_field_copy(
    api_key: str,
    base_url: Optional[str],
    model: Optional[str],
    payload: Dict[str, Any],
) -> Dict[str, str]:
    """Write / rewrite / fill website fields for one section, tuned to the category."""
    if not api_key:
        raise RuntimeError("AI API key is not configured.")
    resolved_model = (model or "").strip() or "gpt-4o-mini"
    prompt = field_copy_prompt(payload)
    fields = [str((f or {}).get("key")) for f in (payload.get("fields") or []) if isinstance(f, dict)]
    raw = await call_ai(
        api_key,
        base_url or "https://api.openai.com/v1",
        resolved_model,
        prompt,
        timeout=90.0,
        max_tokens=1800,
        system=FIELD_SYSTEM_PROMPT,
    )
    return normalize_field_values(raw, fields)


# ================= AI THEME DESIGNER (category → layout + colours + copy) =================


THEME_SYSTEM_PROMPT = (
    "You are a senior product designer and brand strategist for Indian and US businesses: schools, "
    "coaching institutes, universities, marketing agencies, real-estate brands, pharmacies, "
    "diagnostic labs, tax & accounting firms, gyms, hospitals/clinics, MSME factories, "
    "salons and local services, solo trade practices, and other local businesses. You design complete website themes: section layout, colour tokens, "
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
    "factory": "industrial charcoal or steel navy with an amber safety accent; precise and buyer-facing",
    "local_service": "deep plum or warm burgundy with a gold accent; polished and welcoming",
    "pg": "deep indigo or warm navy with a terracotta accent; calm, supervised and residential",
    "food": "leaf green with a saffron accent; fresh, home-cooked and vegetarian",
    "professional": "slate or deep navy with a clear sky accent; practical and trustworthy",
    "local": "warm charcoal or deep forest with an amber/brick accent; friendly and human, never corporate blue",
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
    "factory": {
        "label": "MSME Factory / Manufacturer",
        "audience": "OEM buyers and traders comparing catalogue, certifications and bulk quotes",
        "sections": "hero, trust-stats, about, programmes, gallery, testimonials, faq, contact",
        "tone": "precise, industrial, buyer-facing",
        "sample_brand": "Your Factory or Works",
    },
    "local_service": {
        "label": "Salon / Boutique / Local Service",
        "audience": "local clients comparing rates, galleries and booking slots",
        "sections": "hero, about, programmes, gallery, testimonials, faq, contact",
        "tone": "warm, polished, appointment-led",
        "sample_brand": "Your Salon or Studio",
    },
    "pg": {
        "label": "PG / Hostel",
        "audience": "students, working residents and parents comparing rooms, rent and house rules",
        "sections": "hero, trust-stats, programmes, about, gallery, testimonials, faq, contact",
        "tone": "calm, supervised, visit-led",
        "sample_brand": "Your PG or Hostel",
    },
    "food": {
        "label": "Food / Tiffin / Catering",
        "audience": "office workers and households comparing menus, meal plans and delivery areas",
        "sections": "hero, trust-stats, programmes, about, gallery, testimonials, faq, contact",
        "tone": "fresh, home-cooked, order-led",
        "sample_brand": "Your Tiffin Kitchen",
    },
    "professional": {
        "label": "Solo Professional / Trade Practice",
        "audience": "clients comparing packages, past projects and a consultation",
        "sections": "hero, trust-stats, about, programmes, gallery, testimonials, faq, contact",
        "tone": "practical, written-quote, portfolio-led",
        "sample_brand": "Your Practice or Works",
    },
    "local": {
        "label": "Local & Professional Business",
        "audience": "neighbourhood customers comparing local businesses, prices and reviews",
        "sections": "hero, trust-stats, programmes, gallery, about, testimonials, faq, contact",
        "tone": "friendly, plain-spoken, trustworthy",
        "sample_brand": "Your Local Business",
    },
}

THEME_SCHEMA_HINT = """{
  "label": "<Theme N · a fresh, category-appropriate design name you invent>",
  "tag": "<Theme N · short category tag>",
  "category": "<one of: school, coaching, university, digital_marketing, real_estate, pharmacy, pathology, tax, gym, hospital, factory, local_service, pg, food, professional, local>",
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
    "leader": {
      "name": "<leader / founder / principal / director name>",
      "designation": "<Principal / Director / Founder / Head Doctor / Head Coach / Managing Partner>",
      "experience": "<e.g. 18 years in education>",
      "message": "<2-3 sentence inspirational leadership message / speech>"
    },
    "review_label": "<who reviews this business — Parents / Students / Clients / Patients / Members / Home Buyers>",
    "reviews": [{"name": "<reviewer name>", "role": "<parent of class V / patient / client>", "rating": "<1-5>", "quote": "<1-2 sentence genuine review>"}],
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
        "- Always include 'about' (with a leader message) and 'testimonials' (customer reviews) in sections.\n"
        "- 3 to 4 programmes/courses, 3 to 4 stats, 4 to 6 highlights, 3 faqs, 3 reviews.\n"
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

