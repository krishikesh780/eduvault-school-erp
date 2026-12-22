"""Plan entitlements — the pricing -> limits -> enforcement contract.

One catalogue (this module) is the single source of truth for what a plan
allows. Every UI (admin console, client theme picker, public pricing page) and
every backend guard reads the same shape, so a limit can never be "frontend
only" and a new limit needs no branching in components.

Limit shape stored in `billing_plans.limits_json` / `client_subscriptions.limits_json`:

  numeric (0 = unlimited):
    theme_edits_per_month   distinct website themes a tenant may edit per month
    themes_available        themes unlocked for the tenant (0 = all)
    ai_generations_per_month
    staff_seats
    custom_domains
  boolean feature flags:
    email_automation, appointment_booking, inquiry_dashboard, plugins,
    ai_studio, api_access, priority_support, white_label
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

UNLIMITED = 0
PERIOD_FMT = "%Y-%m"

# Plan seed lives in one JSON file so the code has no second catalogue. The
# table is authoritative once seeded; this file only fills an empty table.
SEED_PLANS_PATH = Path(__file__).resolve().parent.parent / "db" / "seed" / "plans.json"


def _load_seed_plans() -> list:
    try:
        data = json.loads(SEED_PLANS_PATH.read_text(encoding="utf-8"))
        return list(data.get("plans") or [])
    except Exception:  # pragma: no cover - never block boot on a bad seed file
        return []


DEFAULT_PLANS: list = _load_seed_plans()

# code -> limits, used only to backfill rows seeded before entitlements existed.
DEFAULT_PLAN_LIMITS: Dict[str, Dict[str, Any]] = {
    str(p.get("code")): dict(p.get("limits") or {}) for p in DEFAULT_PLANS
}

QUOTA_FIELDS: Dict[str, Dict[str, Any]] = {
    "theme_edits_per_month": {
        "label": "Theme edits / month",
        "hint": "How many different themes the client may edit each month.",
        "unit": "themes",
        "default": 5,
    },
    "themes_available": {
        "label": "Themes unlocked",
        "hint": "Themes the client can pick. 0 = the entire catalogue.",
        "unit": "themes",
        "default": 5,
    },
    "ai_generations_per_month": {
        "label": "AI writing quota / month (all pages)",
        "hint": "AI writes content on all pages. One write covers the whole website, not a single page. 0 = unlimited. Set in AI Studio.",
        "unit": "writes",
        "default": 3,
    },
    "staff_seats": {
        "label": "Team seats",
        "hint": "Staff logins under this tenant. 0 = unlimited.",
        "unit": "users",
        "default": 3,
    },
    "custom_domains": {
        "label": "Custom domains",
        "hint": "Own .com / .in domains connected to the website.",
        "unit": "domains",
        "default": 0,
    },
}

FEATURE_FIELDS: Dict[str, Dict[str, Any]] = {
    "email_automation": {
        "label": "Email marketing & automation",
        "hint": "Lead drips, reminders and multi-step follow-up sequences.",
        "modules": ["automation"],
    },
    "email_send": {
        "label": "Email notifications",
        "hint": "Send the enquiry acknowledgement / notification email.",
        "modules": [],
    },
    "appointment_booking": {
        "label": "Appointment booking",
        "hint": "Public booking calendar with confirmation email.",
        "modules": [],
    },
    "inquiry_dashboard": {
        "label": "Inquiry dashboard",
        "hint": "Enquiry inbox with 1-click conversion.",
        "modules": ["inquiries"],
    },
    "plugins": {
        "label": "Backend plugins",
        "hint": "Install backend plugins / add-on modules on request.",
        "modules": [],
    },
    "ai_studio": {
        "label": "AI studio",
        "hint": "AI copy, images and page rewrites from the dashboard.",
        "modules": [],
    },
    "api_access": {
        "label": "API access",
        "hint": "Issue tenant API keys for external integrations.",
        "modules": [],
    },
    "priority_support": {
        "label": "Priority support",
        "hint": "Same-day support queue with a named contact.",
        "modules": [],
    },
    "white_label": {
        "label": "White label",
        "hint": "Remove platform branding from the client website.",
        "modules": [],
    },
    # Capabilities sold above the free tier. They are flags, not quotas, because
    # `0` in a quota means "unlimited" — the wrong answer for "not included".
    "theme_editor": {
        "label": "Website & theme editor",
        "hint": "Edit theme colours, sections and design controls (theme edits quota applies).",
        "modules": ["website"],
    },
    "site_editor": {
        "label": "Advanced site editor",
        "hint": "Edit every page, images, gallery, videos and reviews of the website.",
        "modules": ["website"],
    },
    "email_scheduler": {
        "label": "Email scheduler",
        "hint": "Schedule and run campaign / drip sends at a chosen time.",
        "modules": ["automation"],
    },
    "setup_support": {
        "label": "Team setup support",
        "hint": "Our team builds and publishes the first version of the website.",
        "modules": [],
    },
    "team_roles": {
        "label": "Team roles & permissions",
        "hint": "Create staff logins and custom roles under this account.",
        "modules": [],
    },
    "theme_reports": {
        "label": "Theme performance report",
        "hint": "Views, leads and conversion rate for each theme.",
        "modules": [],
    },
}

QUOTA_KEYS = tuple(QUOTA_FIELDS)
FEATURE_KEYS = tuple(FEATURE_FIELDS)

# Quotas where 0 means "not included" instead of "unlimited".
ZERO_MEANS_NONE = {"custom_domains"}

# Module entitlements a plan switches on (never disables a module the client
# already had — enabling is the only automatic action, revoking stays manual).
PLAN_MODULE_MAP: Dict[str, list] = {
    "email_automation": ["automation"],
    "inquiry_dashboard": ["inquiries"],
}

# The reverse: a module is only usable when its capability flag is on. The
# category's built-in bundle mentions `automation`, but a plan that does not sell
# email automation must not surface it.
MODULE_REQUIRES: Dict[str, str] = {
    "automation": "email_automation",
    "inquiries": "inquiry_dashboard",
}

# The free-trial floor: the modules every plan keeps, for every category. It
# deliberately excludes enquiries — the free tier sells a website, not lead
# capture, so `inquiries` must be granted by a paid plan.
BASE_PLAN_MODULES: Tuple[str, ...] = ("overview", "website", "notices", "staff")

# Built-in catalogue. Seeded once from `db/seed/plans.json`, then fully editable
# from Billing → Plans. `DEFAULT_PLAN_LIMITS` above is the code-side fallback for
# a plan code that arrived before the JSON was seeded.

# Nothing a plan does not mention is a free pass: unknown → most restrictive.
SAFE_DEFAULTS: Dict[str, Any] = {**{k: 0 for k in QUOTA_KEYS}, **{k: False for k in FEATURE_KEYS}}


def _as_int(value: Any, fallback: int = 0) -> int:
    try:
        num = int(value)
    except (TypeError, ValueError):
        return fallback
    return max(0, num)


def _as_bool(value: Any, fallback: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return fallback
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def normalize_limits(raw: Any, fallback: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Coerce any stored/sent limit map onto the catalogue."""
    base = dict(fallback or SAFE_DEFAULTS)
    src = raw if isinstance(raw, dict) else {}
    for key in QUOTA_KEYS:
        if key in src:
            base[key] = _as_int(src.get(key), _as_int(base.get(key)))
        else:
            base[key] = _as_int(base.get(key))
    for key in FEATURE_KEYS:
        if key in src:
            base[key] = _as_bool(src.get(key), bool(base.get(key)))
        else:
            base[key] = bool(base.get(key))
    return base


