"""Fail CI when `db/seed/plans.json` contradicts what the backend enforces.

The pricing card is generated from the same limits the API blocks on, so the
only way to ship a lie is bad seed data: a bullet promising "unlimited theme
edits" while the cap is 5, a feature listed under both included and excluded, an
Enterprise row with `custom_price` and a price, or a free tier that is not the
entry tier.

Stdlib only (the lint job installs nothing but ruff): the entitlement fields are
read out of `app/core/plans.py` with `ast`, then checked against the seed JSON.

Usage:
    python backend/scripts/check_plan_consistency.py
"""
from __future__ import annotations

import ast
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

BACKEND_DIR = Path(__file__).resolve().parents[1]
PLANS_PY = BACKEND_DIR / "app" / "core" / "plans.py"
SEED_JSON = BACKEND_DIR / "app" / "db" / "seed" / "plans.json"

UNLIMITED = 0

# Bullet wording -> the limit it promises. Longest phrase first, like the backend.
BULLET_RULES: Tuple[Tuple[str, str, str], ...] = (
    ("theme edits", "quota", "theme_edits_per_month"),
    ("design edits", "quota", "theme_edits_per_month"),
    ("website themes", "quota", "themes_available"),
    ("themes", "quota", "themes_available"),
    ("ai build", "quota", "ai_generations_per_month"),
    ("ai website", "quota", "ai_generations_per_month"),
    ("ai page", "quota", "ai_generations_per_month"),
    ("full-site write", "quota", "ai_generations_per_month"),
    ("all pages", "quota", "ai_generations_per_month"),
    ("staff seats", "quota", "staff_seats"),
    ("seats", "quota", "staff_seats"),
    ("team accounts", "quota", "staff_seats"),
    ("domains", "quota", "custom_domains"),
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
    ("plugins", "flag", "plugins"),
    ("onboarding", "flag", "setup_support"),
)
BULLET_RULES = tuple(sorted(BULLET_RULES, key=lambda rule: len(rule[0]), reverse=True))


def read_module_constants() -> Tuple[List[str], List[str], Set[str], str]:
    """Quota keys, feature keys, ZERO_MEANS_NONE and the entry plan code."""
    tree = ast.parse(PLANS_PY.read_text(encoding="utf-8"))
    quota: List[str] = []
    feature: List[str] = []
    zero_none: Set[str] = set()
    entry = ""
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
            value = node.value
        elif isinstance(node, ast.AnnAssign):
            target = node.target
            value = node.value
        else:
            continue
        if not isinstance(target, ast.Name) or value is None:
            continue
        name = target.id
        if name in ("QUOTA_FIELDS", "FEATURE_FIELDS") and isinstance(value, ast.Dict):
            keys = []
            for key in value.keys:
                if isinstance(key, ast.Constant) and isinstance(key.value, str):
                    keys.append(key.value)
            if name == "QUOTA_FIELDS":
                quota = keys
            else:
                feature = keys
        elif name == "ZERO_MEANS_NONE" and isinstance(value, ast.Set):
            zero_none = {
                elt.value
                for elt in value.elts
                if isinstance(elt, ast.Constant) and isinstance(elt.value, str)
            }
        elif name == "ENTRY_PLAN_CODE" and isinstance(value, ast.Constant):
            entry = str(value.value or "")
    return quota, feature, zero_none, entry


def bullet_key(text: Any) -> str:
    low = str(text or "").strip().lower()
    if low.startswith("no "):
        low = low[3:]
    return " ".join(low.split())


