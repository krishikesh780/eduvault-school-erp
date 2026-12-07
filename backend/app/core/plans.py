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
from typing import Any, Dict, Optional, Tuple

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
        "label": "AI page builds / month",
        "hint": "AI website generations before Super Admin unlocks more.",
        "unit": "builds",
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
        "label": "Email automation",
        "hint": "Lead drips, reminders and follow-up sequences.",
        "modules": ["automation"],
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
    """Vertical modules for one category, straight from the DB catalogue."""
    key = (category or "school").strip().lower()
    if db is None:
        return []
    try:
        from app.core.catalog import catalog_map

        row = catalog_map(db).get(key) or {}
        return list(row.get("module_keys") or row.get("modules") or [])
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


def plan_modules_for_category(plan, category: str, db: Optional[Session] = None) -> list:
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
    # The platform floor is never sold away: a plan can't lock a tenant out of
    # its dashboard or its website builder.
    merged = list(keys)
    for floor in MINIMUM_PLAN_MODULES:
        if floor not in merged:
            merged.append(floor)
    return merged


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
    return plan_modules_for_category(plan, cat, db), {
        "assigned": True,
        "explicit": has_modules(getattr(plan, "modules_json", None)),
        "plan_id": plan.id,
        "code": plan.code or "",
        "name": plan.name or "",
        "category": cat,
    }


def limit_label(key: str, value: Any) -> str:
    """Human line for the public pricing card ("5 theme edits / month")."""
    if key in FEATURE_KEYS:
        return FEATURE_FIELDS[key]["label"]
    quota = QUOTA_FIELDS.get(key)
    if not quota:
        return str(key)
    num = _as_int(value)
    if key in ZERO_MEANS_NONE:
        return f"{num} {quota['label'].lower()}"
    if num == UNLIMITED:
        return f"Unlimited {quota['label'].lower()}"
    return f"{num} {quota['label'].lower()}"


def public_limits_lines(limits: Dict[str, Any]) -> list:
    lines = []
    for key in QUOTA_KEYS:
        value = _as_int(limits.get(key))
        if key == "staff_seats" and value == 0:
            continue
        if key in ZERO_MEANS_NONE and value == 0:
            continue
        lines.append(limit_label(key, value))
    for key in FEATURE_KEYS:
        if limits.get(key):
            lines.append(FEATURE_FIELDS[key]["label"])
    return lines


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


def theme_can_be_edited(db: Session, school_id: int, theme_key: str) -> Tuple[bool, str, Dict[str, Any]]:
    """Guard: is this tenant still inside its monthly theme-edit quota?"""
    limits, _meta = resolve_limits(db, school_id)
    cap = _as_int(limits.get("theme_edits_per_month"))
    usage = usage_summary(db, school_id)
    key = (theme_key or "").strip().lower()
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
    """Theme keys unlocked by the plan, in catalogue order."""
    limits, _ = resolve_limits(db, school_id)
    cap = _as_int(limits.get("themes_available"))
    cat = (category or "school").strip().lower()
    ordered = [r for r in rows if (r.category or "school") == cat]
    if not ordered:
        ordered = list(rows)
    keys = [r.theme_key for r in ordered]
    if cap == UNLIMITED or cap >= len(keys):
        return keys
    return keys[:cap]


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
    return {
        "school_id": int(school_id),
        "plan": plan_meta,
        "limits": limits,
        "modules": plan_modules,
        "module_limits": module_limits_map(limits),
        "usage": usage,
        "remaining": {
            "theme_edits": limit_left(limits, "theme_edits_per_month", usage["theme_edits_used"]),
            "ai_builds": limit_left(limits, "ai_generations_per_month", usage["ai_builds_used"]),
        },
        "allowed_themes": allowed,
        "features": {k: bool(limits.get(k)) for k in FEATURE_KEYS},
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


def apply_plan_entitlements(db: Session, school_id: int) -> Dict[str, Any]:
    """Switch on the modules a plan includes (never revokes what exists).

    Module keys come from the plan's own category map first; a plan that does not
    declare modules falls back to the category's built-in set.
    """
    from app.models.models import FeatureModule, SchoolFeature

    limits, _meta = resolve_limits(db, school_id)
    plan_keys, plan_meta = resolve_plan_modules(db, school_id, "")
    wanted = list(plan_keys)
    for flag, modules in PLAN_MODULE_MAP.items():
        if limits.get(flag):
            wanted.extend(modules)
    enabled: list = []
    for module_key in dict.fromkeys(wanted):
        module = db.query(FeatureModule).filter(FeatureModule.module_key == module_key).first()
        if not module or not module.is_active:
            continue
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
    if enabled:
        db.commit()
    return {"enabled_modules": sorted(set(enabled)), "plan": plan_meta}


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
    return {
        "kind": kind,
        "limit_key": limit_key,
        "used": int(used or 0),
        "limit": cap,
        "unlimited": unlimited and not blocked,
        "assigned": bool(meta.get("assigned", True)),
        "plan": meta.get("name") or "",
        "allowed": bool(meta.get("assigned", True)) and (unlimited or int(used or 0) < cap),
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
