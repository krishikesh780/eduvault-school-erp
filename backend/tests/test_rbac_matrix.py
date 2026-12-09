"""RBAC matrix: the codes a role gets, the nav it sees and the guard it hits agree.

Pure unit test (no DB writes, no HTTP): every case is derived from the one
catalogue in `db/auth_seed.py`, so a role that gains a code can never keep a
stale sidebar item or bypass a guard.
"""

from __future__ import annotations

import pytest
from app.core.auth import (
    ROLE_PERM_PRESETS,
    SCHOOL_ROLE_PRESETS,
    legacy_perms_view,
    staff_may,
)
from app.core.perm_codes import (
    LEGACY_PERM_TO_CODES,
    PLATFORM_FLAGS,
    TENANT_FLAGS,
    legacy_from_codes,
    platform_role_presets,
    primary_code,
    tenant_role_presets,
)
from app.db.auth_seed import PERMISSION_CATALOG, SYSTEM_ROLES

CATALOG = {code for code, _module, _label in PERMISSION_CATALOG}
TENANT_ROLES = sorted(slug for slug in SYSTEM_ROLES if not slug.startswith("platform_"))
PLATFORM_ROLES = sorted(slug for slug in SYSTEM_ROLES if slug.startswith("platform_"))


def role_actor(slug: str) -> dict:
    """The dict every guard reads, built the way `school_staff_access` builds it."""
    codes = set(SYSTEM_ROLES[slug][1])
    legacy = legacy_from_codes(codes, TENANT_FLAGS)
    return {
        "kind": "team",
        "role_bound": True,
        "perms": codes,
        "permissions": legacy,
        "roles": [slug],
    }


@pytest.mark.parametrize("slug", sorted(SYSTEM_ROLES))
def test_role_codes_exist_in_catalog(slug):
    unknown = [code for code in SYSTEM_ROLES[slug][1] if code not in CATALOG]
    assert not unknown, f"{slug} grants unknown codes: {unknown}"


def test_tenant_roles_hold_no_platform_code():
    for slug in TENANT_ROLES:
        leaked = [c for c in SYSTEM_ROLES[slug][1] if c.startswith("platform.")]
        assert not leaked, f"{slug} holds platform codes: {leaked}"


def test_platform_roles_hold_no_tenant_code():
    for slug in PLATFORM_ROLES:
        leaked = [c for c in SYSTEM_ROLES[slug][1] if not c.startswith("platform.") and c != "audit.read"]
        assert not leaked, f"{slug} holds tenant codes: {leaked}"


def test_every_catalog_module_has_a_primary_code():
    for flag, codes in LEGACY_PERM_TO_CODES.items():
        assert primary_code(flag) == codes[0]
        assert primary_code(flag) in CATALOG


@pytest.mark.parametrize("slug", TENANT_ROLES)
def test_tenant_preset_is_derived_from_codes(slug):
    expected = legacy_from_codes(SYSTEM_ROLES[slug][1], TENANT_FLAGS)
    assert SCHOOL_ROLE_PRESETS[slug] == expected


@pytest.mark.parametrize("slug", PLATFORM_ROLES)
def test_platform_preset_is_derived_from_codes(slug):
    expected = legacy_from_codes(SYSTEM_ROLES[slug][1], PLATFORM_FLAGS)
    assert ROLE_PERM_PRESETS[slug] == expected


def test_presets_are_the_single_source_view():
    assert tenant_role_presets() == {
        slug: SCHOOL_ROLE_PRESETS[slug] for slug in SCHOOL_ROLE_PRESETS
    }
    assert platform_role_presets() == {
        slug: ROLE_PERM_PRESETS[slug] for slug in ROLE_PERM_PRESETS
    }


@pytest.mark.parametrize("slug", TENANT_ROLES)
@pytest.mark.parametrize("flag", TENANT_FLAGS)
def test_sidebar_flag_matches_api_guard(slug, flag):
    """Hidden UI and 403 must describe the same permission set."""
    actor = role_actor(slug)
    allowed = staff_may(actor, flag)
    assert allowed == SCHOOL_ROLE_PRESETS[slug][flag]


@pytest.mark.parametrize("slug", TENANT_ROLES)
def test_legacy_view_never_widens_a_role(slug):
    actor = role_actor(slug)
    view = legacy_perms_view(actor)
    for flag in TENANT_FLAGS:
        assert bool(view.get(flag)) == SCHOOL_ROLE_PRESETS[slug][flag]