def parse_limits(raw: Any, fallback: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Stored JSON string (or dict) -> normalized limits."""
    src: Any = raw
    if isinstance(raw, str):
        try:
            src = json.loads(raw or "{}")
        except (TypeError, ValueError):
            src = {}
    return normalize_limits(src, fallback)


def dump_limits(limits: Dict[str, Any]) -> str:
    return json.dumps(normalize_limits(limits), ensure_ascii=False)


def default_limits_for_code(code: str) -> Dict[str, Any]:
    return normalize_limits(DEFAULT_PLAN_LIMITS.get((code or "").strip().lower(), SAFE_DEFAULTS))


def catalog_out() -> Dict[str, Any]:
    return {
        "quotas": [{"key": k, **v} for k, v in QUOTA_FIELDS.items()],
        "features": [{"key": k, **v} for k, v in FEATURE_FIELDS.items()],
        "unlimited": UNLIMITED,
        "module_limits": {
            module: [{"key": key, **QUOTA_FIELDS[key]} for key in keys]
            for module, keys in MODULE_LIMITS.items()
        },
    }


# Quotas that belong to one module and are therefore edited *inside* the module
# section of a plan (click a module → its theme limit / edit cap appear). They are
# still stored in `limits_json`, so anything that reads plan limits — theme picker,
# public pricing page, backend guards — sees one source of truth.
MODULE_LIMITS: Dict[str, list] = {
    "website": ["themes_available", "theme_edits_per_month"],
}


# ── module entitlements ────────────────────────────────────────────────────
# A plan decides *which* modules a tenant may install (the plugin switch stays a
# separate per-client toggle). Shape in `billing_plans.modules_json`:
#
#   {"all": ["overview", "website"], "by_category": {"school": ["fees", ...]}}
#
# `all` applies to every category; `by_category` overrides it for one vertical.
# Empty document → the category's built-in modules are the entitlement, so plans
# created before this feature keep the behaviour they already had.
MINIMUM_PLAN_MODULES: Tuple[str, ...] = ("overview", "website")


def normalize_modules(raw: Any) -> Dict[str, Any]:
    """Coerce any stored/sent module map onto `{all, by_category}`."""
    src = raw
    if isinstance(raw, str):
        try:
            src = json.loads(raw or "{}")
        except (TypeError, ValueError):
            src = {}
    if isinstance(src, list):  # shorthand: a flat list means "all categories"
        src = {"all": src}
    if not isinstance(src, dict):
        src = {}

    def _keys(value: Any) -> list:
        if isinstance(value, str):
            value = value.split(",")
        if not isinstance(value, list):
            return []
        out = []
        for item in value:
            key = str(item or "").strip().lower()
            if key and key not in out:
                out.append(key)
        return out

    by_category: Dict[str, list] = {}
    raw_cats = src.get("by_category")
    if isinstance(raw_cats, dict):
        for cat, keys in raw_cats.items():
            name = str(cat or "").strip().lower()
            cleaned = _keys(keys)
            if name and cleaned:
                by_category[name] = cleaned
    return {"all": _keys(src.get("all")), "by_category": by_category}


def dump_modules(raw: Any) -> str:
    return json.dumps(normalize_modules(raw), ensure_ascii=False)


def has_modules(raw: Any) -> bool:
    """True only when a plan document actually decides module access."""
    doc = normalize_modules(raw)
    return bool(doc["all"] or doc["by_category"])


def _category_builtin_modules(db: Optional[Session], category: str) -> list:
    """Vertical modules for one category, straight from the DB catalogue.

    The catalogue's `modules` list is the base set (overview, website, notices,
    inquiries) merged with the vertical's own modules. Raw `module_keys` excludes
    the base set, which used to drop notices/inquiries from any plan that left
    `modules_json` empty.
    """
    key = (category or "school").strip().lower()
    if db is None:
        return []
    try:
        from app.core.catalog import catalog_map

        row = catalog_map(db).get(key) or {}
        keys = row.get("modules") or []
        if not keys:
            keys = list(row.get("module_keys") or [])
        return list(keys)
    except Exception:  # noqa: BLE001
        return []


def plan_modules_out(plan) -> Dict[str, Any]:
    doc = normalize_modules(getattr(plan, "modules_json", None))
    return {"modules": doc["all"], "modules_by_category": doc["by_category"]}


def module_limits_map(limits: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """Module -> its numeric caps, read off one effective limits map."""
    out: Dict[str, Dict[str, Any]] = {}
    for module, keys in MODULE_LIMITS.items():
        snap = {key: _as_int(limits.get(key)) for key in keys}
        if any(snap.values()):
            out[module] = snap
    return out


def resolve_plan_module_keys(
    keys: Any,
    limits: Optional[Dict[str, Any]] = None,
    default_keys: Optional[list] = None,
) -> list:
    """Resolve one module bundle: feature-implied modules, floor, flag filters."""
    merged = list(keys) if keys else list(default_keys or [])
    # A feature flag that owns a module must actually deliver that module, even
    # when the plan left its module list empty and the vertical bundle omits it.
    if limits is not None:
        for flag, meta in FEATURE_FIELDS.items():
            if not limits.get(flag):
                continue
            for module_key in meta.get("modules") or []:
                if module_key not in merged:
                    merged.append(module_key)
    # The platform floor is never sold away: a plan can't lock a tenant out of
    # its dashboard or its website builder.
    for floor in MINIMUM_PLAN_MODULES:
        if floor not in merged:
            merged.append(floor)
    # A module whose capability flag is off is not part of the entitlement, even
    # when the category bundle or module list mentions it.
    if limits is not None:
        merged = [
            module
            for module in merged
            if not (module in MODULE_REQUIRES and not limits.get(MODULE_REQUIRES[module]))
        ]
    return list(dict.fromkeys(merged))


def plan_modules_for_category(
    plan, category: str, db: Optional[Session] = None, limits: Optional[Dict[str, Any]] = None
) -> list:
    """Module keys this plan grants for one business category."""
    doc = normalize_modules(getattr(plan, "modules_json", None))
    key = (category or "school").strip().lower()
    if key in doc["by_category"]:
        keys = doc["by_category"][key]
    elif doc["all"]:
        keys = doc["all"]
    else:
        # No explicit plan document → the vertical's built-in modules.
        keys = _category_builtin_modules(db, key)
    resolved = resolve_plan_module_keys(keys, limits)
    from app.core.catalog import allowed_modules_for_category

    allowed = set(allowed_modules_for_category(db, key))
    return [module for module in resolved if module in allowed]


def sync_plan_entitlements(
    raw_limits: Any,
    raw_modules: Any,
    fallback: Optional[Dict[str, Any]] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Keep a plan's limits and explicit module lists consistent.

    Rules:
    - `email_scheduler` requires `email_automation`.
    - A gated module in an explicit list switches its capability flag on.
    - A capability flag that owns a module adds that module to every explicit list.
    - Empty implicit bundles stay empty so per-category defaults remain intact.
    """
    limits = normalize_limits(raw_limits, fallback)
    doc = normalize_modules(raw_modules)
    if limits.get("email_scheduler"):
        limits["email_automation"] = True
    explicit_lists: list = []
    if doc["all"]:
        explicit_lists.append(doc["all"])
    for keys in doc["by_category"].values():
        explicit_lists.append(keys)
    for module_key, flag in MODULE_REQUIRES.items():
        if any(module_key in keys for keys in explicit_lists):
            limits[flag] = True
    for flag, meta in FEATURE_FIELDS.items():
        if not limits.get(flag):
            continue
        for module_key in meta.get("modules") or []:
            for keys in explicit_lists:
                if module_key not in keys:
                    keys.append(module_key)
    return limits, doc


