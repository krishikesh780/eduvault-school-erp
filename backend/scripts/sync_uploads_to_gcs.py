"""Sync every local upload into the production GCS bucket.

Run this once whenever images were uploaded while GCS_BUCKET was not configured
(e.g. the import script or a dev upload) — otherwise production serves 404s.

Usage (from backend/):
    python scripts/sync_uploads_to_gcs.py                 # copy what is missing
    python scripts/sync_uploads_to_gcs.py --force         # re-upload everything
    python scripts/sync_uploads_to_gcs.py --dry-run
    python scripts/sync_uploads_to_gcs.py --bucket my-bucket
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import uploads_root  # noqa: E402

CONTENT_TYPES = {
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".gif": "image/gif",
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bucket", default=os.getenv("GCS_BUCKET", ""), help="target bucket (defaults to GCS_BUCKET)")
    ap.add_argument("--force", action="store_true", help="re-upload objects that already exist")
    ap.add_argument("--dry-run", action="store_true", help="list what would be uploaded")
    args = ap.parse_args()

    bucket_name = (args.bucket or "").strip()
    if not bucket_name:
        print("No bucket set. Pass --bucket or export GCS_BUCKET.")
        return 1

    root = uploads_root()
    files = sorted(p for p in root.rglob("*") if p.is_file())
    if not files:
        print(f"No files in {root}")
        return 0

    from google.cloud import storage  # imported lazily

    bucket = storage.Client().bucket(bucket_name)
    uploaded = skipped = 0

    for path in files:
        rel = path.relative_to(root).as_posix()
        blob = bucket.blob(rel)
        if not args.force and blob.exists():
            skipped += 1
            continue
        if args.dry_run:
            print(f"would upload {rel}")
            uploaded += 1
            continue
        ctype = CONTENT_TYPES.get(path.suffix.lower(), "application/octet-stream")
        blob.upload_from_filename(str(path), content_type=ctype)
        try:
            blob.cache_control = "public, max-age=31536000"
            blob.patch()
        except Exception:
            pass
        print(f"uploaded {rel}")
        uploaded += 1

    print(f"Done. uploaded={uploaded} skipped={skipped} bucket={bucket_name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
