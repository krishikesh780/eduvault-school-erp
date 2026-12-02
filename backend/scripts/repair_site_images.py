"""Normalise/repair every school website image reference.

Legacy rows often store a bare filename (`hero_campus_school-1.webp`) instead of
`/uploads/website_images/hero_campus_school-1.webp`, which makes production
images 404. This rewrites each reference to the real storage path.

Usage (from backend/, after scripts/sync_uploads_to_gcs.py):
    python scripts/repair_site_images.py --dry-run
    python scripts/repair_site_images.py
    python scripts/repair_site_images.py --prune   # also clear dead references
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.storage import repair_media_url  # noqa: E402
from app.db.database import SessionLocal  # noqa: E402
from app.models.models import SchoolWebsite  # noqa: E402


def _fix(value: str, prune: bool) -> str:
    fixed = repair_media_url(value)
    if fixed:
        return fixed
    return "" if prune else value


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--prune", action="store_true", help="clear references whose file is missing")
    args = ap.parse_args()

    db = SessionLocal()
    changed = 0
    try:
        for site in db.query(SchoolWebsite).all():
            updates: dict[str, str] = {}

            logo = _fix(site.logo_url or "", args.prune)
            if logo != (site.logo_url or ""):
                updates["logo_url"] = logo

            try:
                images = json.loads(site.theme_images_json or "{}")
            except Exception:
                images = {}
            if isinstance(images, dict) and images:
                fixed = {k: _fix(str(v or ""), args.prune) for k, v in images.items()}
                fixed = {k: v for k, v in fixed.items() if v}
                if fixed != images:
                    updates["theme_images_json"] = json.dumps(fixed, ensure_ascii=False)

            for field, key in (("gallery_json", "photo_url"), ("photos_json", "url")):
                raw = getattr(site, field, "") or ""
                try:
                    items = json.loads(raw) if raw.strip() else []
                except Exception:
                    items = []
                if not isinstance(items, list) or not items:
                    continue
                out = []
                touched = False
                for item in items:
                    if not isinstance(item, dict):
                        continue
                    row = dict(item)
                    before = str(row.get(key) or "")
                    after = _fix(before, args.prune)
                    if after != before:
                        touched = True
                        row[key] = after
                    out.append(row)
                if touched:
                    updates[field] = json.dumps(out, ensure_ascii=False)

            if updates:
                changed += 1
                print(f"school_id={site.school_id} slug={site.slug} -> {', '.join(updates)}")
                for field, value in updates.items():
                    print(f"   {field}: {value[:180]}")
                if not args.dry_run:
                    for field, value in updates.items():
                        setattr(site, field, value)

        if not args.dry_run:
            db.commit()
        print(f"Done. sites_changed={changed} dry_run={args.dry_run}")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
