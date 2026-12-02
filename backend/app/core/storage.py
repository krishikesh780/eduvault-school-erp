"""File storage: Google Cloud Storage in production, local disk in development."""
from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Optional

from app.core.config import uploads_root

_client = None

# Folder prefixes used by uploads (media.py + scripts/import_site_images.py).
MEDIA_FOLDERS = ("website_images", "gallery_photos", "school_logos")

# (timestamp, exists) cache so a page render never HEADs the same object twice.
_EXISTS_TTL = 300
_exists_cache: dict[str, tuple[float, bool]] = {}


def bucket_name() -> str:
    return (os.getenv("GCS_BUCKET") or "").strip()


def using_gcs() -> bool:
    return bool(bucket_name())


def _bucket():
    global _client
    if _client is None:
        from google.cloud import storage  # imported lazily

        _client = storage.Client()
    return _client.bucket(bucket_name())


def public_base() -> str:
    """Edge/CDN base for public media. Falls back to direct GCS, then empty."""
    base = (os.getenv("GCS_PUBLIC_BASE") or "").strip().rstrip("/")
    if base:
        return base
    if using_gcs():
        return f"https://storage.googleapis.com/{bucket_name()}"
    return ""


def public_url(rel_path: str) -> str:
    """Public URL for a stored object: CDN when configured, else `/uploads/...`."""
    rel = (rel_path or "").lstrip("/")
    base = public_base()
    if base and using_gcs():
        return f"{base}/{rel}"
    return f"/uploads/{rel}"


def save_bytes(rel_path: str, data: bytes, content_type: str) -> str:
    """Persist bytes at rel_path (e.g. school_logos/logo_x.webp). Returns the public URL."""
    rel_path = rel_path.lstrip("/")
    if using_gcs():
        blob = _bucket().blob(rel_path)
        blob.upload_from_string(data, content_type=content_type)
        try:
            blob.cache_control = "public, max-age=31536000"
            blob.patch()
        except Exception:
            pass
        return public_url(rel_path)

    target = uploads_root() / rel_path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return f"/uploads/{rel_path}"


def gcs_object_url(rel_path: str) -> Optional[str]:
    rel_path = rel_path.lstrip("/")
    if not using_gcs():
        return None
    return f"https://storage.googleapis.com/{bucket_name()}/{rel_path}"


def read_bytes(rel_path: str) -> Optional[bytes]:
    rel_path = rel_path.lstrip("/")
    if using_gcs():
        blob = _bucket().blob(rel_path)
        if not blob.exists():
            return None
        return blob.download_as_bytes()
    target = uploads_root() / rel_path
    return target.read_bytes() if target.is_file() else None


def local_path(rel_path: str) -> Path:
    return uploads_root() / rel_path.lstrip("/")


# ───────────────────────── production-safe media URLs ─────────────────────────

def object_exists(rel_path: str) -> bool:
    """True when the object really exists in the active storage backend.

    Errors (missing credentials, network) count as "exists" so we never hide an
    image because of a transient failure.
    """
    rel = (rel_path or "").lstrip("/")
    if not rel:
        return False
    now = time.time()
    cached = _exists_cache.get(rel)
    if cached and now - cached[0] < _EXISTS_TTL:
        return cached[1]
    try:
        if using_gcs():
            ok = bool(_bucket().blob(rel).exists())
        else:
            ok = (uploads_root() / rel).is_file()
    except Exception:
        ok = True
    _exists_cache[rel] = (now, ok)
    return ok


def _candidate_paths(rel: str) -> list[str]:
    """Possible real locations for a stored reference (legacy rows keep bare names)."""
    rel = rel.lstrip("/")
    if "/" in rel:
        return [rel]
    return [rel, *(f"{folder}/{rel}" for folder in MEDIA_FOLDERS)]


def repair_media_url(url: str) -> str:
    """Return a working `/uploads/...` URL, or "" when the object is missing.

    Handles legacy rows that stored a bare filename, a GCS URL, or a path that
    was uploaded under a different folder. Bundled SPA assets (`/images/...`)
    and external URLs are returned untouched.
    """
    raw = (url or "").strip()
    if not raw:
        return ""
    if raw.startswith(("/images/", "data:", "blob:")):
        return raw

    if raw.startswith(("http://", "https://")):
        marker = "storage.googleapis.com/"
        if marker not in raw or not bucket_name():
            return raw
        tail = raw.split(marker, 1)[1].split("?", 1)[0]
        bucket, _, rel = tail.partition("/")
        if bucket != bucket_name() or not rel:
            return raw
    elif raw.startswith("/uploads/"):
        rel = raw[len("/uploads/"):]
    elif raw.startswith("/"):
        return raw  # bundled SPA asset
    else:
        rel = raw

    rel = rel.lstrip("/")
    for candidate in _candidate_paths(rel):
        if object_exists(candidate):
            return public_url(candidate)
    return ""


def repair_media_list(items, key: str = "url") -> list:
    """Repair/blank the media URL inside each dict of a list (gallery/photos)."""
    out = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        row = dict(item)
        row[key] = repair_media_url(str(row.get(key) or ""))
        out.append(row)
    return out
