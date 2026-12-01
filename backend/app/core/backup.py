"""Nightly database backup: pg_dump -> GCS bucket.

Run as a Cloud Run Job (python -m app.core.backup) or locally.
Requires: postgresql-client (pg_dump) and GCS_BUCKET + DATABASE_URL env vars.
"""
from __future__ import annotations

import os
import subprocess
import sys
from datetime import datetime, timezone

from app.core.config import get_settings


def pg_connection() -> str:
    url = get_settings().DATABASE_URL
    # SQLAlchemy driver prefix is not understood by libpq
    return url.replace("postgresql+psycopg2://", "postgresql://").replace("postgresql+psycopg://", "postgresql://")


def main() -> int:
    bucket = (os.getenv("GCS_BUCKET") or "").strip()
    if not bucket:
        print("GCS_BUCKET is not set")
        return 1

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    name = f"backups/school_erp-{stamp}.dump"
    tmp = f"/tmp/{os.path.basename(name)}"

    print("pg_dump ->", tmp)
    proc = subprocess.run(
        ["pg_dump", "--no-owner", "--no-acl", "--format=custom", "--file", tmp, pg_connection()],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        print("pg_dump failed:", proc.stderr[-800:])
        return 1

    size = os.path.getsize(tmp)
    print(f"dump size: {size / 1024:.1f} KB")

    from google.cloud import storage

    client = storage.Client()
    client.bucket(bucket).blob(name).upload_from_filename(tmp, content_type="application/octet-stream")
    print("uploaded:", f"gs://{bucket}/{name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