def resolve_plan_modules(db: Session, school_id: int, category: str = "") -> Tuple[list, Dict[str, Any]]:
    """Effective module entitlement for one tenant + the plan metadata behind it."""
    sub = _subscription(db, school_id)
    if not sub:
        return [], {"assigned": False, "explicit": False, "plan_id": None, "code": ""}
    plan = _plan(db, sub.plan_id)
    if not plan:
        return [], {"assigned": False, "explicit": False, "plan_id": None, "code": ""}
    cat = (category or "").strip().lower()
    if not cat:
        from app.models.models import School

        school = db.query(School).filter(School.id == int(school_id)).first()
        cat = ((getattr(school, "business_category", "") or "school") if school else "school").strip().lower()
    limits, _limits_meta = resolve_limits(db, school_id)
    return plan_modules_for_category(plan, cat, db, limits), {
        "assigned": True,
        "explicit": has_modules(getattr(plan, "modules_json", None)),
        "plan_id": plan.id,
        "code": plan.code or "",
        "name": plan.name or "",
        "category": cat,
    }


def _lower_first(text: str) -> str:
    """Lowercase the first letter only, and never an acronym ("AI page builds")."""
    if len(text) > 1 and text[0].isupper() and text[1].isupper():
        return text
    return text[:1].lower() + text[1:]


def ai_quota_bullet(quota: Any) -> str:
    """Standard pricing bullet for the monthly all-pages AI writing quota."""
    q = _as_int(quota)
    if q <= 0:
        return "AI writes content on all pages — unlimited writes / month"
    return f"AI writes content on all pages — {q} full-site write{'s' if q != 1 else ''} / month"


def sync_ai_quota_bullet(features: Any, quota: Any, *, append: bool = False) -> list:
    """Keep the all-pages AI bullet in sync with the enforced plan quota."""
    out = [str(x).strip() for x in (features or []) if str(x).strip()]
    bullet = ai_quota_bullet(quota)
    for idx, line in enumerate(out):
        low = line.lower()
        if (
            "ai writes content on all pages" in low
            or "ai page content write" in low
            or "ai page build" in low
            or "full-site write" in low
            or "full-site ai write" in low
        ):
            out[idx] = bullet
            return out
    if append:
        out.append(bullet)
    return out


def limit_label(key: str, value: Any) -> str:
    """Human line for the public pricing card ("5 theme edits / month")."""
    if key in FEATURE_KEYS:
        return FEATURE_FIELDS[key]["label"]
    quota = QUOTA_FIELDS.get(key)
    if not quota:
        return str(key)
    num = _as_int(value)
    label = _lower_first(str(quota["label"]))
    if num == 1:
        # "1 team seat" / "1 ai page build / month" — a pricing card is public.
        for plural, singular in (
            ("themes", "theme"),
            ("builds", "build"),
            ("seats", "seat"),
            ("domains", "domain"),
            ("edits", "edit"),
        ):
            label = label.replace(plural, singular)
    if key in ZERO_MEANS_NONE:
        return f"{num} {label}"
    if num == UNLIMITED:
        return f"Unlimited {label}"
    return f"{num} {label}"


def public_limits_lines(limits: Dict[str, Any]) -> list:
    lines = []
    for key in QUOTA_KEYS:
        value = _as_int(limits.get(key))
        if key == "staff_seats" and value == 0:
            continue
        if key in ZERO_MEANS_NONE and value == 0:
            continue
        # No editor in the plan: "unlimited theme edits" would be a lie.
        if key == "theme_edits_per_month" and not limits.get("theme_editor"):
            continue
        lines.append(limit_label(key, value))
    for key in FEATURE_KEYS:
        if limits.get(key):
            lines.append(FEATURE_FIELDS[key]["label"])
    return lines


# ── the pricing card ────────────────────────────────────────────────────────
#
# A card is a summary, not a spec sheet. Two rules make it readable:
#   1. never print the same limit twice — a hand-written bullet ("design editor
#      on 5 themes") covers the quota and flag lines behind it;
#   2. never print a contradiction — a bullet is dropped when the limits do not
#      back it, and "not included" is derived from the limits, not from copy.
PLAN_CARD_MAX_LINES = 8
PLAN_CARD_MAX_EXCLUDED = 4

# Order the automatic lines are added in when the copy does not mention them.
_AUTO_LINE_ORDER: Tuple[str, ...] = (
    "themes_available",
    "theme_edits_per_month",
    "ai_generations_per_month",
    "staff_seats",
    "custom_domains",
    "theme_editor",
    "site_editor",
    "inquiry_dashboard",
    "email_send",
    "email_automation",
    "email_scheduler",
    "appointment_booking",
    "ai_studio",
    "team_roles",
    "theme_reports",
    "plugins",
    "api_access",
    "white_label",
)

