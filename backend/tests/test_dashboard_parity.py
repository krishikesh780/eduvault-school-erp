"""Dashboard parity: what the shell shows equals what the API allows, per role.

The super-admin console reads `AdminPanel` rows; the client shell reads
`/features/my`. Both must resolve through the same permission codes, so a role
that lacks `fees.read` must not get a Fee Register item — even though the API
would also answer 403 for it.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

_TEST_DB = Path(tempfile.gettempdir()) / "eduvault_ci_dashboards.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_TEST_DB.as_posix()}")
os.environ.setdefault("RUN_DB_SEED", "1")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("SECRET_KEY", "ci-dashboard-parity-secret-key-00000000000")

from app.core.perm_codes import legacy_from_codes  # noqa: E402
from app.db.auth_seed import PERMISSION_CATALOG, SYSTEM_ROLES  # noqa: E402
from app.main import app  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

CATALOG = {code for code, _module, _label in PERMISSION_CATALOG}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login(client, email, password="demo123"):
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _modules(client, headers):
    res = client.get("/api/v1/features/my", headers=headers)
    assert res.status_code == 200, res.text
    return {m["module_key"]: m for m in res.json()["modules"]}


def test_super_admin_panels_resolve_to_known_permissions(client):
    headers = _login(client, "admin@eduvault.in", "admin123")
    res = client.get("/api/v1/admin/panels", headers=headers)
    assert res.status_code == 200, res.text
    items = res.json()["items"]
    assert len(items) >= 8, "the platform console lost its panels"
    for item in items:
        perm = item.get("permission") or ""
        assert not perm or perm in CATALOG, f"panel {item['key']} gates on unknown {perm!r}"
        assert not perm.startswith("manage_"), f"panel {item['key']} still gates on a legacy flag"


def test_super_admin_sidebar_is_grouped_into_two_sections(client):
    """The rail reads top-down: platform surfaces, then client operations.

    Live Site closes it with no header, so the group list must be contiguous —
    a section interrupted by another one would render a duplicate header.
    """
    headers = _login(client, "admin@eduvault.in", "admin123")
    res = client.get("/api/v1/admin/panels", headers=headers)
    assert res.status_code == 200, res.text
    items = res.json()["items"]

    groups = [item.get("group") or "" for item in items]
    assert set(groups) <= {"My Platform", "Client Operations", ""}, groups
    assert items[-1]["key"] == "live_site" and groups[-1] == "", "Live Site must close the rail"
    sections = [g for g in groups if g]
    collapsed = [g for i, g in enumerate(sections) if i == 0 or sections[i - 1] != g]
    assert collapsed == ["My Platform", "Client Operations"], sections
    assert sorted(sections, key=["My Platform", "Client Operations"].index) == sections


def _force_staff(school_email: str, role_id: int, email: str) -> None:
    """Create a staff seat without spending the plan's seat quota.

    Seat limits are a separate (already tested) entitlement; this test is about
    which modules a bound role may see, so it inserts the row the same way the
    staff endpoint would, straight into a throwaway SQLite DB.
    """
    from app.core.auth import hash_password
    from app.db.auth_seed import safe_legacy_uid
    from app.db.database import SessionLocal
    from app.models.auth_models import AuthUser, Role, UserRole
    from app.models.models import School, SchoolStaffMember

    db = SessionLocal()
    try:
        school = db.query(School).filter(School.email == school_email).first()
        assert school is not None, f"demo tenant {school_email} missing"
        # The suite reuses one temp DB across runs, so this seat may already be
        # there: rebind it instead of inserting a duplicate email.
        row = db.query(SchoolStaffMember).filter(SchoolStaffMember.email == email).first()
        if row is None:
            row = SchoolStaffMember(
                school_id=school.id,
                name="Parity Viewer",
                email=email,
                password_hash=hash_password("parity123"),
                role_label="viewer",
                role_id=role_id,
                permissions_json="{}",
                permission_codes_json="[]",
                is_active=True,
            )
            db.add(row)
        else:
            row.school_id = school.id
            row.role_id = role_id
            row.is_active = True
            row.permissions_json = "{}"
            row.permission_codes_json = "[]"
        db.flush()
        user = db.query(AuthUser).filter(AuthUser.email == email).first()
        if user is None:
            user = AuthUser(
                firebase_uid=safe_legacy_uid(db, "staff", row.id),
                email=email,
                school_id=school.id,
                staff_member_id=row.id,
                is_active=True,
            )
            db.add(user)
        else:
            user.school_id = school.id
            user.staff_member_id = row.id
            user.is_active = True
        db.flush()
        role = db.query(Role).filter_by(id=role_id).first()
        if role is not None and not db.query(UserRole).filter_by(user_id=user.id, role_id=role.id).first():
            db.add(UserRole(user_id=user.id, role_id=role.id))
        db.commit()
    finally:
        db.close()


def test_viewer_sees_only_modules_its_codes_allow(client):
    owner_headers = _login(client, "dpia@eduvault.in")
    owner = _modules(client, owner_headers)
    assert {"overview", "website"} <= set(owner), owner.keys()

    roles = client.get("/api/v1/school/roles", headers=owner_headers)
    assert roles.status_code == 200, roles.text
    viewer = next((r for r in roles.json()["items"] if r.get("slug") == "viewer"), None)
    if not viewer:
        pytest.skip("no viewer system role exposed for this category")

    email = "viewer.parity@dpia.example"
    _force_staff("dpia@eduvault.in", viewer["id"], email)

    staff = _modules(client, _login(client, email, "parity123"))
    assert set(staff) <= set(owner), "a staff role sees a module the owner cannot"

    viewer_codes = set(SYSTEM_ROLES["viewer"][1])
    for key, module in staff.items():
        code = module.get("permission_code") or ""
        assert not code or code in viewer_codes, f"viewer sees {key} without {code!r}"


def test_front_desk_has_no_fee_access():
    """Pure catalogue check: the role that runs the desk cannot see money."""
    codes = set(SYSTEM_ROLES["front_desk"][1])
    assert "fees.read" not in codes
    assert legacy_from_codes(codes)["manage_fees"] is False
    assert legacy_from_codes(codes)["manage_students"] is True


# --- slice 2: a platform team member sees only the panels its codes open ------


def _platform_viewer(client):
    """Create (idempotently) and log in a `platform_viewer` team member."""
    admin = _login(client, "admin@eduvault.in", "admin123")
    email = "platform.viewer@eduvault.example"
    res = client.post(
        "/api/v1/website/admin/team",
        headers=admin,
        json={
            "name": "Platform Viewer",
            "email": email,
            "password": "viewer123",
            "role_label": "viewer",
            "role_id": None,
        },
    )
    assert res.status_code in (200, 201, 409), res.text
    # Login auto-links the legacy row into auth_users and binds the platform role.
    return _login(client, email, "viewer123")


def test_platform_viewer_sees_only_its_panel(client):
    headers = _platform_viewer(client)
    res = client.get("/api/v1/admin/panels", headers=headers)
    assert res.status_code == 200, res.text
    keys = {item["key"] for item in res.json()["items"]}
    assert "clients" in keys, "a platform viewer lost the client roster"
    assert not keys & {"billing", "security", "settings", "themes", "ai_studio"}, keys

    # Hidden is cosmetic: the endpoint itself answers 403.
    forbidden = client.get("/api/v1/admin/billing/overview", headers=headers)
    assert forbidden.status_code == 403, forbidden.text


def test_login_and_me_ship_codes_without_the_legacy_mirror(client):
    headers = _login(client, "admin@eduvault.in", "admin123")
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200, me.text
    body = me.json()
    assert body.get("permission_codes"), "the owner lost its code list"
    assert "permissions" not in body, "the deprecated boolean mirror is back on /auth/me"

    login = client.post(
        "/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"}
    )
    assert login.status_code == 200, login.text
    assert "permissions" not in login.json(), "the mirror is back on /auth/login"

