import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1 import (
    academics,
    admissions,
    auth,
    automation,
    features,
    materials,
    media,
    notices,
    school_team,
    students,
    website,
)
from app.core.config import get_settings, uploads_root
from app.db.database import init_db

cfg = get_settings()

# Slim images often lack these types, which makes Starlette serve webp as
# text/plain and some browsers refuse to render it.
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title=cfg.APP_NAME, lifespan=lifespan)

_cors_origins = {
    "http://localhost:5176",
    "http://127.0.0.1:5176",
    "http://localhost:8020",
    "http://127.0.0.1:8020",
    cfg.PUBLIC_APP_URL.rstrip("/"),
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
app.include_router(school_team.router, prefix="/api/v1")
app.include_router(materials.router, prefix="/api/v1")
app.include_router(features.router, prefix="/api/v1")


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
    return {
        "status": "ok",
        "service": "EduVault AI School ERP",
        "database": engine.dialect.name,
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
    """
    html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
    if "__SITE_URL__" not in html:
        return html
    origin = str(request.base_url).rstrip("/")
    return html.replace("__SITE_URL__", origin)


if STATIC_DIR.exists():
    if (STATIC_DIR / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(STATIC_DIR / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(request: Request, full_path: str):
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