# What a higher tier turns on, in the order a buyer cares about.
_EXCLUDED_ORDER: Tuple[str, ...] = (
    "theme_editor",
    "custom_domains",
    "inquiry_dashboard",
    "email_send",
    "site_editor",
    "email_automation",
    "ai_studio",
    "team_roles",
    "theme_reports",
    "plugins",
    "api_access",
    "white_label",
)

_EXCLUDED_LABEL: Dict[str, str] = {
    "theme_editor": "Design / theme editor",
    "custom_domains": "Custom domain",
    "inquiry_dashboard": "Online enquiry form",
    "email_send": "Enquiry email alerts",
    "site_editor": "Advanced site editor",
    "email_automation": "Email marketing & automation",
    "ai_studio": "AI studio",
    "team_roles": "Team roles & permissions",
    "theme_reports": "Theme performance report",
    "plugins": "Backend plugins",
    "api_access": "API access",
    "white_label": "White label",
}


def _strip_no(text: str) -> str:
    """"No custom domain" -> "Custom domain", so exclusions read as one list."""
    line = str(text or "").strip()
    for prefix in ("no ", "not included: "):
        if line.lower().startswith(prefix):
            line = line[len(prefix):].strip()
            break
    return line[:1].upper() + line[1:] if line else line


def _limit_off(limits: Dict[str, Any], key: str) -> bool:
    """True when this plan really lacks the capability behind `key`.

    Quotas are never "off" (a number is the value, and 0 means unlimited for all
    but `ZERO_MEANS_NONE`); only the flags and `custom_domains` can be absent.
    """
    if key == "custom_domains":
        return _as_int(limits.get(key)) <= 0
    if key in QUOTA_FIELDS:
        return False
    return not bool(limits.get(key))


def _bullet_limit_keys(text: Any) -> set:
    """Every entitlement a marketing bullet talks about (not just the first)."""
    low = _bullet_key(text)
    if not low:
        return set()
    keys = {key for needle, _kind, key in _BULLET_RULES if needle in low}
    # An edit quota is meaningless without the editor, so a bullet about one
    # covers both (the consistency script enforces the same invariant).
    if "theme_edits_per_month" in keys:
        keys.add("theme_editor")
    return keys


def _entitlement_label(key: str) -> str:
    """Human name for the capability behind a card line."""
    return _EXCLUDED_LABEL.get(key) or FEATURE_FIELDS.get(key, {}).get("label", key)


def _missing_reason(keys: List[str]) -> str:
    """"Needs the “Design / theme editor” entitlement" — why a line was withheld."""
    labels = [_entitlement_label(key) for key in keys]
    joined = " and ".join(f"\u201c{label}\u201d" for label in labels)
    return f"Needs the {joined} entitlement" + ("s" if len(labels) > 1 else "")


def _auto_excluded(resolved: Dict[str, Any]) -> List[str]:
    """The derived crossed-out list, used only when the admin wrote nothing."""
    lines: list = []
    seen: set = set()
    for key in _EXCLUDED_ORDER:
        if len(lines) >= PLAN_CARD_MAX_EXCLUDED:
            break
        if not _limit_off(resolved, key):
            continue
        line = _EXCLUDED_LABEL.get(key) or FEATURE_FIELDS.get(key, {}).get("label", key)
        norm = _bullet_key(line)
        if norm in seen:
            continue
        seen.add(norm)
        lines.append(line)
    return lines


def plan_card(limits: Any, features: Any = None, not_included: Any = None) -> Dict[str, Any]:
    """The one card shape both the public pricing page and Billing -> Plans draw.

    Returns `included` (at most `PLAN_CARD_MAX_LINES`), `excluded` (the admin's
    own lines, in their own order) and the copy warnings for the editor.

    What the admin types is what the card prints. Nothing is reordered, renamed
    or swapped for a generic label, and nothing is withheld silently: a line the
    limits cannot back is reported in `dropped` with the reason, so the editor
    can show it instead of pretending it was published.
    """
    resolved = normalize_limits(limits or {})
    raw_features = [str(x).strip() for x in (features or []) if str(x).strip()]
    raw_excluded = [str(x).strip() for x in (not_included or []) if str(x).strip()]
    dropped: List[Dict[str, str]] = []

    # ── included: the admin's bullets, topped up from the limits ─────────────
    included: list = []
    seen: set = set()
    covered: set = set()
    for raw in raw_features:
        keys = _bullet_limit_keys(raw)
        missing = sorted(key for key in keys if _limit_off(resolved, key))
        if missing:
            # A bullet the limits do not back is a lie the card must not print.
            covered |= keys
            dropped.append({"line": raw, "reason": _missing_reason(missing)})
            continue
        norm = _bullet_key(raw)
        if not norm or norm in seen:
            continue
        seen.add(norm)
        covered |= keys
        included.append(raw)
        if len(included) >= PLAN_CARD_MAX_LINES:
            break

    if not raw_features:
        for key in _AUTO_LINE_ORDER:
            if len(included) >= PLAN_CARD_MAX_LINES:
                break
            if key in covered:
                continue
            if key in QUOTA_FIELDS:
                value = _as_int(resolved.get(key))
                if key == "staff_seats" and value == 0:
                    continue
                if key in ZERO_MEANS_NONE and value == 0:
                    continue
                if key == "theme_edits_per_month" and not resolved.get("theme_editor"):
                    continue
                line = limit_label(key, value)
            else:
                if not resolved.get(key):
                    continue
                line = FEATURE_FIELDS[key]["label"]
            norm = _bullet_key(line)
            if norm in seen:
                continue
            seen.add(norm)
            included.append(line)

    # ── excluded: verbatim, in the typed order ──────────────────────────────
    warnings = plan_copy_warnings(resolved, raw_features, raw_excluded)
    ticked = {_bullet_key(line) for line in included}
    # A line about a capability the card already ticks is the same contradiction
    # the limits cause, so it is reported too (without rewriting its wording).
    ticked_keys: set = set()
    for line in included:
        ticked_keys |= _bullet_limit_keys(line)
    excluded: list = []
    seen_excluded: set = set()
    for raw in raw_excluded:
        line = _strip_no(raw)
        norm = _bullet_key(line)
        if not norm or norm in seen_excluded:
            continue
        keys = _bullet_limit_keys(line)
        if norm in ticked or (keys and keys <= ticked_keys):
            dropped.append({"line": raw, "reason": "It is already ticked on the card."})
            continue
        on_keys = sorted(key for key in keys if not _limit_off(resolved, key))
        if on_keys:
            labels = " and ".join(f"\u201c{_entitlement_label(key)}\u201d" for key in on_keys)
            dropped.append({"line": raw, "reason": f"Already included: {labels} is switched on for this plan."})
            warnings.append(
                f"\u201c{raw}\u201d is listed under Not included, but {labels} is switched on for this plan."
            )
            continue
        if len(excluded) >= PLAN_CARD_MAX_LINES:
            warnings.append(
                f"Only {PLAN_CARD_MAX_LINES} crossed-out lines fit on a card; "
                f"\u201c{raw}\u201d and the lines after it are not shown."
            )
            break
        seen_excluded.add(norm)
        excluded.append(line)

    # Nothing typed (parent / Custom tiers) keeps the derived list, so the card
    # is never blank on the exclusion side.
    if not raw_excluded:
        excluded = _auto_excluded(resolved)

    return {
        "included": included,
        "excluded": excluded,
        "dropped": dropped,
        "warnings": warnings,
    }


