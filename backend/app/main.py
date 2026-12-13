import logging
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1 import (
    academics,
    access,
    admissions,
    auth,
    automation,
    automation_admin,
    billing,
    campaigns,
    catalog,
    entitlements,
    features,
    materials,
    media,
    notices,
    panels,
    pharmacy,
    platform_security,
    plugins,
    school_team,
    students,
    website,
)
from app.core.config import get_settings, uploads_root
from app.db.database import SessionLocal, init_db

cfg = get_settings()
log = logging.getLogger("eduvault.boot")

# Slim images often lack these types, which makes Starlette serve webp as
# text/plain and some browsers refuse to render it.
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    # Guarantee a strong, rotatable signing key exists before the first login.
    # Never fatal: the Security page reports anything that could not be set up.
    try:
        from app.core.secrets_store import ensure_bootstrap

        ensure_bootstrap()
    except Exception:  # noqa: BLE001
        pass
    # Tenants created before plans were seeded have no subscription row, which made
    # every plan-gated action (AI builds first) fail with "No plan assigned" while
    # the UI still advertised a quota. Backfill the entry plan once, never twice.
    try:
        from app.core import plans as _plans
        from app.db.database import SessionLocal
        from app.models.models import ClientSubscription, School

        _bdb = SessionLocal()
        try:
            subscribed = {
                row[0]
                for row in _bdb.query(ClientSubscription.school_id).all()
            }
            pending = [
                s.id
                for s in _bdb.query(School.id)
                .filter(School.role == "school")
                .all()
                if s.id not in subscribed
            ]
            fixed = 0
            for sid in pending:
                try:
                    if _plans.ensure_entry_plan(_bdb, sid).get("created"):
                        fixed += 1
                except Exception:  # noqa: BLE001 - one bad tenant must not stop the rest
                    _bdb.rollback()
            if fixed:
                log.info("starter plan backfilled for %s tenant(s)", fixed)
        finally:
            _bdb.close()
    except Exception:  # noqa: BLE001 - billing setup must never block boot
        pass
    # Scheduled automation and lead drips actually fire from here; without the
    # loop a saved schedule would only ever run via the manual "Run now" button.
    try:
        from app.core.jobs import start_scheduler

        start_scheduler()
    except Exception:  # noqa: BLE001 - a scheduler hiccup must not block boot
        pass
    yield


app = FastAPI(title=cfg.APP_NAME, lifespan=lifespan)

_is_prod = str(getattr(cfg, "ENVIRONMENT", "development")).lower() == "production"
_public_origin = (cfg.PUBLIC_APP_URL or "").rstrip("/")
_cors_origins = {_public_origin} if _public_origin else set()
# Dev-only origins. Shipping these to production would let a page served from
# the operator's own localhost call the API with credentials, so they are gated
# on the environment flag the Cloud Run deploy already sets.
if not _is_prod:
    _cors_origins |= {
        "http://localhost:5176",
        "http://127.0.0.1:5176",
        "http://localhost:8020",
        "http://127.0.0.1:8020",
    }
