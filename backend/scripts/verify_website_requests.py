"""Client design-request workflow smoke test.

Proves the "theme #37, #3 or #10" contract end to end:
  client asks  ->  platform queue  ->  build in the chosen design  ->  deliver.

Run (backend server on :8020, from the `backend/` directory):

    python scripts/verify_website_requests.py
    SMOKE_BASE=https://... python scripts/verify_website_requests.py

Creates two throwaway tenants (A asks, B must never see A's ask) and removes
them afterwards when the DB is local.
"""

from __future__ import annotations

import os
import sys
import uuid

import httpx

BASE = (os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8020").rstrip("/")
API = f"{BASE}/api/v1"
PASSWORD = os.environ.get("SMOKE_TENANT_PASSWORD") or uuid.uuid4().hex
ADMIN_EMAIL = os.environ.get("SMOKE_ADMIN_EMAIL") or ""
ADMIN_PASS = os.environ.get("SMOKE_ADMIN_PASSWORD") or ""

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))
    return ok


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def detail_of(res) -> str:
    try:
        body = res.json()
    except Exception:  # noqa: BLE001
        return (res.text or "")[:200]
    det = body.get("detail")
    return str(det if det is not None else body)[:200]


def register(client: httpx.Client, label: str) -> tuple[str, int, str]:
    """Create a throwaway tenant; returns (email, school_id, token)."""
    suffix = uuid.uuid4().hex[:8]
    email = f"design.{label}.{suffix}@example.com"
    res = client.post(
        f"{API}/auth/register",
        json={
            "school_name": f"Design QA {label} {suffix}",
            "principal_name": "QA Owner",
            "email": email,
            "password": PASSWORD,
            "city": "Pune",
            "board": "CBSE",
            "business_category": "school",
            "plan_code": "free",
        },
    )
    body = res.json() if res.content else {}
    school = body.get("school") or {}
    return email, int(school.get("id") or 0), body.get("access_token", "")


def cleanup(emails: list[str]) -> None:
    try:
        from app.db.database import SessionLocal
        from app.models.auth_models import AuditLog, AuthUser, RefreshSession, UserRole
        from app.models.models import (
            AiWebsiteBuild,
            ClientSubscription,
            PlanUsage,
            School,
            SchoolFeature,
            SchoolWebsite,
            WebsiteDesignRequest,
        )
    except Exception as exc:  # noqa: BLE001 - remote base / import path
        print(f"SKIP cleanup — delete {emails} manually ({exc})")
        return

    db = SessionLocal()
    try:
        for email in emails:
            school = db.query(School).filter(School.email == email).first()
            user = db.query(AuthUser).filter(AuthUser.email == email).first()
            if school is not None:
                db.query(WebsiteDesignRequest).filter(
                    WebsiteDesignRequest.school_id == school.id
                ).delete()
                db.query(AuditLog).filter(AuditLog.school_id == school.id).delete()
                for model in (AiWebsiteBuild, SchoolFeature, SchoolWebsite, PlanUsage, ClientSubscription):
                    db.query(model).filter(model.school_id == school.id).delete()
            if user is not None:
                db.query(UserRole).filter(UserRole.user_id == user.id).delete()
                db.query(RefreshSession).filter(RefreshSession.user_id == user.id).delete()
                db.delete(user)
            if school is not None:
                db.delete(school)
        db.commit()
        print("cleanup  removed test tenants")
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        print(f"SKIP cleanup — delete {emails} manually ({exc})")
    finally:
        db.close()


