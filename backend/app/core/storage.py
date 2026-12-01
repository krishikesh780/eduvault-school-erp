"""File storage: Google Cloud Storage in production, local disk in development."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from app.core.config import uploads_root

_client = None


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
        return f"/uploads/{rel_path}"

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