else:
    # `PUBLIC_APP_URL` still carries the dev default when the deploy forgets to
    # override it; never let that become a production allow-list entry.
    _cors_origins = {
        o
        for o in _cors_origins
        if "localhost" not in o and "127.0.0.1" not in o and "0.0.0.0" not in o
    }
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in _cors_origins if o],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if getattr(cfg, "GCS_BUCKET", ""):

    @app.get("/uploads/{rel_path:path}", include_in_schema=False)
    def uploads_from_gcs(rel_path: str):
        from fastapi import Response
        from fastapi.responses import JSONResponse, RedirectResponse

        from app.core import storage

        rel = rel_path.lstrip("/")
        # Redirect to the CDN/GCS edge so the container never ships image bytes.
        # Any storage hiccup falls through to the streaming path below.
        try:
            if storage.object_exists(rel):
                target = storage.public_url(rel)
                if target.startswith("http"):
                    return RedirectResponse(
                        url=target,
                        status_code=301,
                        headers={"Cache-Control": "public, max-age=31536000"},
                    )
        except Exception:
            pass
        data = storage.read_bytes(rel)
        if data is not None:
            suffix = rel.rsplit(".", 1)[-1].lower()
            media = {
                "webp": "image/webp",
                "png": "image/png",
                "jpg": "image/jpeg",
                "jpeg": "image/jpeg",
                "svg": "image/svg+xml",
                "gif": "image/gif",
                "pdf": "application/pdf",
                "doc": "application/msword",
                "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "xls": "application/vnd.ms-excel",
                "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "ppt": "application/vnd.ms-powerpoint",
                "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                "txt": "text/plain",
            }.get(suffix, "application/octet-stream")
            return Response(content=data, media_type=media, headers={"Cache-Control": "public, max-age=31536000"})
        # Study materials are written to container-local disk, so serve those
        # directly instead of sending the browser to a missing bucket object.
        local_file = storage.local_path(rel)
        if local_file.is_file():
            return FileResponse(local_file, headers={"Cache-Control": "public, max-age=3600"})
        # Never break a page over a missing upload: website/gallery images fall
        # back to the bundled campus photo instead of a hard 404.
        if rel.lower().startswith(("website_images/", "gallery_photos/")):
            return RedirectResponse(
                url="/images/hero-campus.jpg",
                status_code=302,
                headers={"Cache-Control": "no-store"},
            )
        # no-store keeps the CDN from pinning this miss for minutes after the
        # object is uploaded (Firebase Hosting caches 404s by default).
        return JSONResponse(
            {"detail": "File not found."},
            status_code=404,
            headers={"Cache-Control": "no-store"},
        )

else:
    app.mount("/uploads", StaticFiles(directory=str(uploads_root())), name="uploads")

app.include_router(auth.router, prefix="/api/v1")
app.include_router(academics.router, prefix="/api/v1")
app.include_router(admissions.router, prefix="/api/v1")
app.include_router(students.router, prefix="/api/v1")
app.include_router(notices.router, prefix="/api/v1")
app.include_router(media.router, prefix="/api/v1")
app.include_router(website.router, prefix="/api/v1")
app.include_router(automation.router, prefix="/api/v1")
app.include_router(automation_admin.router, prefix="/api/v1")
app.include_router(campaigns.router, prefix="/api/v1")
app.include_router(billing.router, prefix="/api/v1")
app.include_router(school_team.router, prefix="/api/v1")
app.include_router(materials.router, prefix="/api/v1")
app.include_router(features.router, prefix="/api/v1")
app.include_router(catalog.router, prefix="/api/v1")
app.include_router(panels.router, prefix="/api/v1")
app.include_router(access.router, prefix="/api/v1")
app.include_router(entitlements.router, prefix="/api/v1")
app.include_router(pharmacy.router, prefix="/api/v1")
app.include_router(plugins.router, prefix="/api/v1")
app.include_router(platform_security.router, prefix="/api/v1")


@app.get("/health")
def health():
    from sqlalchemy import text

    from app.db.database import engine

    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        db_status = "ok"
    except Exception as exc:  # pragma: no cover
        db_status = f"error: {exc.__class__.__name__}"
    # Which database this process actually serves. A scratch SQLite file must be
    # unmistakable: `sqlite _pytest_plugins.db` explains a mystery 401 instantly.
    database = engine.dialect.name
    if engine.dialect.name == "sqlite":
        database = f"sqlite {str(engine.url.database or '').rsplit('/', 1)[-1]}"
    return {
        "status": "ok",
        "service": "EduVault AI School ERP",
        "database": database,
        "db_status": db_status,
    }


@app.get("/ready")
def ready():
    """Readiness probe: 503 when the database is unreachable.

    /health stays a cheap liveness endpoint; /ready is what Cloud Run probes
    and what the deploy workflow gates traffic shift on.
    """
    from fastapi.responses import JSONResponse
    from sqlalchemy import text

    from app.db.database import engine

    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as exc:  # pragma: no cover
        return JSONResponse(
            status_code=503,
            content={"status": "unavailable", "db_status": f"error: {exc.__class__.__name__}"},
        )
    return {"status": "ready", "db_status": "ok"}


# --- SPA hosting (production single origin) -------------------------------
STATIC_DIR = Path(__file__).resolve().parents[1] / "static"