# A marketing bullet is only safe when the limit behind it is really on. Each
# needle maps to the flag (or quota) the wording promises; the first match wins.
_BULLET_RULES: Tuple[Tuple[str, str, str], ...] = (
    ("theme edit", "quota", "theme_edits_per_month"),
    ("design edit", "quota", "theme_edits_per_month"),
    ("ai build", "quota", "ai_generations_per_month"),
    ("ai website", "quota", "ai_generations_per_month"),
    ("ai page", "quota", "ai_generations_per_month"),
    ("full-site write", "quota", "ai_generations_per_month"),
    ("all pages", "quota", "ai_generations_per_month"),
    ("seat", "quota", "staff_seats"),
    ("staff", "quota", "staff_seats"),
    ("user", "quota", "staff_seats"),
    ("domain", "quota", "custom_domains"),
    ("theme", "quota", "themes_available"),
    ("design editor", "flag", "theme_editor"),
    ("theme editor", "flag", "theme_editor"),
    ("site editor", "flag", "site_editor"),
    ("enquiry form", "flag", "inquiry_dashboard"),
    ("inquiry form", "flag", "inquiry_dashboard"),
    ("email marketing", "flag", "email_automation"),
    ("email alert", "flag", "email_send"),
    ("automation", "flag", "email_automation"),
    ("scheduler", "flag", "email_scheduler"),
    ("appointment", "flag", "appointment_booking"),
    ("ai studio", "flag", "ai_studio"),
    ("api access", "flag", "api_access"),
    ("white label", "flag", "white_label"),
    ("theme performance", "flag", "theme_reports"),
    ("team roles", "flag", "team_roles"),
    ("plugin", "flag", "plugins"),
    ("onboarding", "flag", "setup_support"),
    ("setup support", "flag", "setup_support"),
)

# Longest phrase wins, so "theme performance" is never mistaken for "theme".
_BULLET_RULES = tuple(sorted(_BULLET_RULES, key=lambda rule: len(rule[0]), reverse=True))


def _bullet_key(text: Any) -> str:
    low = str(text or "").strip().lower()
    for prefix in ("no ", "not included: "):
        if low.startswith(prefix):
            low = low[len(prefix):]
    return " ".join(low.split())


def plan_copy_warnings(
    limits: Any, features: Any = None, not_included: Any = None
) -> list:
    """Marketing bullets that contradict the limits this plan enforces.

    Returning data (not raising) keeps the editor usable while the platform team
    fixes copy; `scripts/check_plan_consistency.py` is what fails CI.
    """
    resolved = normalize_limits(limits or {})
    excluded = {_bullet_key(item) for item in (not_included or []) if str(item).strip()}
    warnings: list = []
    for raw in features or []:
        text = str(raw or "").strip()
        if not text:
            continue
        low = text.lower()
        if _bullet_key(text) in excluded:
            warnings.append(f"“{text}” is also listed under Not included.")
            continue
        for needle, kind, key in _BULLET_RULES:
            if needle not in low:
                continue
            if kind == "flag":
                if not resolved.get(key):
                    warnings.append(
                        f"“{text}” needs “{FEATURE_FIELDS[key]['label']}” switched on."
                    )
            else:
                cap = _as_int(resolved.get(key))
                claims_unlimited = "unlimited" in low
                if not claims_unlimited:
                    # "every theme" / "all themes" promise the full catalogue, but
                    # "every category theme" does not — only the word right before
                    # the matched noun counts.
                    at = low.find(needle)
                    words = low[:at].split()
                    claims_unlimited = bool(words) and words[-1] in ("every", "all")
                if not claims_unlimited:
                    break
                if key in ZERO_MEANS_NONE:
                    if cap < 50:
                        warnings.append(
                            f"“{text}” claims no cap but {QUOTA_FIELDS[key]['label'].lower()} is {cap}."
                        )
                elif cap != UNLIMITED:
                    warnings.append(
                        f"“{text}” claims unlimited but {QUOTA_FIELDS[key]['label'].lower()} is {cap}."
                    )
            break
    return warnings


def period_now(anchor: Optional[datetime] = None) -> str:
    return (anchor or datetime.now(timezone.utc)).strftime(PERIOD_FMT)


def _subscription(db: Session, school_id: int):
    from app.models.models import ClientSubscription

    return (
        db.query(ClientSubscription)
        .filter(ClientSubscription.school_id == int(school_id))
        .first()
    )


def _plan(db: Session, plan_id: Optional[int]):
    from app.models.models import BillingPlan

    if not plan_id:
        return None
    return db.query(BillingPlan).filter(BillingPlan.id == int(plan_id)).first()


def has_limits(raw: Any) -> bool:
    """True only when a JSON blob actually carries entitlements."""
    return bool(raw) and str(raw).strip() not in {"", "{}", "null", "None"}


