"""Super Admin → Plugins console.

Two jobs, one place:

1. **Prove it works before selling it.** Every client module ("plugin") has a
   manifest contract (`core/plugin_registry.py`). The self-test verifies that
   contract against the *running* app: registry row active, category mapping,
   permission codes, owned tables, mounted routes, plus an optional deep probe
   (missing PDF/QR dependency, etc.). Results are persisted on the module so
   the hub can show "last tested 2 h ago · 5/5".
2. **Test the real UI, then assign.** A per-category sandbox tenant (clearly
   named, audited, excluded from client counts) gives a working login with all
   of that vertical's modules enabled — no production tenant is touched. Once
   the plugin is marked `live`, assignment to real clients is a one-click
   toggle on the same screen.

Everything is gated by the platform permission `manage_schools`; the tenant
boundary is never bypassed — sandbox data stays inside its own tenant.
"""

from __future__ import annotations

import json
import re
import secrets
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.api.v1.catalog import seed_categories
from app.api.v1.features import seed_feature_modules
from app.core.audit import write_audit
from app.core.auth import hash_password, require_admin_perm
from app.core.catalog import BASE_MODULES, catalog_map
from app.core.plugin_registry import (
    PROBES,
    SANDBOX_EMAIL_PREFIX,
    STAGES,
    is_sandbox_school,
    manifest_for,
    plugin_form,
    stage_of,
)
from app.db.database import engine, get_db
from app.models.models import FeatureModule, School, SchoolFeature, SchoolWebsite
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

router = APIRouter(prefix="/plugins", tags=["Plugin Console"])

MANAGE = [Depends(require_admin_perm("manage_schools"))]
SANDBOX_PASSWORD_MIN = 12
# Sandbox rows are created on demand; two console tabs (or React dev
# double-mount) must not insert the same tenant/website twice.
_SANDBOX_LOCK = threading.Lock()


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

def is_sandbox(school: School) -> bool:
    return is_sandbox_school(school)


def _seed(db: Session) -> None:
    seed_feature_modules(db)
    seed_categories(db)


def _categories(db: Session) -> List[Dict[str, Any]]:
    """Active verticals with the module keys each one ships."""
    rows = catalog_map(db)
    out = []
    for key, row in rows.items():
        if not row.get("is_active", True):
            continue
        out.append(
            {
                "key": key,
                "label": row.get("label") or key,
                "emoji": row.get("emoji") or "",
                "module_keys": list(row.get("modules") or []),
                "related_keys": list(row.get("module_keys") or []),
                "module_labels": dict(row.get("module_labels") or {}),
                "module_groups": dict(row.get("module_groups") or {}),
            }
        )
    out.sort(key=lambda r: (r["key"] != "school", r["label"]))
    return out