def _render_shell(request: Request) -> str:
    """Serve index.html with `__SITE_URL__` swapped for this deployment's origin.

    Share cards need an absolute og:image URL, but the same bundle is deployed to
    staging and production, so the origin is resolved per request (honouring the
    proxy's X-Forwarded-* headers) instead of being hardcoded in the HTML.

    On a client host the marked branding block is replaced with that client's own
    title, description, share image and canonical URL: WhatsApp, Facebook,
    LinkedIn and Instagram crawlers do not execute JS, so the SPA's client-side
    `document.title` / og tags are invisible to them.
    """
    html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
    if "__SITE_URL__" not in html:
        return html
    origin = str(request.base_url).rstrip("/")
    return _apply_client_shell_meta(request, html.replace("__SITE_URL__", origin))


def _client_meta_block(meta: dict) -> str:
    """The client's own branding + share tags, HTML-escaped."""
    from html import escape as esc

    def val(key: str) -> str:
        return esc(str(meta.get(key) or ""), quote=True)

    image = val("image")
    canonical = val("canonical")
    lines = [
        f'<link rel="icon" href="{val("icon")}" />',
        f'<link rel="apple-touch-icon" href="{val("icon")}" />',
    ]
    if meta.get("theme_color"):
        lines.append(f'<meta name="theme-color" content="{val("theme_color")}" />')
    lines += [
        f'<meta name="description" content="{val("description")}" />',
        f"<title>{esc(str(meta.get('title') or ''))}</title>",
        '<meta name="robots" content="index, follow, max-image-preview:large" />',
        f'<link rel="canonical" href="{canonical}" />',
        '<meta property="og:type" content="website" />',
        f'<meta property="og:site_name" content="{val("site_name")}" />',
        '<meta property="og:locale" content="en_IN" />',
        f'<meta property="og:url" content="{canonical}" />',
        f'<meta property="og:title" content="{val("title")}" />',
        f'<meta property="og:description" content="{val("description")}" />',
        f'<meta property="og:image" content="{image}" />',
        f'<meta property="og:image:secure_url" content="{image}" />',
        f'<meta property="og:image:alt" content="{val("site_name")}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        f'<meta name="twitter:title" content="{val("title")}" />',
        f'<meta name="twitter:description" content="{val("description")}" />',
        f'<meta name="twitter:image" content="{image}" />',
    ]
    return "\n    ".join(lines)


def _apply_client_shell_meta(request: Request, html: str) -> str:
    """Swap the marked branding block for the resolved client's own tags.

    Any lookup or template problem leaves the platform block untouched: a broken
    database must never take the shell down.
    """
    start = "<!-- shell:meta:start -->"
    end = "<!-- shell:meta:end -->"
    if start not in html or end not in html:
        return html
    meta = None
    db = SessionLocal()
    try:
        from app.api.v1.website import public_shell_meta

        meta = public_shell_meta(request, db)
    except Exception:  # noqa: BLE001 - branding is never worth a 500 shell
        meta = None
    finally:
        db.close()
    if not meta:
        return html
    head, _, rest = html.partition(start)
    _, _, tail = rest.partition(end)
    return f"{head}{start}\n    {_client_meta_block(meta)}\n    {end}{tail}"


if STATIC_DIR.exists():
    if (STATIC_DIR / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(STATIC_DIR / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(request: Request, full_path: str):
        # Unknown API paths must fail as JSON 404 — returning the SPA shell makes
        # a typo'd endpoint look like a working 200 and hides real breakage.
        if full_path == "api" or full_path.startswith("api/"):
            from fastapi.responses import JSONResponse

            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        candidate = STATIC_DIR / full_path
        if full_path and candidate.is_file():
            # Bundled images (theme previews, stock photography) are immutable
            # per build; cache them at the edge instead of revalidating.
            if candidate.suffix.lower() in {".webp", ".avif", ".jpg", ".jpeg", ".png", ".svg", ".gif"}:
                return FileResponse(candidate, headers={"Cache-Control": "public, max-age=2592000"})
            return FileResponse(candidate)
        # Never cache the shell: a stale index.html points at deleted asset
        # hashes and leaves users on a blank page after a deploy.
        #
        # Social crawlers (WhatsApp / Facebook / Instagram / X / LinkedIn) do not
        # execute JS and reject relative og:image URLs, so the shell's
        # `%SITE_URL%` placeholders are filled with this deployment's real origin.
        return HTMLResponse(
            _render_shell(request),
            headers={"Cache-Control": "no-cache, must-revalidate"},
        )
