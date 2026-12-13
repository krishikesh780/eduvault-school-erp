"""Control-plane guardrails: DB-backed catalog, panels, access matrix, billing.

Run: python -m pytest backend/tests/test_control_plane.py -q
"""
from app.db.database import engine
from app.main import app
from app.models.models import Base
from fastapi.testclient import TestClient

# Local test databases may predate the registry tables; create-all is additive.
Base.metadata.create_all(bind=engine)


def _admin(client):
    r = client.post("/api/v1/auth/login", json={"email": "admin@eduvault.in", "password": "admin123"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_public_catalog_is_db_backed():
    with TestClient(app) as client:
        r = client.get("/api/v1/public/catalog")
        assert r.status_code == 200
        items = r.json()["items"]
        assert items, "catalog must not be empty"
        row = items[0]
        for key in ("key", "label", "module_keys", "edu"):
            assert key in row
        # school must exist as a row, not as a JS constant
        assert any(i["key"] == "school" for i in items)


def test_admin_panels_registry():
    with TestClient(app) as client:
        h = _admin(client)
        r = client.get("/api/v1/admin/panels", headers=h)
        assert r.status_code == 200
        panels = r.json()["items"]
        keys = {p["key"] for p in panels}
        assert {"my_website", "clients", "billing", "themes", "settings", "live_site"} <= keys
        assert len(panels) >= 9
        # Every internal panel is permission-gated; only the external link is open.
        assert all(p.get("permission") for p in panels if not p.get("external"))


def test_access_matrix_matrix_shape():
    with TestClient(app) as client:
        h = _admin(client)
        clients = client.get("/api/v1/website/admin/all", headers=h)
        assert clients.status_code == 200
        rows = clients.json().get("items") or []
        assert rows, "super admin must see at least one client"
        sid = rows[0]["school"]["id"]
        r = client.get(f"/api/v1/admin/clients/{sid}/access", headers=h)
        assert r.status_code == 200
        body = r.json()
        assert body["client"]["id"] == sid
        matrix = body["matrix"]
        for key in ("plan", "modules", "roles", "staff", "quotas"):
            assert key in matrix, f"missing {key}"
        assert isinstance(matrix["modules"], list)
        assert matrix["plan"].get("limits") is not None


def test_catalog_category_crud_roundtrip():
    with TestClient(app) as client:
        h = _admin(client)
        key = "qa_vertical_tmp"
        client.delete(f"/api/v1/admin/catalog/categories/{key}", headers=h)
        created = client.post(
            "/api/v1/admin/catalog/categories",
            headers=h,
            json={"key": key, "label": "QA Vertical", "module_keys": ["menu", "orders"], "sort_order": 900},
        )
        assert created.status_code == 200, created.text
        listed = client.get("/api/v1/admin/catalog/categories", headers=h).json()["items"]
        assert any(c["key"] == key for c in listed)
        updated = client.put(
            f"/api/v1/admin/catalog/categories/{key}",
            headers=h,
            json={"label": "QA Vertical 2"},
        )
        assert updated.status_code == 200 and updated.json()["label"] == "QA Vertical 2"
        client.delete(f"/api/v1/admin/catalog/categories/{key}", headers=h)
        listed = client.get("/api/v1/admin/catalog/categories", headers=h).json()["items"]
        assert not any(c["key"] == key and c["is_active"] for c in listed)


def test_plan_catalog_comes_from_seed_file():
    from app.core import plans as P

    assert P.DEFAULT_PLANS, "plans.json must load"
    codes = {p["code"] for p in P.DEFAULT_PLANS}
    assert {"starter", "growth", "custom"} <= codes
    assert set(P.DEFAULT_PLAN_LIMITS) == codes


def test_plan_card_is_a_summary_not_a_spec_sheet():
    """The card must not print a limit twice, nor contradict itself."""
    from app.core import plans as P

    for plan in P.DEFAULT_PLANS:
        card = P.plan_card(plan["limits"], plan["features"], plan["not_included"])
        code = plan["code"]
        assert 4 <= len(card["included"]) <= P.PLAN_CARD_MAX_LINES, code
        assert len(card["excluded"]) <= P.PLAN_CARD_MAX_LINES, code
        assert not card["dropped"], f"{code}: {card['dropped']}"
        norm = [line.lower() for line in card["included"]]
        assert len(set(norm)) == len(norm), f"{code}: duplicate bullet"
        assert not set(norm) & {line.lower() for line in card["excluded"]}, code
        assert not card["warnings"], f"{code}: {card['warnings']}"


def test_free_tier_sells_one_editable_theme():
    """Free = any one theme from your industry, and you may design it."""
    from app.core import plans as P

    free = next(p for p in P.DEFAULT_PLANS if p["code"] == "free")
    assert free["limits"]["theme_editor"] is True
    assert free["limits"]["themes_available"] == 1
    card = P.plan_card(free["limits"], free["features"], free["not_included"])
    joined = " ".join(card["included"]).lower()
    assert "theme" in joined and "design editor" in joined
    assert not any("theme editor" in line.lower() or "design /" in line.lower() for line in card["excluded"])


def test_no_hardcoded_vertical_lists_in_ui():
    """Categories must come from the catalog API, not a page-level constant."""
    import pathlib

    root = pathlib.Path(__file__).resolve().parents[2] / "frontend" / "src"
    offenders = []
    for path in root.rglob("*.jsx"):
        text = path.read_text(encoding="utf-8")
        if "from '../lib/siteCategories'" in text or 'from "../lib/siteCategories"' in text:
            offenders.append(str(path.relative_to(root)))
    assert not offenders, f"pages still import the static category list: {offenders}"


def test_billing_seed_is_json_only():
    import pathlib

    src = (pathlib.Path(__file__).resolve().parents[1] / "app" / "core" / "billing.py").read_text(encoding="utf-8")
    seed_block = src.split("def seed_billing_plans", 1)[1].split("\ndef ", 1)[0]
    assert "plans.json" in src
    assert "legacy_prices" not in seed_block
    assert "price_minor =" not in seed_block
