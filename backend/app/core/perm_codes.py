"""One place that maps legacy permission flags to `module.action` codes.

The product has two shapes of the same permission:

- **codes** (`fees.collect`) — the contract. Guards, `RolePermission` rows and
  `/auth/me.permission_codes` all speak codes.
- **legacy flags** (`manage_fees`) — the pre-RBAC boolean a handful of modules
  and the old nav still store in `permissions_json`.

Before this module the mapping lived three times (`core.auth`, `core.staff_vocab`
and `api/v1/website.py`) and the copies disagreed: the same `teacher` got
`manage_fees: True` on one code path and `False` on another. Everything derives
from the catalog now — editing a code here changes the guards, the nav and every
role preset at once.
"""

from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

# Legacy flag -> the codes that satisfy it. Order matters only for
# `primary_code()`: the first code is the read-level capability a nav item needs.
LEGACY_PERM_TO_CODES: Dict[str, Tuple[str, ...]] = {
    "manage_students": ("students.read", "students.write"),
    "manage_fees": ("fees.read", "fees.write", "fees.collect"),
    "manage_materials": ("materials.read", "materials.write"),
    "manage_diary": ("diary.read", "diary.write"),
    "manage_attendance": ("attendance.read", "attendance.write"),
    "manage_staff": ("staff.read", "staff.write"),
    "manage_website": ("website.read", "website.request", "website.manage", "website.reviews"),
    "manage_notices": ("notices.read", "notices.write"),
    "manage_inquiries": ("inquiries.read", "inquiries.write"),
    "manage_saas_website": ("platform.websites.manage",),
    "manage_schools": ("platform.tenants.manage",),
    "manage_domains": ("platform.domains.manage",),
    "manage_leads": ("platform.leads.manage",),
    "manage_team": ("platform.team.manage",),
    "manage_db": ("platform.db.manage",),
    "manage_automation": ("platform.automation.manage",),
    "manage_billing": ("platform.billing.manage",),
    "manage_themes": ("platform.themes.manage",),
    "manage_ai_studio": ("platform.ai_studio.manage",),
    "manage_security": ("platform.security.manage",),
}

# A tenant (client dashboard) may hold only these flags.
TENANT_FLAGS: Tuple[str, ...] = (
    "manage_students",
    "manage_fees",
    "manage_materials",
    "manage_diary",
    "manage_attendance",
    "manage_staff",
    "manage_website",
    "manage_notices",
    "manage_inquiries",
)

# A platform team member may hold only these flags.
PLATFORM_FLAGS: Tuple[str, ...] = tuple(
    flag for flag in LEGACY_PERM_TO_CODES if flag not in TENANT_FLAGS
)

# Role labels still stored on old rows that were renamed in the RBAC catalogue.
# Kept per tier: `viewer` is a real tenant role, so it can only mean the platform
# viewer outside the tenant tier. `coordinator` used to be aliased to principal;
# it is a real catalogue role now, so no tenant alias is needed.
TENANT_LABEL_ALIASES: Dict[str, str] = {}
PLATFORM_LABEL_ALIASES: Dict[str, str] = {
    "manager": "platform_manager",
    "editor": "platform_editor",
    "support": "platform_support",
    "viewer": "platform_viewer",
}
ROLE_ALIASES: Dict[str, str] = {**PLATFORM_LABEL_ALIASES, **TENANT_LABEL_ALIASES}

_CODES_FOR_FLAG: Dict[str, Set[str]] = {
    flag: set(codes) for flag, codes in LEGACY_PERM_TO_CODES.items()
}


def codes_from_legacy(perms: Optional[Dict[str, Any]]) -> Set[str]:
    """Flatten a legacy boolean map into the codes it grants."""
    codes: Set[str] = set()
    for flag, enabled in (perms or {}).items():
        if enabled:
            codes.update(_CODES_FOR_FLAG.get(flag, ()))
    return codes