def resolve_limits(db: Session, school_id: int) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Effective limits = plan limits overridden by the client's own overrides.

    No subscription means **no entitlements** — a silent Starter fallback made
    downgrades impossible to observe and hid unpaid tenants. The UI shows an
    explicit "No plan assigned" state instead.
    """
    sub = _subscription(db, school_id)
    if not sub:
        return normalize_limits(SAFE_DEFAULTS), {
            "id": None,
            "name": "",
            "code": "",
            "custom": False,
            "status": "none",
            "renews_on": "",
            "assigned": False,
        }
    plan = _plan(db, sub.plan_id)
    plan_code = (plan.code if plan else (sub.plan_name or "")).strip().lower()
    base = parse_limits(getattr(plan, "limits_json", None), default_limits_for_code(plan_code))
    overrides = (
        parse_limits(getattr(sub, "limits_json", None), base)
        if has_limits(getattr(sub, "limits_json", None))
        else base
    )
    meta = {
        "id": plan.id if plan else None,
        "name": (plan.name if plan else sub.plan_name) or "Plan",
        "code": plan_code or "",
        "custom": bool(getattr(plan, "custom_price", False)) if plan else False,
        "status": sub.status or "active",
        "renews_on": sub.renews_on or "",
        # A subscription row without a plan is still "no plan assigned".
        "assigned": bool(plan),
    }
    return normalize_limits(overrides), meta


def _usage(db: Session, school_id: int, period: str):
    from app.models.models import PlanUsage

    return (
        db.query(PlanUsage)
        .filter(PlanUsage.school_id == int(school_id), PlanUsage.period == period)
        .all()
    )


def usage_summary(db: Session, school_id: int, period: Optional[str] = None) -> Dict[str, Any]:
    """Distinct themes edited this period + AI builds used."""
    per = period or period_now()
    rows = _usage(db, school_id, per)
    themes = sorted({r.kind.split(":", 1)[1] for r in rows if r.kind.startswith("theme:")})
    ai_builds = sum(int(r.count or 1) for r in rows if r.kind == "ai_build")
    return {
        "period": per,
        "theme_edits_used": len(themes),
        "themes_edited": themes,
        "ai_builds_used": ai_builds,
    }


def record_theme_edit(db: Session, school_id: int, theme_key: str, period: Optional[str] = None) -> None:
    """One row per (tenant, period, theme) so the quota is 'distinct themes'."""
    from app.models.models import PlanUsage

    key = (theme_key or "theme").strip().lower()[:60]
    per = period or period_now()
    exists = (
        db.query(PlanUsage)
        .filter(
            PlanUsage.school_id == int(school_id),
            PlanUsage.period == per,
            PlanUsage.kind == f"theme:{key}",
        )
        .first()
    )
    if exists:
        return
    db.add(PlanUsage(school_id=int(school_id), period=per, kind=f"theme:{key}", count=1))


def record_ai_build(db: Session, school_id: int, period: Optional[str] = None) -> None:
    from app.models.models import PlanUsage

    per = period or period_now()
    row = (
        db.query(PlanUsage)
        .filter(
            PlanUsage.school_id == int(school_id),
            PlanUsage.period == per,
            PlanUsage.kind == "ai_build",
        )
        .first()
    )
    if row:
        row.count = int(row.count or 0) + 1
        return
    db.add(PlanUsage(school_id=int(school_id), period=per, kind="ai_build", count=1))


def release_ai_build(db: Session, school_id: int, period: Optional[str] = None) -> None:
    """Refund one metered AI build when the provider call failed.

    A failed generation costs the client nothing, so it must not consume the
    monthly plan meter it was charged against before the AI call.
    """
    from app.models.models import PlanUsage

    per = period or period_now()
    row = (
        db.query(PlanUsage)
        .filter(
            PlanUsage.school_id == int(school_id),
            PlanUsage.period == per,
            PlanUsage.kind == "ai_build",
        )
        .first()
    )
    if not row:
        return
    row.count = max(0, int(row.count or 0) - 1)
    if row.count == 0:
        db.delete(row)


def reset_usage(db: Session, school_id: int, period: Optional[str] = None) -> int:

    per = period or period_now()
    rows = _usage(db, school_id, per)
    for row in rows:
        db.delete(row)
    return len(rows)


def limit_left(limits: Dict[str, Any], key: str, used: int) -> Optional[int]:
    """None = unlimited, otherwise remaining units (never negative)."""
    cap = _as_int(limits.get(key))
    if cap == UNLIMITED and key not in ZERO_MEANS_NONE:
        return None
    return max(0, cap - int(used or 0))


def theme_can_be_edited(
    db: Session, school_id: int, theme_key: str, *, require_editor: bool = False
) -> Tuple[bool, str, Dict[str, Any]]:
    """Guard: is this tenant still inside its monthly theme-edit quota?

    `require_editor=True` is the paid capability gate (design colours/sections).
    Picking a different design stays part of the free website builder, so the
    plain quota check is what a theme switch uses.
    """
    limits, meta = resolve_limits(db, school_id)
    cap = _as_int(limits.get("theme_edits_per_month"))
    usage = usage_summary(db, school_id)
    key = (theme_key or "").strip().lower()
    if require_editor and not limits.get("theme_editor"):
        plan_name = meta.get("name") or "your current plan"
        return (
            False,
            f"The website & theme editor is not included in {plan_name}. Upgrade to customise the design.",
            {**usage, "limit": cap},
        )
    if cap == UNLIMITED or key in usage["themes_edited"]:
        return True, "", {**usage, "limit": cap}
    if usage["theme_edits_used"] >= cap:
        return (
            False,
            f"Monthly theme-edit limit reached ({cap} themes). Upgrade the plan or ask the platform team for more.",
            {**usage, "limit": cap},
        )
    return True, "", {**usage, "limit": cap}


def allowed_theme_keys(db: Session, school_id: int, category: str, rows) -> list:
    """Theme keys the plan unlocks, in catalogue order.

    A cap is **how many designs the tenant may keep**, not *which* ones: until
    the allowance is spent every design of their own industry is selectable, so
    the free tier is "any one theme of your choice", not one hard-coded theme.
    Once the picks are used up the list narrows to the themes they already
    have, which is what makes a further switch an upgrade prompt.
    """
    limits, _ = resolve_limits(db, school_id)
    cap = _as_int(limits.get("themes_available"))
    cat = (category or "school").strip().lower()
    ordered = [r for r in rows if (r.category or "school") == cat]
    if not ordered:
        ordered = list(rows)
    keys = [r.theme_key for r in ordered]
    if cap == UNLIMITED or cap >= len(keys):
        return keys
    used_keys = set(usage_summary(db, school_id)["themes_edited"])
    used = [key for key in keys if key in used_keys]
    if len(used) < cap:
        return keys
    return used


def entitlements_out(
    db: Session, school_id: int, category: str = "", theme_rows=None
) -> Dict[str, Any]:
    """Everything a UI needs to render and respect one tenant's plan."""
    limits, plan_meta = resolve_limits(db, school_id)
    usage = usage_summary(db, school_id)
    sub = _subscription(db, school_id)
    plan_modules, _module_meta = resolve_plan_modules(db, school_id, category)
    allowed = None
    if theme_rows is not None:
        allowed = allowed_theme_keys(db, school_id, category, theme_rows)
    from app.core.catalog import label_overrides
    from app.models.models import FeatureModule

    cat = (category or "").strip().lower()
    overrides = label_overrides(db, cat)
    global_labels = {
        row.module_key: (row.label or row.module_key)
        for row in db.query(FeatureModule.module_key, FeatureModule.label).all()
    }
    module_labels = {
        key: overrides.get(key) or global_labels.get(key) or key
        for key in plan_modules
    }
    return {
        "school_id": int(school_id),
        "plan": plan_meta,
        "limits": limits,
        "modules": plan_modules,
        "module_labels": module_labels,
        "module_limits": module_limits_map(limits),
        "usage": usage,
        "remaining": {
            "theme_edits": (
                limit_left(limits, "theme_edits_per_month", usage["theme_edits_used"])
                if limits.get("theme_editor")
                else 0
            ),
            "ai_builds": limit_left(limits, "ai_generations_per_month", usage["ai_builds_used"]),
        },
        "allowed_themes": allowed,
        "features": {k: bool(limits.get(k)) for k in FEATURE_KEYS},
        "limit_lines": public_limits_lines(limits),
        "subscription": (
            {
                "plan_name": sub.plan_name or plan_meta["name"],
                "status": sub.status or "active",
                "billing_cycle": sub.billing_cycle or "monthly",
                "renews_on": sub.renews_on or "",
                "auto_renew": bool(sub.auto_renew),
            }
            if sub
            else None
        ),
        "catalog": catalog_out(),
    }


