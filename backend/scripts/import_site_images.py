"""Bulk-import a local image folder into one client's school website.

Usage (from backend/):
    python scripts/import_site_images.py --school 9 --dir "C:\\path\\to\\images"

Behaviour
- logo.*            -> school_logos (max 512px, WEBP)
- first 6 images    -> THEME_IMAGE_SLOTS hero/classroom/admissions/campus_life/stats_banner/enquiry
- every image       -> gallery photos (max 900px, WEBP, capped by gallery_photo_limit)
"""
from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from PIL import Image  # noqa: E402

from app.db.database import SessionLocal  # noqa: E402
from app.core.storage import save_bytes  # noqa: E402
from app.models.models import School, SchoolWebsite  # noqa: E402

SLOTS = ["hero_campus", "classroom", "admissions", "campus_life", "stats_banner", "enquiry_banner"]
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def _store(src: Path, folder: str, prefix: str, max_side: int) -> str:
    data = src.read_bytes()
    im = Image.open(io.BytesIO(data))
    im = im.convert("RGB") if folder != "school_logos" else im.convert("RGBA")
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=86, method=6)
    return save_bytes(f"{folder}/{prefix}_{src.stem.lower().replace(' ', '-')}.webp", buf.getvalue(), "image/webp")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--school", required=True, help="school id")
    ap.add_argument("--dir", required=True, help="folder with images")
    ap.add_argument("--gallery", action="store_true", help="also fill the photo gallery")
    args = ap.parse_args()

    root = Path(args.dir)
    if not root.is_dir():
        print(f"Folder not found: {root}")
        return 1

    files = sorted(p for p in root.iterdir() if p.suffix.lower() in IMAGE_EXT)
    if not files:
        print("No images found.")
        return 1

    db = SessionLocal()
    try:
        school = db.query(School).filter(School.id == int(args.school)).first()
        if not school:
            print("School not found.")
            return 1
        site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
        if not site:
            print("This school has no website row yet — build or save the site first.")
            return 1

        logos = [p for p in files if "logo" in p.stem.lower()]
        photos = [p for p in files if p not in logos]

        if logos:
            site.logo_url = _store(logos[0], "school_logos", "logo", 512)
            print(f"logo      -> {site.logo_url}")

        theme_images = {slot: _store(p, "website_images", slot, 1920) for slot, p in zip(SLOTS, photos)}
        site.theme_images_json = json.dumps(theme_images, ensure_ascii=False)
        print(f"theme imgs-> {len(theme_images)} slots")

        if args.gallery:
            limit = int(site.gallery_photo_limit or 10)
            gallery = [
                {"url": _store(p, "gallery_photos", "photo", 900), "caption": ""}
                for p in photos[:limit]
            ]
            site.photos_json = json.dumps(gallery, ensure_ascii=False)
            print(f"gallery   -> {len(gallery)} photos (limit {limit})")

        db.commit()
        print(f"Done for {school.school_name} (school_id={school.id}).")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
