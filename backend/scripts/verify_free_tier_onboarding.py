"""Free-tier auto-activation smoke test.

Proves the signup contract end to end:
  register -> free plan + entitlements exist immediately, no admin step.

Run (backend server on :8020, from the `backend/` directory):

    python scripts/verify_free_tier_onboarding.py
    SMOKE_BASE=https://... python scripts/verify_free_tier_onboarding.py

The run creates one throwaway tenant and deletes it afterwards (local SQLite
only; a remote base prints the email for manual cleanup).
"""

from __future__ import annotations

import os
import sys
import uuid

import httpx

BASE = (os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8020").rstrip("/")
API = f"{BASE}/api/v1"
PASSWORD = os.environ.get("SMOKE_TENANT_PASSWORD") or uuid.uuid4().hex

# Run as `python scripts/...` — make the backend package importable for cleanup.
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

FREE_MODULES = {"overview", "website", "notices"}
results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))
    return ok


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def cleanup(email: str) -> None:
    """Delete the throwaway tenant. Only possible when the DB is local."""
    try:
        from app.db.database import SessionLocal
        from app.models.auth_models import AuthUser, RefreshSession, UserRole
        from app.models.models import (
            ClientSubscription,
            PlanUsage,
            School,
            SchoolFeature,
            SchoolWebsite,
        )
    except Exception as exc:  # noqa: BLE001 - remote base / import path
        print(f"SKIP cleanup — delete {email} manually ({exc})")
        return

    db = SessionLocal()
    try:
        school = db.query(School).filter(School.email == email).first()
        user = db.query(AuthUser).filter(AuthUser.email == email).first()
        if user is not None:
            db.query(UserRole).filter(UserRole.user_id == user.id).delete()
            db.query(RefreshSession).filter(RefreshSession.user_id == user.id).delete()
        if school is not None:
            for model, column in (
                (SchoolFeature, SchoolFeature.school_id),
                (SchoolWebsite, SchoolWebsite.school_id),
                (PlanUsage, PlanUsage.school_id),
                (ClientSubscription, ClientSubscription.school_id),
            ):
                db.query(model).filter(column == school.id).delete()
        if user is not None:
            db.delete(user)
        if school is not None:
            db.delete(school)
        db.commit()
        print(f"cleanup  removed test tenant {email}")
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        print(f"SKIP cleanup — delete {email} manually ({exc})")
    finally:
        db.close()


def main() -> int:
    suffix = uuid.uuid4().hex[:8]
    email = f"free.tier.{suffix}@example.com"
    c = httpx.Client(timeout=30)

    print(f"Base: {BASE}\n")

    reg = c.post(
        f"{API}/auth/register",
        json={
            "school_name": f"Free Tier QA {suffix}",
            "principal_name": "QA Owner",
            "email": email,
            "password": PASSWORD,
            "city": "Pune",
            "board": "CBSE",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    body = reg.json() if reg.content else {}
    school = body.get("school") or {}
    token = body.get("access_token", "")

    check(
        "1. register returns an active free plan in the auth payload",
        reg.status_code == 200
        and school.get("plan_code") == "free"
        and bool(school.get("plan_assigned"))
        and bool(school.get("plan_name")),
        f"status={reg.status_code} plan_code={school.get('plan_code')} assigned={school.get('plan_assigned')}",
    )

    ent = c.get(f"{API}/billing/me/entitlements", headers=auth(token))
    ent_body = ent.json() if ent.content else {}
    limits = ent_body.get("limits") or {}
    modules = set(ent_body.get("modules") or [])
    plan_meta = ent_body.get("plan") or {}

    check(
        "2. entitlements resolve to the free plan",
        ent.status_code == 200 and plan_meta.get("code") == "free",
        f"status={ent.status_code} plan={plan_meta.get('code')}",
    )
    check(
        "3. free modules are switched on (overview, website, notices)",
        FREE_MODULES.issubset(modules),
        f"modules={sorted(modules)}",
    )
    check(
        "4. free limits are applied (any 1 theme, editable, 1 AI build)",
        int(limits.get("themes_available") or 0) == 1
        and int(limits.get("ai_generations_per_month") or 0) == 1
        and bool(limits.get("theme_editor")),
        f"themes={limits.get('themes_available')} ai={limits.get('ai_generations_per_month')} "
        f"editor={limits.get('theme_editor')}",
    )
    check(
        "5. quota meters are reported as assigned",
        int((ent_body.get("remaining") or {}).get("ai_builds") or 0) == 1,
        f"remaining={ent_body.get('remaining')}",
    )

    quota = c.get(f"{API}/billing/me/quota", headers=auth(token))
    quota_body = quota.json() if quota.content else {}
    check(
        "6. /billing/me/quota reports an assigned plan",
        quota.status_code == 200 and bool(quota_body.get("assigned")),
        f"status={quota.status_code} assigned={quota_body.get('assigned')}",
    )

    feats = c.get(f"{API}/features/my", headers=auth(token))
    feat_body = feats.json() if feats.content else {}
    rows = feat_body.get("modules") or []
    keys = {row.get("module_key") for row in rows if isinstance(row, dict)}
    check(
        "7. /features/my exposes the free modules to the sidebar",
        feats.status_code == 200 and FREE_MODULES.issubset(keys),
        f"status={feats.status_code} keys={sorted(k for k in keys if k)}",
    )

    again = c.post(f"{API}/auth/login", json={"email": email, "password": PASSWORD})
    again_body = again.json() if again.content else {}
    again_school = again_body.get("school") or {}
    check(
        "8. re-login keeps the free plan (self-heal is idempotent)",
        again.status_code == 200 and again_school.get("plan_code") == "free",
        f"status={again.status_code} plan_code={again_school.get('plan_code')}",
    )

    cleanup(email)

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n{passed}/{total} checks passed")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