def sync_plan_rows(db: Session) -> int:
    """Fill limits for plans seeded before the entitlement system existed."""
    from app.models.models import BillingPlan

    changed = 0
    for plan in db.query(BillingPlan).all():
        if has_limits(getattr(plan, "limits_json", None)):
            continue
        defaults = default_limits_for_code(plan.code)
        if not any(defaults.values()):
            continue
        plan.limits_json = dump_limits(defaults)
        changed += 1
    if changed:
        db.commit()
    return changed


def apply_plan_entitlements(db: Session, school_id: int, *, revoke: bool = False) -> Dict[str, Any]:
    """Switch on the modules a plan includes.

    Module keys come from the plan's own category map first; a plan that does not
    declare modules falls back to the category's built-in set.

    `revoke=True` disables modules the new plan does not include, so a plan change
    (upgrade *or* downgrade) lands exactly on the tier that was bought. Boot
    backfills keep the default `revoke=False` and never take access away.
    """
    from app.models.models import FeatureModule, SchoolFeature

    limits, _meta = resolve_limits(db, school_id)
    plan_keys, plan_meta = resolve_plan_modules(db, school_id, "")
    wanted: list = list(plan_keys)
    for flag, modules in PLAN_MODULE_MAP.items():
        if limits.get(flag):
            wanted.extend(modules)
    active_keys = {
        m[0] for m in db.query(FeatureModule.module_key).filter(FeatureModule.is_active.is_(True)).all()
    }
    wanted = [key for key in dict.fromkeys(wanted) if key in active_keys]
    enabled: list = []
    for module_key in wanted:
        row = (
            db.query(SchoolFeature)
            .filter(
                SchoolFeature.school_id == int(school_id),
                SchoolFeature.module_key == module_key,
            )
            .first()
        )
        if row:
            if not row.is_enabled:
                row.is_enabled = True
                enabled.append(module_key)
        else:
            db.add(SchoolFeature(school_id=int(school_id), module_key=module_key, is_enabled=True))
            enabled.append(module_key)

    disabled: list = []
    if revoke:
        keep = set(wanted)
        rows = db.query(SchoolFeature).filter(SchoolFeature.school_id == int(school_id)).all()
        for row in rows:
            if row.module_key in keep or not row.is_enabled:
                continue
            if row.module_key not in active_keys:
                continue
            row.is_enabled = False
            disabled.append(row.module_key)

    if enabled or disabled:
        db.commit()
    return {
        "enabled_modules": sorted(set(enabled)),
        "disabled_modules": sorted(set(disabled)),
        "plan": plan_meta,
    }


# Self-serve tenants start on the free tier, so the website builder is not dead
# the moment they sign up. One subscription row is the single source of truth:
# without it `resolve_limits` deliberately reports "no plan assigned", which used
# to make the studio advertise an allowance it then refused.
ENTRY_PLAN_CODE = "free"
# Kept for older imports/logs; the free tier is not time-boxed any more.
STARTER_PLAN_CODE = ENTRY_PLAN_CODE
STARTER_TRIAL_DAYS = 0


def _entry_plan_seed() -> Dict[str, Any]:
    """The free tier's own seed row, so a recreated plan matches the catalogue."""
    for item in DEFAULT_PLANS:
        if str(item.get("code") or "").strip().lower() == ENTRY_PLAN_CODE:
            return dict(item)
    return {}


