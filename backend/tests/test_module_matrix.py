"""Module entitlement matrix: every category × plan resolves to real modules.

No writes: it only reads the catalogue and drives the pure resolver, plus one
signed-in `/features/my` call per demo tenant to prove the registry row, the
category bundle and the plan entitlement agree at runtime.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_modules.db"
if not _TEST_DB.exists():
    _TEST_DB.touch()

os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-module-matrix-secret-key-000000000000")

from app.core import plans as P  # noqa: E402
from app.core.catalog import BASE_MODULES, CATEGORIES  # noqa: E402
from app.core.plugin_registry import PLUGIN_MANIFESTS  # noqa: E402
from app.db.auth_seed import PERMISSION_CATALOG  # noqa: E402

CATEGORY_KEYS = [c["key"] for c in CATEGORIES]
CODES = {code for code, _m, _l in PERMISSION_CATALOG}


class _Plan:
    """Minimal stand-in for a Plan row (no DB needed)."""

    def __init__(self, modules_json: str = ""):
        self.modules_json = modules_json


@pytest.mark.parametrize("category", CATEGORY_KEYS)
def test_category_bundle_uses_known_modules(category):
    row = next(c for c in CATEGORIES if c["key"] == category)
    for key in list(BASE_MODULES) + list(row.get("modules") or []):
        assert key in PLUGIN_MANIFESTS, f"{category} bundles {key!r} with no plugin contract"


@pytest.mark.parametrize("category", CATEGORY_KEYS)
@pytest.mark.parametrize("plan_code", ["free", "starter", "growth", "enterprise"])
def test_plan_modules_resolve_for_every_category(category, plan_code):
    keys = P.plan_modules_for_category(_Plan(""), category)
    assert keys, f"{plan_code}/{category} grants no modules at all"
    unknown = [k for k in keys if k not in PLUGIN_MANIFESTS]
    assert not unknown, f"{plan_code}/{category} grants unknown modules {unknown}"
    for floor in P.MINIMUM_PLAN_MODULES:
        assert floor in keys, f"{plan_code}/{category} lost the platform floor {floor!r}"


@pytest.mark.parametrize("module_key", sorted(PLUGIN_MANIFESTS))
def test_manifest_permissions_are_catalogued(module_key):
    unknown = [c for c in PLUGIN_MANIFESTS[module_key].get("permissions") or [] if c not in CODES]
    assert not unknown, f"{module_key} declares unknown codes {unknown}"


@pytest.mark.parametrize("module_key", sorted(P.MODULE_REQUIRES))
def test_required_feature_flags_exist(module_key):
    assert P.MODULE_REQUIRES[module_key] in P.FEATURE_FIELDS


def test_feature_gated_module_is_dropped_without_its_flag():
    """A module behind a capability flag must disappear when the flag is off."""
    gated = next((m for m in P.MODULE_REQUIRES if m in P.plan_modules_for_category(_Plan(""), "school")), None)
    if gated is None:
        pytest.skip("no capability-gated module is part of the school bundle")
    flag = P.MODULE_REQUIRES[gated]
    with_flag = P.plan_modules_for_category(_Plan(""), "school", limits={flag: True})
    without = P.plan_modules_for_category(_Plan(""), "school", limits={flag: False})
    assert gated in with_flag
    assert gated not in without


def test_staff_parent_module_is_seeded_and_healed():
    """Live DBs must pick up Staff & Roles and the aligned parent labels."""
    from app.main import app
    from fastapi.testclient import TestClient

    assert "staff" in BASE_MODULES
    assert "staff" in PLUGIN_MANIFESTS
    with TestClient(app) as client:
        login = client.post(
            "/api/v1/auth/login",
            json={"email": "admin@eduvault.in", "password": "admin123"},
        )
        assert login.status_code == 200, login.text
        auth = {"Authorization": f"Bearer {login.json()['access_token']}"}
        res = client.get("/api/v1/features/admin/modules", headers=auth)
        assert res.status_code == 200, res.text
        by_key = {row["module_key"]: row for row in res.json()["modules"]}
        assert "staff" in by_key, "staff module missing after seed/heal"
        assert by_key["staff"]["label"] == "Staff & Roles"
        assert by_key["website"]["label"] == "My Website"
        assert by_key["notices"]["label"] == "Announcement / Update"
        assert by_key["inquiries"]["label"] == "Lead / Enquiry"
        assert "live notices" not in (by_key["students"]["description"] or "").lower()


def test_plan_modules_cannot_leak_across_categories():
    leaked = P.plan_modules_for_category(
        _Plan('{"all":["overview","website","notices","staff","fees","inventory","attendance"]}'),
        "tax",
    )
    assert "fees" not in leaked
    assert "inventory" not in leaked
    assert "attendance" not in leaked
    pharmacy = P.plan_modules_for_category(
        _Plan('{"all":["overview","website","staff","inventory","attendance","fees"]}'),
        "pharmacy",
    )
    assert "inventory" in pharmacy
    assert "attendance" not in pharmacy
    marketing = P.plan_modules_for_category(_Plan(""), "digital_marketing")
    assert "admissions" not in marketing
    assert "inventory" not in marketing


@pytest.mark.parametrize(
    "email",
    ["dpia@eduvault.in", "xaviers@eduvault.in", "greenwood@eduvault.in"],
)
def test_tenant_sidebar_only_lists_testable_modules(email):
    from app.main import app
    from fastapi.testclient import TestClient

    with TestClient(app) as client:
        login = client.post("/api/v1/auth/login", json={"email": email, "password": "demo123"})
        assert login.status_code == 200, login.text
        auth = {"Authorization": f"Bearer {login.json()['access_token']}"}
        res = client.get("/api/v1/features/my", headers=auth)
        assert res.status_code == 200, res.text
        for module in res.json()["modules"]:
            key = module["module_key"]
            assert key in PLUGIN_MANIFESTS, f"{email} sees {key!r} with no plugin contract"
            code = module.get("permission_code") or ""
            if code:
                assert code in CODES, f"{key} gates on unknown code {code!r}"