@pytest.mark.parametrize("slug", PLATFORM_ROLES)
@pytest.mark.parametrize("flag", PLATFORM_FLAGS)
def test_platform_flag_matches_role_code(slug, flag):
    codes = set(SYSTEM_ROLES[slug][1])
    expected = bool(set(LEGACY_PERM_TO_CODES[flag]) & codes)
    assert ROLE_PERM_PRESETS[slug][flag] == expected


def test_school_admin_owns_every_tenant_code():
    codes = set(SYSTEM_ROLES["school_admin"][1])
    missing = [code for code in CATALOG if not code.startswith("platform.") and code not in codes]
    assert not missing, f"tenant owner cannot reach: {missing}"


def test_website_presets_come_from_the_same_source():
    from app.api.v1 import website as website_module

    assert website_module.DESIGNATION_PRESETS == tenant_role_presets()
    for slug in SYSTEM_ROLES:
        if not slug.startswith("platform_"):
            assert website_module.CLIENT_DESIGNATIONS[slug] == SYSTEM_ROLES[slug][0]


# --- slice 2: panels, vocab and the retired auth mirror ------------------------


def test_panels_gate_on_catalogue_codes():
    from app.api.v1.panels import PANEL_PERMISSION_FIXES, PANEL_SEED

    for panel in PANEL_SEED:
        code = panel.get("permission") or ""
        if code:
            assert code in CATALOG, f"{panel['key']} gates on {code!r}, not a catalogue code"
            assert not code.startswith("manage_")
    # Every legacy flag a pre-migration row may hold is rewritten to a real code.
    for key, patch in PANEL_PERMISSION_FIXES.items():
        assert patch["permission"] in CATALOG, f"{key} migrates to {patch['permission']!r}"
        assert patch["from"] in LEGACY_PERM_TO_CODES


def test_panel_owner_bypass_holds_every_platform_code():
    from app.api.v1.panels import PANEL_SEED
    from app.core.perm_codes import platform_codes

    panels = {panel["permission"] for panel in PANEL_SEED if panel.get("permission")}
    assert panels <= platform_codes()


def test_coordinator_is_a_real_system_role():
    from app.core.perm_codes import role_codes, tenant_designations

    assert "coordinator" in SYSTEM_ROLES
    assert role_codes("coordinator") == list(SYSTEM_ROLES["coordinator"][1])
    # A role offered in the Users picker must have a card in the Roles grid.
    offered = {row["id"] for row in tenant_designations() if row["id"] != "owner"}
    assert offered <= set(SYSTEM_ROLES)
    assert "coordinator" in offered


@pytest.mark.parametrize("category", ["school"])
def test_school_vocab_role_codes_equal_the_catalogue(category):
    """The card a tenant picks must promise exactly what the guard grants."""
    from app.core.staff_vocab import staff_vocab_for

    vocab = staff_vocab_for(category)
    shared = [role for role in vocab["roles"] if role["key"] in SYSTEM_ROLES]
    assert shared, "no vocab role maps to a system role"
    for role in shared:
        assert set(role["permissions"]) == set(SYSTEM_ROLES[role["key"]][1]), (
            f"vocab {role['key']} drifted from the catalogue"
        )


def test_school_vocab_has_a_card_for_every_tenant_role():
    """An assignable role with no card shows up in the Users pane but nowhere else."""
    from app.core.staff_vocab import staff_vocab_for

    cards = {role["key"] for role in staff_vocab_for("school")["roles"]}
    assert {"principal", "coordinator", "teacher", "accountant", "front_desk", "viewer"} <= cards


@pytest.mark.parametrize("category", ["school", "gym", "clinic", "pharmacy", "coaching", "university"])
def test_vocab_codes_are_all_real(category):
    from app.core.staff_vocab import staff_vocab_for

    vocab = staff_vocab_for(category)
    for role in vocab["roles"]:
        unknown = [code for code in role["permissions"] if code not in CATALOG]
        assert not unknown, f"{category}/{role['key']} grants unknown codes: {unknown}"
        assert set(role["permissions"]) <= set(vocab["codes"])


def test_login_payload_ships_codes_only():
    """The deprecated `permissions` mirror must not reappear on the wire."""
    import inspect

    from app.api.v1 import auth as auth_module

    assert 'payload["permissions"]' not in inspect.getsource(auth_module._payload_from_actor)
    assert '"permissions"' not in inspect.getsource(auth_module._staff_out)
    assert '"permissions"' not in inspect.getsource(auth_module._team_out)