def effective_cap(limits: Dict[str, Any], key: str, zero_none: Set[str]):
    """A quota as a comparable number, `None` meaning "no limit worth naming".

    `custom_domains` is the one quota where 0 means *none*, not unlimited. The
    theme-edit quota is metered per distinct theme, so a cap at or above the
    unlocked theme count binds nothing — that is how the free tier sells
    "unlimited edits on your one theme" while Starter sells "5 themes, 5 edits".
    """
    cap = int(limits.get(key) or 0)
    if key == "theme_edits_per_month":
        themes = int(limits.get("themes_available") or 0)
        if cap == 0 or themes == 0 or cap >= themes:
            return None
        return cap
    if cap == 0 and key not in zero_none:
        return None
    return cap


def ladder_errors(plans, quota_keys, feature_keys, zero_none) -> List[str]:
    """A dearer public tier must never take a capability away from a cheaper one.

    Sorted by (custom price last, price, sort order). Flags must be monotone and
    no quota may shrink — the direction the per-bullet checks cannot see, and the
    one that produced "the paid tier lost the editor the free tier has".
    """
    public = [p for p in plans if p.get("is_public", True)]
    ladder = sorted(
        public,
        key=lambda p: (
            bool(p.get("custom_price", False)),
            int(p.get("price") or 0),
            int(p.get("sort_order") or 0),
        ),
    )
    errors: List[str] = []
    for lower, higher in zip(ladder, ladder[1:]):
        low = lower.get("limits") or {}
        high = higher.get("limits") or {}
        lost = [key for key in feature_keys if low.get(key) and not high.get(key)]
        if lost:
            errors.append(
                f"{higher['code']} switches off {lost} that {lower['code']} includes"
            )
        for key in quota_keys:
            before = effective_cap(low, key, zero_none)
            after = effective_cap(high, key, zero_none)
            if before is None or after is None:
                continue
            if after < before:
                errors.append(
                    f"{higher['code']} {key} is {after}, below {lower['code']}'s {before}"
                )
    return errors


