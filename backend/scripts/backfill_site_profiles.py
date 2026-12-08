"""Fill every existing tenant website from the data the client already gave us.

New signups get a populated website at registration time. This script brings the
older tenants to the same state without touching anything a client has written:

- no website row       -> a full website is created (category theme, brand,
                          owner, contact block, starter programmes + FAQs)
- existing website row -> only blank fields are filled; slug, publish state,
                          domain, request status and every edited field are kept

Idempotent: a second run reports zero changes.

Usage (from backend/):
    python scripts/backfill_site_profiles.py --dry-run
    python scripts/backfill_site_profiles.py
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.v1.website import build_website_for_school  # noqa: E402
from app.core.plugin_registry import SANDBOX_EMAIL_PREFIX  # noqa: E402
from app.db.database import SessionLocal  # noqa: E402
from app.models.models import School, SchoolWebsite  # noqa: E402

# `updated_at` moves on every flush, so it must not decide "changed".
_IGNORED_DIFF = frozenset({"updated_at"})


def _snapshot(site: SchoolWebsite | None) -> dict:
    if site is None:
        return {}
    return {
        c.name: getattr(site, c.name, None)
        for c in site.__table__.columns
        if c.name not in _IGNORED_DIFF
    }


def _is_platform_tenant(school: School) -> bool:
    """Plugins-console sandbox tenants are QA fixtures, not clients."""
    return ((school.email or "").startswith(SANDBOX_EMAIL_PREFIX)) or (
        "sandbox tenant" in (school.review_note or "").lower()
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="report changes without writing")
    ap.add_argument("--school-id", type=int, default=0, help="only this tenant")
    args = ap.parse_args()

    db = SessionLocal()
    created = updated = untouched = 0
    try:
        query = db.query(School).filter(School.role != "super_admin")
        if args.school_id:
            query = query.filter(School.id == args.school_id)
        schools = query.order_by(School.id).all()

        for school in schools:
            if _is_platform_tenant(school):
                print(f"- skipped   #{school.id} {school.school_name} (platform sandbox)")
                continue
            site = db.query(SchoolWebsite).filter(SchoolWebsite.school_id == school.id).first()
            before = _snapshot(site)
            build_website_for_school(db, school, only_empty=site is not None)

            if site is None:
                created += 1
                print(f"+ created   #{school.id} {school.school_name} ({school.business_category})")
            else:
                db.flush()
                after = _snapshot(site)
                changed = [k for k, v in after.items() if before.get(k) != v]
                if changed:
                    updated += 1
                    print(f"~ updated   #{school.id} {school.school_name}: {', '.join(sorted(changed))}")
                else:
                    untouched += 1

        if args.dry_run:
            db.rollback()
            print(f"[dry-run] would create {created}, update {updated}, leave {untouched} untouched")
        else:
            db.commit()
            print(f"created {created}, updated {updated}, untouched {untouched}")
    except Exception:  # noqa: BLE001 - surface the traceback, never half-commit
        db.rollback()
        raise
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