def legacy_from_codes(codes: Iterable[str], flags: Optional[Sequence[str]] = None) -> Dict[str, bool]:
    """Inverse of `codes_from_legacy`: granted codes -> the flags a nav reads."""
    granted = set(codes or ())
    wanted = tuple(flags) if flags is not None else tuple(LEGACY_PERM_TO_CODES)
    return {flag: bool(_CODES_FOR_FLAG.get(flag, set()) & granted) for flag in wanted}


def primary_code(flag_or_code: str) -> str:
    """The code a nav item / API guard should test for one registry row.

    A legacy flag (`manage_fees`) resolves to its read-level code; a value that
    is already a code (`inventory.read`) is returned unchanged.
    """
    key = (flag_or_code or "").strip()
    mapped = LEGACY_PERM_TO_CODES.get(key)
    if mapped:
        return mapped[0]
    return key


def system_roles() -> Dict[str, Tuple[str, List[str]]]:
    """The RBAC catalogue: slug -> (name, codes). Imported lazily (no cycle)."""
    from app.db.auth_seed import SYSTEM_ROLES

    return {slug: (name, list(codes)) for slug, (name, codes) in SYSTEM_ROLES.items()}


def role_codes(slug: str) -> List[str]:
    """Codes of one system role; an exact slug wins, then a legacy alias."""
    key = (slug or "").strip().lower()
    catalogue = system_roles()
    if key in catalogue:
        return list(catalogue[key][1])
    return list(catalogue.get(ROLE_ALIASES.get(key, ""), ("", []))[1])


def catalog_codes() -> Set[str]:
    """Every code in the global catalogue."""
    from app.db.auth_seed import PERMISSION_CATALOG

    return {code for code, _module, _label in PERMISSION_CATALOG}


def platform_codes() -> Set[str]:
    """Codes a platform owner holds by definition (tenant codes excluded)."""
    return {code for code in catalog_codes() if code.startswith("platform.")} | {"audit.read"}


def tenant_codes() -> Set[str]:
    """Codes a tenant role may hold (platform codes excluded)."""
    return {code for code in catalog_codes() if not code.startswith("platform.")}


def role_presets(prefix: str) -> Dict[str, Dict[str, bool]]:
    """legacy flag presets for every system role of one tier.

    `prefix="tenant"` -> SCHOOL_ROLE_PRESETS, `prefix="platform"` ->
    ROLE_PERM_PRESETS. Both are *derived*, so a role can never gain a code in the
    catalogue and keep a stale boolean here.
    """
    if prefix == "tenant":
        flags = TENANT_FLAGS
        aliases = TENANT_LABEL_ALIASES
        matches = lambda slug: not slug.startswith("platform_")  # noqa: E731
    elif prefix == "platform":
        flags = PLATFORM_FLAGS
        aliases = PLATFORM_LABEL_ALIASES
        matches = lambda slug: slug.startswith("platform_")  # noqa: E731
    else:
        raise ValueError(f"unknown role tier: {prefix!r}")

    out: Dict[str, Dict[str, bool]] = {}
    for slug, (_name, codes) in system_roles().items():
        if matches(slug):
            out[slug] = legacy_from_codes(codes, flags)
    # Old rows still carry a pre-rename label; they must resolve like the modern one.
    for legacy, modern in aliases.items():
        if modern in out:
            out[legacy] = dict(out[modern])
    return out


def tenant_role_presets() -> Dict[str, Dict[str, bool]]:
    return role_presets("tenant")


def platform_role_presets() -> Dict[str, Dict[str, bool]]:
    return role_presets("platform")


def tenant_designations() -> List[Dict[str, str]]:
    """Picker rows for the Super Admin Users pane, straight from the catalogue."""
    rows = [{"id": "owner", "label": "Owner"}]
    for slug, (name, _codes) in system_roles().items():
        if slug.startswith("platform_") or slug in TENANT_LABEL_ALIASES:
            continue
        rows.append({"id": slug, "label": name})
    return rows
