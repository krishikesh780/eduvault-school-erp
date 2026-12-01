from __future__ import annotations

import json
import re
from typing import Any, Dict, Optional, Tuple

import httpx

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
        "max_tokens": 2200,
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
    raw = await call_ai(api_key, base_url or "https://api.openai.com/v1", resolved_model, build_prompt(brief))
    data = _extract_json(raw)
    if not data:
        raise RuntimeError("AI response could not be parsed as JSON. Try another model.")
    return data