def main() -> int:
    if not (ADMIN_EMAIL and ADMIN_PASS):
        print("SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD must be set in the environment.")
        return 1
    c = httpx.Client(timeout=60)
    print(f"Base: {BASE}\n")

    # --- catalogue: numbers exist before anyone can quote one -------------
    samples = c.get(f"{API}/public/website-samples")
    sample_body = samples.json() if samples.content else {}
    designs = [
        t
        for t in (sample_body.get("samples") or [])
        if t.get("id") and str(t.get("id")) not in ("emerald", "crimson", "royal", "indigo")
    ]
    numbered = [t for t in designs if int(t.get("theme_no") or 0) > 0]
    check(
        "1. every design carries a stable public number",
        samples.status_code == 200 and designs and len(numbered) == len(designs),
        f"designs={len(designs)} numbered={len(numbered)}",
    )

    picked = numbered[:3]
    refs = [f"#{int(t['theme_no'])}" for t in picked]
    keys = [t["id"] for t in picked]

    # --- tenant A asks ----------------------------------------------------
    email_a, school_a, token_a = register(c, "a")
    email_b, school_b, token_b = register(c, "b")

    if not token_a:
        check("2. test tenant A registered", False, "no token")
        cleanup([email_a, email_b])
        return 1

    bad = c.post(
        f"{API}/website/requests",
        headers=auth(token_a),
        json={"theme_refs": ["#999999"]},
    )
    check(
        "2. an unknown design number is rejected readably",
        bad.status_code == 404 and "999999" in detail_of(bad),
        f"status={bad.status_code} detail={detail_of(bad)}",
    )

    too_many = c.post(
        f"{API}/website/requests",
        headers=auth(token_a),
        json={"theme_refs": refs + [f"#{int(numbered[3]['theme_no'])}"]} if len(numbered) > 3 else {"theme_refs": refs},
    )
    if len(numbered) > 3:
        check(
            "3. more than 3 designs is refused",
            too_many.status_code == 400,
            f"status={too_many.status_code} detail={detail_of(too_many)}",
        )

    made = c.post(
        f"{API}/website/requests",
        headers=auth(token_a),
        json={
            "category": "school",
            "theme_refs": refs,
            "note": "Keep our logo green",
            "phone": "+919999999999",
            "requested_domain": "design-qa.example.com",
        },
    )
    made_body = made.json() if made.content else {}
    req = made_body.get("request") or {}
    check(
        "4. a ranked 3-design request is accepted in order",
        made.status_code == 200
        and req.get("status") == "submitted"
        and [d.get("key") for d in (req.get("designs") or [])] == keys,
        f"status={made.status_code} designs={[d.get('key') for d in (req.get('designs') or [])]}",
    )

    site = c.get(f"{API}/website/me", headers=auth(token_a))
    site_body = site.json() if site.content else {}
    check(
        "5. the site mirrors the first choice and shows a pending request",
        (site_body.get("requested_theme") or "") == keys[0]
        and (site_body.get("request_status") or "") == "requested",
        f"theme={site_body.get('requested_theme')} status={site_body.get('request_status')}",
    )

    mine = c.get(f"{API}/website/requests/mine", headers=auth(token_a))
    mine_body = mine.json() if mine.content else {}
    check(
        "6. the client sees its own open request",
        mine.status_code == 200 and (mine_body.get("active") or {}).get("id") == req.get("id"),
        f"status={mine.status_code} active={(mine_body.get('active') or {}).get('id')}",
    )

    again = c.post(
        f"{API}/website/requests",
        headers=auth(token_a),
        json={"category": "school", "theme_refs": [refs[0]], "note": "Actually just the first one"},
    )
    again_body = again.json() if again.content else {}
    check(
        "7. a second ask updates the open request instead of stacking rows",
        again.status_code == 200
        and again_body.get("updated") is True
        and (again_body.get("request") or {}).get("id") == req.get("id")
        and len((again_body.get("request") or {}).get("designs") or []) == 1,
        f"updated={again_body.get('updated')} id={(again_body.get('request') or {}).get('id')}",
    )
    # Restore the 3-design ask for the admin half of the test.
    c.post(
        f"{API}/website/requests",
        headers=auth(token_a),
        json={"category": "school", "theme_refs": refs, "note": "Ranked three", "phone": "+919999999999"},
    )

    # --- isolation & permissions -----------------------------------------
    leak = c.get(f"{API}/website/requests/mine", headers=auth(token_b))
    leak_body = leak.json() if leak.content else {}
    check(
        "8. tenant B never sees tenant A's request",
        leak.status_code == 200 and len(leak_body.get("requests") or []) == 0,
        f"count={len(leak_body.get('requests') or [])}",
    )

    steal = c.delete(f"{API}/website/requests/{req.get('id')}", headers=auth(token_b))
    check(
        "9. tenant B cannot cancel tenant A's request",
        steal.status_code == 404,
        f"status={steal.status_code}",
    )

    anon = c.get(f"{API}/website/admin/requests")
    check(
        "10. the queue is not readable without an admin token",
        anon.status_code in (401, 403),
        f"status={anon.status_code}",
    )

    # --- platform queue ---------------------------------------------------
    admin = c.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    admin_body = admin.json() if admin.content else {}
    admin_token = admin_body.get("access_token", "")
    if not admin_token:
        check("11. super admin login", False, f"status={admin.status_code} {detail_of(admin)}")
        cleanup([email_a, email_b])
        return 1

    queue = c.get(
        f"{API}/website/admin/requests?school_id={school_a}",
        headers=auth(admin_token),
    )
    queue_body = queue.json() if queue.content else {}
    items = queue_body.get("items") or []
    check(
        "11. the request lands in the platform queue with its designs",
        queue.status_code == 200
        and items
        and [d.get("key") for d in (items[0].get("designs") or [])] == keys
        and items[0].get("school_name"),
        f"status={queue.status_code} items={len(items)}",
    )

    summary = c.get(f"{API}/website/admin/requests/summary", headers=auth(admin_token))
    sum_body = summary.json() if summary.content else {}
    check(
        "12. the queue summary counts the open request",
        summary.status_code == 200 and int(sum_body.get("open") or 0) >= 1,
        f"status={summary.status_code} open={sum_body.get('open')}",
    )

    review = c.put(
        f"{API}/website/admin/requests/{req.get('id')}",
        headers=auth(admin_token),
        json={"status": "in_review", "admin_theme_key": keys[1], "admin_note": "Building with your 2nd choice."},
    )
    review_body = review.json() if review.content else {}
    check(
        "13. the team can move a request to in_review and pick a design",
        review.status_code == 200
        and (review_body.get("request") or {}).get("status") == "in_review"
        and (review_body.get("request") or {}).get("admin_theme_key") == keys[1]
        and bool((review_body.get("request") or {}).get("responded_at")),
        f"status={review.status_code} detail={detail_of(review)}",
    )

    # --- build: unconfigured AI must be a 409, never a 500 ----------------
    built = c.post(
        f"{API}/website/admin/requests/{req.get('id')}/build",
        headers=auth(admin_token),
        json={},
    )
    if built.status_code == 409:
        check(
            "14. building without AI configured explains the setup step (409)",
            "AI Settings" in detail_of(built) or "not configured" in detail_of(built).lower(),
            f"detail={detail_of(built)}",
        )
    else:
        built_body = built.json() if built.content else {}
        check(
            "14. build produces a draft in the chosen design",
            built.status_code == 200
            and (built_body.get("request") or {}).get("status") == "building"
            and bool((built_body.get("request") or {}).get("build_id")),
            f"status={built.status_code} detail={detail_of(built)}",
        )

    deliver = c.post(
        f"{API}/website/admin/requests/{req.get('id')}/deliver",
        headers=auth(admin_token),
        json={"send_link": False},
    )
    if deliver.status_code == 400:
        check(
            "15. deliver refuses before a draft exists (readable 400)",
            "Build the site" in detail_of(deliver),
            f"detail={detail_of(deliver)}",
        )
    else:
        deliver_body = deliver.json() if deliver.content else {}
        check(
            "15. deliver publishes the request and stamps delivered_at",
            deliver.status_code == 200
            and (deliver_body.get("request") or {}).get("status") == "delivered"
            and bool((deliver_body.get("request") or {}).get("delivered_at")),
            f"status={deliver.status_code} detail={detail_of(deliver)}",
        )

    decline = c.put(
        f"{API}/website/admin/requests/{req.get('id')}",
        headers=auth(admin_token),
        json={"status": "declined", "admin_note": "Retired design — offering an alternate."},
    )
    decline_body = decline.json() if decline.content else {}
    check(
        "16. decline stores the reason the client will read",
        decline.status_code == 200
        and (decline_body.get("request") or {}).get("status") == "declined"
        and "Retired" in ((decline_body.get("request") or {}).get("admin_note") or ""),
        f"status={decline.status_code}",
    )

    cleanup([email_a, email_b])

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n{passed}/{total} checks passed")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