def _categories_for(module_key: str, categories: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if module_key in BASE_MODULES:
        return list(categories)
    return [c for c in categories if module_key in c["module_keys"]]


def _category_row(categories: List[Dict[str, Any]], category: str) -> Dict[str, Any]:
    key = (category or "").strip().lower()
    row = next((c for c in categories if c["key"] == key), None)
    if not row:
        raise HTTPException(status_code=400, detail="Unknown business category.")
    return row


def _pick_plugin_category(
    module_key: str,
    categories: List[Dict[str, Any]],
    requested: str = "",
) -> Dict[str, Any]:
    cats = _categories_for(module_key, categories)
    if not cats:
        raise HTTPException(status_code=400, detail="This plugin is not shipped in any business category yet.")
    wanted = (requested or "").strip().lower()
    if not wanted:
        return cats[0]
    match = next((c for c in cats if c["key"] == wanted), None)
    if not match:
        raise HTTPException(status_code=400, detail="This plugin is not shipped for that business category.")
    return match


def _sandbox_site_slug(db: Session, school: School, category: str) -> str:
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    return (site.slug if site and site.slug else f"sandbox-{category}")[:90]


def _sandbox_preview_url(db: Session, school: School) -> str:
    """Signed, short-lived link to the sandbox site.

    A sandbox site is never published: it would be reachable by anyone on the
    public domain. The console opens it with a preview token instead.
    """
    from app.api.v1.website import _make_preview_token, _public_site_path

    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if not site or not site.slug:
        return ""
    path = _public_site_path(school.business_category, site.slug)
    return f"{path}?preview_token={_make_preview_token(school.id)}"


def _cfg(module: FeatureModule) -> Dict[str, Any]:
    try:
        data = json.loads(module.config_json or "{}")
        return data if isinstance(data, dict) else {}
    except (TypeError, ValueError):
        return {}


def _set_config(module: FeatureModule, patch: Dict[str, Any]) -> Dict[str, Any]:
    cfg = _cfg(module)
    cfg.update(patch)
    module.config_json = json.dumps(cfg, ensure_ascii=False)
    return cfg


def _enabled_map(db: Session) -> Dict[int, Dict[str, bool]]:
    out: Dict[int, Dict[str, bool]] = {}
    for row in db.query(SchoolFeature).all():
        out.setdefault(row.school_id, {})[row.module_key] = bool(row.is_enabled)
    return out


def _client_rows(db: Session) -> List[School]:
    return (
        db.query(School)
        .filter(School.role != "super_admin")
        .order_by(School.school_name.asc())
        .all()
    )


def _audit_meta(actor: dict) -> Optional[int]:
    member = actor.get("member")
    user = actor.get("user")
    return getattr(user, "id", None) or getattr(member, "id", None)


def _module_or_404(db: Session, module_key: str) -> FeatureModule:
    module = db.query(FeatureModule).filter(FeatureModule.module_key == module_key).first()
    if not module:
        raise HTTPException(status_code=404, detail="Plugin not found in the module registry.")
    return module


# --------------------------------------------------------------------------
# Self-test engine
# --------------------------------------------------------------------------

def _check(name: str, ok: bool, detail: str) -> Dict[str, Any]:
    return {"name": name, "ok": bool(ok), "detail": detail}


def _run_checks(db: Session, module: FeatureModule, app_routes: List[str]) -> Dict[str, Any]:
    started = time.perf_counter()
    manifest = manifest_for(module.module_key) or {}
    checks: List[Dict[str, Any]] = []

    checks.append(
        _check(
            "Registry row",
            bool(module.is_active),
            "Active in the module registry." if module.is_active else "Module is deactivated — clients cannot receive it.",
        )
    )

    category_hits = _categories_for(module.module_key, _categories(db))
    checks.append(
        _check(
            "Shipped in a business category",
            bool(category_hits),
            "Offered by: " + ", ".join(c["label"] for c in category_hits)
            if category_hits
            else "No business category lists this module; clients can still be given it manually.",
        )
    )

    wanted_perms = list(manifest.get("permissions") or [])
    if wanted_perms:
        from app.models.auth_models import Permission

        have = {code for (code,) in db.query(Permission.code).all()}
        missing = [c for c in wanted_perms if c not in have]
        checks.append(
            _check(
                "Permission catalog",
                not missing,
                f"{len(wanted_perms)} code(s) present." if not missing else "Missing: " + ", ".join(missing),
            )
        )

    wanted_tables = list(manifest.get("tables") or [])
    if wanted_tables:
        present = set(inspect(engine).get_table_names())
        missing = [t for t in wanted_tables if t not in present]
        checks.append(
            _check(
                "Database tables",
                not missing,
                f"{len(wanted_tables)} table(s) present." if not missing else "Missing tables: " + ", ".join(missing),
            )
        )

    prefixes = list(manifest.get("api_prefixes") or [])
    if prefixes:
        missing = [p for p in prefixes if not any(r.startswith(p) for r in app_routes)]
        checks.append(
            _check(
                "API routes mounted",
                not missing,
                f"{len(prefixes)} prefix(es) mounted." if not missing else "Not mounted: " + ", ".join(missing),
            )
        )

    probe_name = manifest.get("probe")
    if probe_name and probe_name in PROBES:
        try:
            ok, detail = PROBES[probe_name](db)
        except Exception as exc:  # noqa: BLE001 - a probe must never 500 the console
            ok, detail = False, f"Probe crashed: {exc.__class__.__name__}"
        checks.append(_check("Deep probe", ok, detail))

    passed = sum(1 for c in checks if c["ok"])
    return {
        "status": "ready" if passed == len(checks) else "attention",
        "passed": passed,
        "total": len(checks),
        "duration_ms": round((time.perf_counter() - started) * 1000, 1),
        "checks": checks,
        "tested_at": datetime.now(timezone.utc).isoformat(),
    }


# --------------------------------------------------------------------------
# Sandbox tenant (one per business category)
# --------------------------------------------------------------------------

def _sandbox_email(category: str) -> str:
    return f"{SANDBOX_EMAIL_PREFIX}{category}@eduvault.in"


def _ensure_sandbox(db: Session, category: str, label: str) -> tuple:
    """Get-or-create the test tenant for one vertical. Returns (school, password)."""
    with _SANDBOX_LOCK:
        return _ensure_sandbox_locked(db, category, label)


def _ensure_sandbox_locked(db: Session, category: str, label: str) -> tuple:
    email = _sandbox_email(category)
    school = db.query(School).filter(School.email == email).first()
    password = secrets.token_urlsafe(12)[:SANDBOX_PASSWORD_MIN]
    if school is None:
        school = School(
            school_name=f"Plugin Sandbox — {label}",
            principal_name="Platform QA",
            email=email,
            password_hash=hash_password(password),
            business_category=category,
            role="school",
            status="active",
            is_active=True,
            review_note="Sandbox tenant for the Super Admin Plugins console. Not a real client.",
        )
        db.add(school)
        db.flush()
    else:
        # A fresh credential every time the console asks, so a leaked old link
        # cannot be replayed against the sandbox.
        school.password_hash = hash_password(password)
        school.status = "active"
        school.is_active = True
        school.business_category = category

    slug = f"sandbox-{category}"[:90]
    site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
    if site is None:
        clash = db.query(SchoolWebsite).filter(SchoolWebsite.slug == slug).first()
        if clash:
            slug = f"{slug}-{school.id}"
        db.add(
            SchoolWebsite(
                school_id=school.id,
                slug=slug,
                brand_name=f"{label} Sandbox",
                theme_color="royal",
            )
        )
    db.commit()
    db.refresh(school)

    # Same entry plan as any real tenant, so the sandbox previews the product a
    # free client actually gets. Never fatal: the console must still open.
    try:
        from app.core import plans as _plans

        _plans.ensure_entry_plan(db, school.id)
    except Exception:  # noqa: BLE001 - sandbox provisioning is best-effort
        db.rollback()
    return school, password


def _enable_all(db: Session, school: School, keys: List[str], catalog_keys: List[str]) -> None:
    """Turn on exactly the vertical's modules for the sandbox (nothing global)."""
    wanted = {k for k in keys} | set(catalog_keys)
    valid = {m.module_key for m in db.query(FeatureModule).all()}
    existing = {
        r.module_key: r
        for r in db.query(SchoolFeature).filter(SchoolFeature.school_id == school.id).all()
    }
    for key in valid:
        on = key in wanted
        row = existing.get(key)
        if row:
            row.is_enabled = on
        else:
            db.add(SchoolFeature(school_id=school.id, module_key=key, is_enabled=on))
    db.commit()


# --------------------------------------------------------------------------
# Schemas
# --------------------------------------------------------------------------

class StageIn(BaseModel):
    stage: str


class AssignIn(BaseModel):
    school_ids: List[int] = []
    enabled: bool = True
    # Assigning before the self-test passes is allowed but must be deliberate.
    acknowledge_untested: bool = False


# --------------------------------------------------------------------------
# Endpoints
# --------------------------------------------------------------------------

@router.get("/admin/registry", dependencies=MANAGE)
def plugin_registry(category: str = "", q: str = "", db: Session = Depends(get_db)):
    """Hub list: every plugin with categories, stage, last test and adoption."""
    _seed(db)
    categories = _categories(db)
    enabled = _enabled_map(db)
    clients = [c for c in _client_rows(db) if not is_sandbox(c)]
    modules = db.query(FeatureModule).order_by(FeatureModule.sort_order, FeatureModule.id).all()

    term = (q or "").strip().lower()
    wanted_category = (category or "").strip().lower()
    all_items: List[Dict[str, Any]] = []
    for module in modules:
        manifest = manifest_for(module.module_key) or {}
        cats = _categories_for(module.module_key, categories)
        cfg = _cfg(module)
        last_test = cfg.get("last_test") if isinstance(cfg.get("last_test"), dict) else None
        selected = next((c for c in cats if c["key"] == wanted_category), None) if wanted_category else None
        primary = selected or (cats[0] if cats else None)
        label = (primary or {}).get("module_labels", {}).get(module.module_key) or module.label
        group = (primary or {}).get("module_groups", {}).get(module.module_key) or module.group_label
        enabled_count = sum(
            1
            for c in clients
            if enabled.get(c.id, {}).get(module.module_key, bool(module.default_enabled))
        )
        sandbox_cat = selected or (cats[0] if cats else None)
        sandbox = (
            db.query(School).filter(School.email == _sandbox_email(sandbox_cat["key"])).first()
            if sandbox_cat
            else None
        )
        all_items.append(
            {
                "module_key": module.module_key,
                "label": label,
                "label_global": module.label,
                "group_label": group,
                "icon": module.icon or "LayoutGrid",
                "path": module.path or "",
                "permission": module.permission or "",
                "description": module.description or "",
                "summary": manifest.get("summary") or module.description or "",
                "is_active": bool(module.is_active),
                "is_core": bool(module.is_core),
                "is_parent": module.module_key in BASE_MODULES,
                "default_enabled": bool(module.default_enabled),
                "stage": stage_of(module.module_key, bool(module.is_core), cfg),
                "has_manifest": bool(manifest),
                "has_form": plugin_form(module.module_key) is not None,
                "categories": [{"key": c["key"], "label": c["label"], "emoji": c["emoji"]} for c in cats],
                "clients_enabled": enabled_count,
                "clients_total": len(clients),
                "last_test": last_test,
                "sandbox": {
                    "school_id": sandbox.id,
                    "email": sandbox.email,
                    "exists": True,
                }
                if sandbox
                else None,
            }
        )

    items = [
        item
        for item in all_items
        if (not wanted_category or wanted_category in {c["key"] for c in item["categories"]})
        and (
            not term
            or any(
                term in str(v or "").lower()
                for v in (item["label"], item["label_global"], item["module_key"], item["summary"])
            )
        )
    ]

    # The rail is always the full picture: every vertical with its module list,
    # independent of the active filter, so the counts never look like they shrink.
    category_meta = []
    for c in categories:
        members = [
            {
                "module_key": i["module_key"],
                "label": (c.get("module_labels") or {}).get(i["module_key"]) or i["label_global"] or i["label"],
                "has_form": i["has_form"],
            }
            for i in all_items
            if c["key"] in {x["key"] for x in i["categories"]}
        ]
        category_meta.append(
            {
                **{k: c[k] for k in ("key", "label", "emoji")},
                "count": len(members),
                "modules": members,
            }
        )

    return {
        "items": items,
        "categories": category_meta,
        "total": len(all_items),
        "stages": list(STAGES),
    }


@router.get("/admin/registry/{module_key}", dependencies=MANAGE)
def plugin_detail(module_key: str, category: str = "", db: Session = Depends(get_db)):
    _seed(db)
    module = _module_or_404(db, module_key)
    manifest = manifest_for(module_key) or {}
    categories = _categories(db)
    cats = _categories_for(module_key, categories)
    primary = _pick_plugin_category(module_key, categories, category) if cats else None
    cfg = _cfg(module)
    clients = [c for c in _client_rows(db) if not is_sandbox(c)]
    enabled = _enabled_map(db)
    cat_keys = {c["key"] for c in cats}

    rows = []
    for client in clients:
        client_cats = {c["key"] for c in categories if c["key"] == (client.business_category or "school")}
        rows.append(
            {
                "id": client.id,
                "name": client.school_name,
                "category": client.business_category or "school",
                "status": client.status or "active",
                "is_active": bool(client.is_active),
                "category_match": bool(client_cats & cat_keys) if cat_keys else True,
                "enabled": enabled.get(client.id, {}).get(module_key, bool(module.default_enabled)),
            }
        )
    rows.sort(key=lambda r: (not r["category_match"], r["name"].lower()))

    sandbox = (
        db.query(School).filter(School.email == _sandbox_email(primary["key"])).first() if primary else None
    )
    label_source = primary or (cats[0] if cats else None)
    return {
        "plugin": {
            "module_key": module.module_key,
            "label": (label_source["module_labels"].get(module_key) if label_source else "") or module.label,
            "label_global": module.label,
            "description": module.description or "",
            "summary": manifest.get("summary") or module.description or "",
            "title": manifest.get("title") or module.label,
            "icon": module.icon or "LayoutGrid",
            "path": module.path or "",
            "page": manifest.get("page") or module.path or "",
            "permission": module.permission or "",
            "is_active": bool(module.is_active),
            "is_core": bool(module.is_core),
            "default_enabled": bool(module.default_enabled),
            "stage": stage_of(module_key, bool(module.is_core), cfg),
            "manifest": {
                "tables": list(manifest.get("tables") or []),
                "permissions": list(manifest.get("permissions") or []),
                "api_prefixes": list(manifest.get("api_prefixes") or []),
                "probe": manifest.get("probe") or "",
            },
            "has_manifest": bool(manifest),
            "has_form": plugin_form(module_key) is not None,
            "form": plugin_form(module_key),
            "last_test": cfg.get("last_test") if isinstance(cfg.get("last_test"), dict) else None,
        },
        "categories": [{"key": c["key"], "label": c["label"], "emoji": c["emoji"]} for c in cats],
        "clients": rows,
        "stages": list(STAGES),
        "sandbox": (
            {
                "school_id": sandbox.id,
                "name": sandbox.school_name,
                "email": sandbox.email,
                "category": sandbox.business_category,
                "website_slug": _sandbox_site_slug(db, sandbox, sandbox.business_category or ""),
                "exists": True,
            }
            if sandbox
            else None
        ),
        "active_category": primary["key"] if primary else "",
    }


@router.post("/admin/registry/{module_key}/test", dependencies=MANAGE)
def run_plugin_test(
    module_key: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    module = _module_or_404(db, module_key)
    app_routes = sorted({getattr(r, "path", "") or "" for r in request.app.routes})
    result = _run_checks(db, module, app_routes)
    cfg = _set_config(module, {"last_test": result})
    db.commit()
    write_audit(
        db,
        "plugin.test.run",
        actor_user_id=_audit_meta(actor),
        target=module_key,
        meta={"status": result["status"], "passed": result["passed"], "total": result["total"]},
    )
    return {"result": result, "stage": stage_of(module_key, bool(module.is_core), cfg)}


@router.put("/admin/registry/{module_key}/stage", dependencies=MANAGE)
def set_plugin_stage(
    module_key: str,
    body: StageIn,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    stage = (body.stage or "").strip().lower()
    if stage not in STAGES:
        raise HTTPException(status_code=400, detail=f"Stage must be one of: {', '.join(STAGES)}.")
    module = _module_or_404(db, module_key)
    _set_config(module, {"plugin_stage": stage})
    db.commit()
    write_audit(db, "plugin.stage.set", actor_user_id=_audit_meta(actor), target=module_key, meta={"stage": stage})
    return {"module_key": module_key, "stage": stage, "stage_note": _STAGE_NOTE[stage]}


_STAGE_NOTE = {
    "draft": "Hidden from assignment: still being built.",
    "testing": "Assignable after review; the console warns before handing it to clients.",
    "live": "Approved for clients — shown in the category matrix and assignable without a warning.",
}


def _preview_token_payload(
    db: Session,
    school: School,
    primary: Dict[str, Any],
    issued: Dict[str, Any],
    module_key: str,
    tenant_path: str,
    form: Any = None,
) -> Dict[str, Any]:
    slug = _sandbox_site_slug(db, school, primary["key"])
    return {
        **issued,
        "category": primary["key"],
        "category_label": primary["label"],
        "school_name": school.school_name,
        "module_key": module_key,
        "module_path": tenant_path,
        "tenant_path": tenant_path,
        "website_slug": slug,
        "public_path": f"/school/{slug}",
        "preview_url": _sandbox_preview_url(db, school),
        "form": form,
        "notice": "Preview token is scoped to this sandbox tenant only; writes never reach a real client.",
    }


@router.post("/admin/registry/{module_key}/sandbox", dependencies=MANAGE)
def open_plugin_sandbox(
    module_key: str,
    request: Request,
    category: str = "",
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Test tenant for this plugin's chosen category, with its modules enabled."""
    module = _module_or_404(db, module_key)
    categories = _categories(db)
    primary = _pick_plugin_category(module_key, categories, category)
    school, password = _ensure_sandbox(db, primary["key"], primary["label"])
    _enable_all(db, school, [module_key], primary["module_keys"])
    write_audit(
        db,
        "plugin.sandbox.open",
        actor_user_id=_audit_meta(actor),
        school_id=school.id,
        target=module_key,
        meta={"category": primary["key"]},
    )
    base = str(getattr(request.base_url, "replace", lambda *a: "")() or "").rstrip("/")
    slug = _sandbox_site_slug(db, school, primary["key"])
    return {
        "sandbox": {
            "school_id": school.id,
            "name": school.school_name,
            "email": school.email,
            "password": password,
            "category": primary["key"],
            "category_label": primary["label"],
            "login_url": "/login",
            "module_path": manifest_for(module_key).get("page") or module.path or "",
            "website_slug": slug,
            "public_path": f"/school/{slug}",
            "preview_url": _sandbox_preview_url(db, school),
        },
        "notice": "Sandbox credentials are shown once. Opening the sandbox again rotates the password.",
        "base_url": base,
    }


@router.post("/admin/registry/{module_key}/sandbox/token", dependencies=MANAGE)
def sandbox_preview_token(
    module_key: str,
    request: Request,
    category: str = "",
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Short-lived tenant token for the sandbox, so the console can exercise the
    real API and form instead of a mock. Refuses anything but a sandbox tenant."""
    from app.api.v1.auth import issue_sandbox_token

    module = _module_or_404(db, module_key)
    categories = _categories(db)
    primary = _pick_plugin_category(module_key, categories, category)
    school, _password = _ensure_sandbox(db, primary["key"], primary["label"])
    _enable_all(db, school, [module_key], primary["module_keys"])
    issued = issue_sandbox_token(db, school, request)
    write_audit(
        db,
        "plugin.sandbox.token",
        actor_user_id=_audit_meta(actor),
        school_id=school.id,
        target=module_key,
        meta={"category": primary["key"], "expires_in": issued["expires_in"]},
    )
    form = plugin_form(module_key)
    tenant_path = (manifest_for(module_key) or {}).get("page") or module.path or ""
    if not tenant_path:
        tenant_path = f"/module/{module_key}"
    return _preview_token_payload(db, school, primary, issued, module_key, tenant_path, form)


@router.post("/admin/sandbox/{category}/token", dependencies=MANAGE)
def vertical_sandbox_token(
    category: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Open the whole vertical: sandbox tenant with exactly that category's modules."""
    from app.api.v1.auth import issue_sandbox_token

    _seed(db)
    categories = _categories(db)
    primary = _category_row(categories, category)
    school, _password = _ensure_sandbox(db, primary["key"], primary["label"])
    _enable_all(db, school, [], primary["module_keys"])
    issued = issue_sandbox_token(db, school, request)
    write_audit(
        db,
        "plugin.sandbox.token",
        actor_user_id=_audit_meta(actor),
        school_id=school.id,
        target=primary["key"],
        meta={"category": primary["key"], "vertical": True, "expires_in": issued["expires_in"]},
    )
    return _preview_token_payload(db, school, primary, issued, "overview", "/dashboard")


@router.get("/admin/sandbox/{category}/site-preview", dependencies=MANAGE)
def vertical_sandbox_site_preview(category: str, db: Session = Depends(get_db)):
    """Super Admin link to a vertical's sandbox website (the site stays unpublished)."""
    primary = _category_row(_categories(db), category)
    school = db.query(School).filter(School.email == _sandbox_email(primary["key"])).first()
    url = _sandbox_preview_url(db, school) if school is not None and is_sandbox_school(school) else ""
    if not url:
        raise HTTPException(status_code=404, detail="Open this vertical's sandbox first.")
    return {"preview_url": url, "category": primary["key"]}


# Tables that define the sandbox tenant itself (site, theme, catalog setup).
# Wiping them would break the preview rather than just clearing QA rows.
RESET_KEEP_TABLES = {
    "school_websites",
    "website_themes",
    "pharmacy_catalog_settings",
    "pharmacy_catalog_publications",
    "fee_configurations",
    "fee_reminder_settings",
}

_SAFE_TABLE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")


def _reset_tables_for(module_key: str, cats: List[dict]) -> List[str]:
    """Whitelisted data tables for one vertical, in delete order.

    Names come only from our own manifests and are re-validated against a strict
    identifier pattern, so nothing user-supplied can ever reach the SQL text.
    """
    wanted: List[str] = []
    for cat in cats or []:
        for key in cat.get("module_keys") or []:
            for table in (manifest_for(key) or {}).get("tables") or []:
                if table in RESET_KEEP_TABLES:
                    continue
                if not _SAFE_TABLE.match(table):
                    continue
                if table not in wanted:
                    wanted.append(table)
    # Also include this module itself even if its category list is incomplete.
    for table in (manifest_for(module_key) or {}).get("tables") or []:
        if table not in RESET_KEEP_TABLES and _SAFE_TABLE.match(table) and table not in wanted:
            wanted.insert(0, table)
    return wanted


@router.post("/admin/registry/{module_key}/sandbox/reset", dependencies=MANAGE)
def sandbox_reset_data(
    module_key: str,
    category: str = "",
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Clear the QA rows this vertical created, and nothing else.

    Only the sandbox tenant of that category is touched, only whitelisted
    manifest tables are used, and     every delete is tenant-scoped by school_id.
    """
    _module_or_404(db, module_key)
    categories = _categories(db)
    cats = _categories_for(module_key, categories)
    primary = _pick_plugin_category(module_key, categories, category)
    school = db.query(School).filter(School.email == _sandbox_email(primary["key"])).first()
    if school is None or not is_sandbox_school(school):
        return {"deleted": 0, "tables": [], "school_id": None, "message": "No sandbox data yet."}

    tables = _reset_tables_for(module_key, [primary] if (category or "").strip() else cats)
    inspector = inspect(engine)
    deleted_total = 0
    cleared: List[Dict[str, Any]] = []
    try:
        for table in reversed(tables):
            columns = {c["name"] for c in inspector.get_columns(table)}
            if "school_id" not in columns:
                continue
            count = db.execute(
                text(f"SELECT COUNT(*) FROM {table} WHERE school_id = :sid"), {"sid": school.id}
            ).scalar() or 0
            if not count:
                continue
            db.execute(text(f"DELETE FROM {table} WHERE school_id = :sid"), {"sid": school.id})
            deleted_total += int(count)
            cleared.append({"table": table, "deleted": int(count)})
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Some rows are still referenced by another module ({exc.orig}). Disable it and retry.",
        )

    write_audit(
        db,
        "plugin.sandbox.reset",
        actor_user_id=_audit_meta(actor),
        school_id=school.id,
        target=module_key,
        meta={"category": primary["key"], "deleted": deleted_total, "tables": [c["table"] for c in cleared]},
    )
    return {
        "deleted": deleted_total,
        "tables": cleared,
        "school_id": school.id,
        "message": (
            f"Cleared {deleted_total} QA row(s) from the {primary['label']} sandbox."
            if deleted_total
            else "Sandbox already clean."
        ),
    }


@router.post("/admin/registry/{module_key}/assign", dependencies=MANAGE)
def assign_plugin(
    module_key: str,
    body: AssignIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: dict = Depends(require_admin_perm("manage_schools")),
):
    """Toggle one plugin for selected clients (audited, tenant rows only)."""
    module = _module_or_404(db, module_key)
    if not module.is_active:
        raise HTTPException(status_code=400, detail="Activate the module in the registry before assigning it.")
    if not body.school_ids:
        raise HTTPException(status_code=400, detail="Select at least one client.")

    cfg = _cfg(module)
    stage = stage_of(module_key, bool(module.is_core), cfg)
    if stage == "draft" and not body.acknowledge_untested:
        raise HTTPException(status_code=400, detail="This plugin is still a draft. Run its self-test and move it to testing/live first.")

    schools = (
        db.query(School)
        .filter(School.id.in_(body.school_ids), School.role != "super_admin")
        .all()
    )
    if not schools:
        raise HTTPException(status_code=404, detail="No matching clients.")
    found = {s.id for s in schools}
    missing = sorted(set(body.school_ids) - found)

    existing = {
        r.school_id: r
        for r in db.query(SchoolFeature)
        .filter(SchoolFeature.module_key == module_key, SchoolFeature.school_id.in_(found))
        .all()
    }
    changed = []
    for school in schools:
        row = existing.get(school.id)
        if row:
            if bool(row.is_enabled) != bool(body.enabled):
                row.is_enabled = bool(body.enabled)
                changed.append(school.id)
        else:
            db.add(SchoolFeature(school_id=school.id, module_key=module_key, is_enabled=bool(body.enabled)))
            changed.append(school.id)
    db.commit()

    write_audit(
        db,
        "plugin.assign",
        actor_user_id=_audit_meta(actor),
        target=module_key,
        meta={
            "enabled": bool(body.enabled),
            "school_ids": sorted(found),
            "changed": len(changed),
            "stage": stage,
            "ip": (request.client.host if request.client else ""),
        },
    )
    return {
        "module_key": module_key,
        "enabled": bool(body.enabled),
        "assigned": len(found),
        "changed": len(changed),
        "missing": missing,
        "message": f"{module.label} {'enabled' if body.enabled else 'disabled'} for {len(found)} client(s).",
    }


@router.get("/admin/registry/{module_key}/audit", dependencies=MANAGE)
def plugin_audit(
    module_key: str,
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """Recent platform actions on this plugin (test / stage / assign / sandbox)."""
    from app.models.auth_models import AuditLog

    rows = (
        db.query(AuditLog)
        .filter(AuditLog.action.like("plugin.%"), AuditLog.target == module_key)
        .order_by(AuditLog.id.desc())
        .limit(limit)
        .all()
    )
    return {
        "items": [
            {
                "id": r.id,
                "action": r.action,
                "meta": json.loads(r.meta_json or "{}") if r.meta_json else {},
                "at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


__all__ = ["router", "is_sandbox"]