def main() -> int:
    quota_keys, feature_keys, zero_none, entry_code = read_module_constants()
    if not (quota_keys and feature_keys and entry_code):
        print("could not read the entitlement contract from app/core/plans.py", file=sys.stderr)
        return 1

    data = json.loads(SEED_JSON.read_text(encoding="utf-8"))
    plans: List[Dict[str, Any]] = data.get("plans") if isinstance(data, dict) else data
    plans = [p for p in (plans or []) if str(p.get("code") or "").strip()]
    if not plans:
        print("no plans in db/seed/plans.json", file=sys.stderr)
        return 1

    errors: List[str] = []
    seen: Set[str] = set()
    expected_limit_keys = set(quota_keys) | set(feature_keys)

    for plan in plans:
        code = str(plan["code"]).strip().lower()
        if code in seen:
            errors.append(f"{code}: duplicate plan code")
        seen.add(code)
        limits = plan.get("limits") or {}
        if not isinstance(limits, dict):
            errors.append(f"{code}: limits must be an object")
            continue
        missing = sorted(expected_limit_keys - set(limits))
        extra = sorted(set(limits) - expected_limit_keys)
        if missing:
            errors.append(f"{code}: limits missing {missing}")
        if extra:
            errors.append(f"{code}: limits has unknown keys {extra}")

        price = plan.get("price") or 0
        custom_price = bool(plan.get("custom_price", False))
        if custom_price and price:
            errors.append(f"{code}: custom_price plans must not carry a price ({price})")
        if not custom_price and not price and code != entry_code:
            errors.append(f"{code}: paid tier has no price and no custom_price")

        if not limits.get("theme_editor") and int(limits.get("theme_edits_per_month") or 0) > 0:
            errors.append(
                f"{code}: theme_editor is off but theme_edits_per_month is "
                f"{limits.get('theme_edits_per_month')} (edits would be blocked)"
            )

        features = [str(f) for f in (plan.get("features") or [])]
        not_included = [str(f) for f in (plan.get("not_included") or [])]
        if not features:
            errors.append(f"{code}: no marketing bullets")
        excluded = {bullet_key(f) for f in not_included}
        if len(features) > 8:
            errors.append(
                f"{code}: {len(features)} bullets — a card must stay at 8 or fewer"
            )
        if len(features) < 4:
            errors.append(f"{code}: {len(features)} bullets — a paid card needs at least 4")
        norm_features = [bullet_key(f) for f in features]
        if len(set(norm_features)) != len(norm_features):
            errors.append(f"{code}: the same bullet is listed twice")
        for bullet in features:
            if bullet_key(bullet) in excluded:
                errors.append(f"{code}: '{bullet}' is both included and not included")
            low = bullet.lower()
            for needle, kind, key in BULLET_RULES:
                if needle not in low:
                    continue
                if kind == "flag":
                    if not limits.get(key):
                        errors.append(f"{code}: '{bullet}' needs {key} switched on")
                else:
                    cap = int(limits.get(key) or 0)
                    claims_unlimited = "unlimited" in low
                    if not claims_unlimited:
                        at = low.find(needle)
                        words = low[:at].split()
                        claims_unlimited = bool(words) and words[-1] in ("every", "all")
                    if not claims_unlimited:
                        break
                    if key in zero_none:
                        if cap < 50:
                            errors.append(f"{code}: '{bullet}' has no cap but {key} is {cap}")
                    elif cap != UNLIMITED:
                        errors.append(f"{code}: '{bullet}' says unlimited but {key} is {cap}")
                break

        # A crossed-out line must name a capability the plan really lacks.
        for line in not_included:
            low = line.lower()
            for needle, kind, key in BULLET_RULES:
                if needle not in low:
                    continue
                if kind == "flag" and limits.get(key):
                    errors.append(f"{code}: '{line}' contradicts {key} being switched on")
                elif kind == "quota" and key in zero_none and int(limits.get(key) or 0) > 0:
                    errors.append(f"{code}: '{line}' contradicts {key} = {limits.get(key)}")
                break

    entry = next((p for p in plans if str(p["code"]).strip().lower() == entry_code), None)
    if entry is None:
        errors.append(f"entry plan '{entry_code}' is missing from the seed file")
    else:
        if (entry.get("price") or 0) != 0 or entry.get("custom_price"):
            errors.append(f"{entry_code}: the entry plan must be free")
        if not entry.get("is_public", True):
            errors.append(f"{entry_code}: the entry plan must be public")
        if not entry.get("limits", {}).get("theme_editor"):
            errors.append(
                f"{entry_code}: the free tier must keep the design editor — it sells "
                "one theme the client is allowed to customise"
            )
        if int((entry.get("limits") or {}).get("themes_available") or 0) != 1:
            errors.append(f"{entry_code}: the free tier keeps exactly one theme")
        public = [
            p
            for p in plans
            if p.get("is_public", True) and not p.get("custom_price") and p is not entry
        ]
        if public:
            cheapest = min(public, key=lambda p: int(p.get("price") or 0))
            if int(cheapest.get("price") or 0) < 1:
                errors.append(f"{cheapest['code']}: a non-entry public tier cannot be free")
            if int(entry.get("sort_order") or 0) > int(cheapest.get("sort_order") or 0):
                errors.append(f"{entry_code}: must sort before '{cheapest['code']}'")

    featured = [
        str(p["code"]) for p in plans if p.get("is_featured") and p.get("is_public", True)
    ]
    if len(featured) > 1:
        errors.append(f"only one public plan may be featured, found {featured}")

    errors.extend(ladder_errors(plans, quota_keys, feature_keys, zero_none))

    if errors:
        print("pricing catalogue is inconsistent:", file=sys.stderr)
        for error in errors:
            print(f"  {error}", file=sys.stderr)
        print("\nFix db/seed/plans.json, then re-run scripts/sync_plan_catalogue.py.", file=sys.stderr)
        return 1

    print(f"plans OK — {len(plans)} tiers, entry '{entry_code}', {len(quota_keys)} quotas, {len(feature_keys)} flags")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