def _ensure_entry_plan_row(db: Session):
    """Get-or-create the free `BillingPlan` and keep it usable.

    The free tier is the signup contract: every new tenant is provisioned onto
    it, so the row itself must never be missing or deactivated. Deleting it from
    Billing → Plans is blocked at the API, but a migrated/legacy database (or a
    hand-edited row) can still arrive without it — this repairs that once.
    """
    from app.models.models import BillingPlan

    plan = db.query(BillingPlan).filter(BillingPlan.code == ENTRY_PLAN_CODE).first()
    if plan is not None:
        if not plan.is_active:
            plan.is_active = True
            db.commit()
        return plan

    seed = _entry_plan_seed()
    plan = BillingPlan(
        code=ENTRY_PLAN_CODE,
        name=(seed.get("name") or "Free")[:120],
        description=(seed.get("description") or "")[:1000],
        price_minor=0,
        currency="INR",
        billing_cycle=seed.get("billing_cycle") or "monthly",
        features_json=json.dumps(seed.get("features") or []),
        not_included_json=json.dumps(seed.get("not_included") or []),
        limits_json=dump_limits(
            normalize_limits(seed.get("limits") or default_limits_for_code(ENTRY_PLAN_CODE))
        ),
        modules_json=dump_modules({"all": list(BASE_PLAN_MODULES), "by_category": {}}),
        custom_price=False,
        is_featured=False,
        is_active=True,
        is_public=True,
        sort_order=int(seed.get("sort_order") or 5),
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return plan


def ensure_entry_plan(db: Session, school_id: int, *, trial_days: int = STARTER_TRIAL_DAYS) -> Dict[str, Any]:
    """Give a tenant the free tier when it has no plan. Never downgrades.

    Idempotent and safe to call on every boot: a tenant with any subscription
    (paid, free, or an explicit "no plan" row an admin created) is left alone,
    because plan changes are the platform team's decision, not a side effect.
    """
    from datetime import date, timedelta

    from app.models.models import ClientSubscription, School

    sid = int(school_id)
    sub = _subscription(db, sid)
    if sub is not None:
        return {"created": False, "plan": sub.plan_name or "", "reason": "already_subscribed"}

    school = db.query(School).filter(School.id == sid).first()
    if school is None or (getattr(school, "role", "") or "") == "super_admin":
        return {"created": False, "plan": "", "reason": "not_a_tenant"}

    # Self-heal the catalogue first: a missing/deactivated free row would
    # otherwise return "no_entry_plan" and leave the tenant with no entitlements.
    plan = _ensure_entry_plan_row(db)
    if plan is None:
        return {"created": False, "plan": "", "reason": "no_entry_plan"}

    today = date.today()
    days = max(0, int(trial_days or 0))
    sub = ClientSubscription(
        school_id=sid,
        plan_id=plan.id,
        plan_name=plan.name,
        billing_cycle=(plan.billing_cycle or "monthly"),
        price_minor=int(plan.price_minor or 0),
        currency=(plan.currency or "INR"),
        status="trial" if days else "active",
        started_on=today.isoformat(),
        trial_ends_on=(today + timedelta(days=days)).isoformat() if days else "",
        auto_renew=False,
        limits_json="{}",
    )
    db.add(sub)
    db.flush()
    # revoke=True: a fresh tenant must not inherit the `default_enabled`
    # `inquiries` feature row — the free tier has no enquiry form.
    apply_plan_entitlements(db, sid, revoke=True)
    db.commit()
    # First entry in the client's "My Orders" history. Never fatal: a tenant with
    # a plan but no order row still gets full entitlements.
    try:
        from app.core.orders import record_plan_order

        record_plan_order(
            db,
            sid,
            plan=plan,
            status=sub.status or "active",
            source="signup",
            started_on=sub.started_on or today.isoformat(),
            renews_on=sub.renews_on or "",
            price_minor=0,
            cycle=sub.billing_cycle,
        )
    except Exception:  # noqa: BLE001 - the subscription is what matters
        db.rollback()
    return {"created": True, "plan": plan.name, "reason": "free_assigned"}


# Backwards-compatible name: older call sites and logs still ask for it.
def ensure_starter_plan(db: Session, school_id: int, *, trial_days: int = STARTER_TRIAL_DAYS) -> Dict[str, Any]:
    return ensure_entry_plan(db, school_id, trial_days=trial_days)


# ── Enforcement: the only place a plan limit actually blocks work ───────────
#
# Two shapes:
#   consume(...)            numeric quotas (AI builds, theme edits, seats, domains)
#   require_entitlement()   boolean feature flags (api_access, white_label, …)
#
# Both answer 402 with an upgrade message, never a generic 403, so the client UI
# can show "upgrade your plan" instead of "something went wrong".

KIND_TO_LIMIT: Dict[str, str] = {
    "ai_build": "ai_generations_per_month",
    "theme_edit": "theme_edits_per_month",
    "staff_seat": "staff_seats",
    "custom_domain": "custom_domains",
}


def entitlement_error(message: str, **extra: Any) -> Any:
    from fastapi import HTTPException

    return HTTPException(status_code=402, detail={"message": message, "code": "entitlement", **extra})


def quota_snapshot(db: Session, school_id: int, kind: str, used: Optional[int] = None) -> Dict[str, Any]:
    """Current usage vs. cap for one quota. Never raises."""
    limit_key = KIND_TO_LIMIT.get(kind, kind)
    limits, meta = resolve_limits(db, school_id)
    cap = _as_int(limits.get(limit_key))
    if used is None:
        usage = usage_summary(db, school_id)
        used = usage["ai_builds_used"] if kind == "ai_build" else usage["theme_edits_used"]
    unlimited = cap == UNLIMITED and limit_key not in ZERO_MEANS_NONE
    blocked = limit_key in ZERO_MEANS_NONE and cap == 0
    # No theme editor in the plan: the quota means nothing, edits are refused.
    if kind == "theme_edit" and not limits.get("theme_editor"):
        blocked = True
    return {
        "kind": kind,
        "limit_key": limit_key,
        "used": int(used or 0),
        "limit": cap,
        "unlimited": unlimited and not blocked,
        "assigned": bool(meta.get("assigned", True)),
        "plan": meta.get("name") or "",
        "allowed": bool(meta.get("assigned", True)) and not blocked and (unlimited or int(used or 0) < cap),
    }


def consume(
    db: Session,
    school_id: int,
    kind: str,
    *,
    used: Optional[int] = None,
    ref: str = "",
    block: bool = True,
) -> Dict[str, Any]:
    """Atomically spend one unit of `kind`, or raise 402 when the plan is exhausted.

    `used` lets a caller pass an authoritative live count (staff seats, domains),
    which are inventory limits rather than per-period counters.
    """
    snap = quota_snapshot(db, school_id, kind, used)
    if not snap["assigned"]:
        if block:
            raise entitlement_error("No plan is assigned to this account yet. Ask the platform team to assign one.")
        return {**snap, "ok": False}
    if not snap["allowed"]:
        if block:
            raise entitlement_error(
                f"Plan limit reached for {snap['limit_key'].replace('_', ' ')} ({snap['used']}/{snap['limit']}). "
                "Upgrade the plan to continue.",
                limit_key=snap["limit_key"],
                limit=snap["limit"],
                used=snap["used"],
            )
        return {**snap, "ok": False}

    if kind == "ai_build":
        record_ai_build(db, school_id)
    elif kind == "theme_edit" and ref:
        record_theme_edit(db, school_id, ref)
    # staff_seat / custom_domain are inventory counts — the caller owns the row.
    return {**snap, "ok": True, "used": snap["used"] + (1 if kind in ("ai_build", "theme_edit") else 0)}


def require_entitlement(*codes: str, allow_unassigned: bool = False):
    """Dependency: every listed feature flag must be on for this tenant's plan."""
    # Imported here (not at module scope) because `core.auth` imports models that
    # import nothing from plans — this keeps boot order irrelevant.
    from app.core.auth import get_school_actor
    from app.db.database import get_db
    from fastapi import Depends

    def _dep(db: Session = Depends(get_db), actor: dict = Depends(get_school_actor)) -> bool:
        school = actor.get("school")
        if not school or getattr(school, "role", "") == "super_admin":
            return True
        limits, meta = resolve_limits(db, school.id)
        if not meta.get("assigned", True) and not allow_unassigned:
            raise entitlement_error("No plan is assigned to this account yet.")
        missing = [code for code in codes if not limits.get(code)]
        if missing:
            raise entitlement_error(
                f"This feature is not included in your plan ({', '.join(m.replace('_', ' ') for m in missing)}). "
                "Upgrade to unlock it.",
                missing=missing,
            )
        return True

    return _dep
