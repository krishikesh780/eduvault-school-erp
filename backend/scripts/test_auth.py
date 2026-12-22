"""Auth + RBAC test suite.

Runs against any environment (local SQLite or deployed Cloud Run):

    python scripts/test_auth.py
    SMOKE_BASE=https://eduvault-api-xxx.asia-south1.run.app python scripts/test_auth.py

Covers: legacy login, repeat login (Firebase path when configured), super admin,
bad password, disabled account, refresh rotation, tenant isolation, permission
denial, register + logout.
"""

from __future__ import annotations

import os
import sys
import uuid

import httpx

BASE = (os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8021").rstrip("/")
API = f"{BASE}/api/v1"
SCHOOL_EMAIL = os.environ.get("SMOKE_SCHOOL_EMAIL") or "dpia@eduvault.in"
SCHOOL_B_EMAIL = os.environ.get("SMOKE_SCHOOL_B_EMAIL") or "xaviers@eduvault.in"
ADMIN_EMAIL = os.environ.get("SMOKE_ADMIN_EMAIL") or "admin@eduvault.in"
PASS_WORD = os.environ.get("SMOKE_SCHOOL_PASSWORD") or ""
ADMIN_PASSWORD = os.environ.get("SMOKE_ADMIN_PASSWORD") or ""
TENANT_PASSWORD = os.environ.get("SMOKE_TENANT_PASSWORD") or uuid.uuid4().hex
if not (PASS_WORD and ADMIN_PASSWORD):
    raise SystemExit("SMOKE_SCHOOL_PASSWORD and SMOKE_ADMIN_PASSWORD must be set in the environment.")

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail and not ok else ""))
    return ok


def login(email: str, password: str = PASS_WORD, client: httpx.Client | None = None) -> dict:
    c = client or httpx
    r = c.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    try:
        return {"status": r.status_code, **r.json()}
    except Exception:
        return {"status": r.status_code}


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def main() -> int:
    c = httpx.Client(timeout=30)
    suffix = uuid.uuid4().hex[:8]
    created_staff_email = None

    print(f"Base: {BASE}\n")

    # 1. Legacy login (school owner)
    r = login(SCHOOL_EMAIL, PASS_WORD, c)
    check("1. legacy login (dpia@eduvault.in)", r.get("status") == 200 and bool(r.get("access_token")),
          f"status={r.get('status')}")
    token_a = r.get("access_token", "")
    refresh_a = r.get("refresh_token", "")

    # 2. /auth/me with the issued token
    me = c.get(f"{API}/auth/me", headers=auth(token_a))
    body = me.json() if me.content else {}
    check("2. /auth/me returns identity + permission codes",
          me.status_code == 200 and bool(body.get("permission_codes")),
          f"status={me.status_code} codes={body.get('permission_codes')}")

    # 3. Second login for the same account (Firebase path when configured)
    r2 = login(SCHOOL_EMAIL, PASS_WORD, c)
    check("3. repeat login (dual-mode path) succeeds",
          r2.get("status") == 200 and bool(r2.get("access_token")),
          f"status={r2.get('status')}")

    # 4. Super admin -> platform permissions
    sa = login(ADMIN_EMAIL, ADMIN_PASSWORD, c)
    sa_codes = (sa.get("school") or {}).get("permission_codes") or []
    check("4. super admin login + platform permissions",
          sa.get("status") == 200 and any(code.startswith("platform.") for code in sa_codes),
          f"status={sa.get('status')} codes={sa_codes}")
    sa_token = sa.get("access_token", "")

    # 4b. Super admin can reach a platform endpoint
    adm = c.get(f"{API}/website/admin/all", headers=auth(sa_token)) if sa_token else None
    check("4b. super admin reaches /website/admin/all", adm is not None and adm.status_code in (200, 404),
          f"status={getattr(adm, 'status_code', None)}")

    # 5. Wrong password -> 401
    bad = login(SCHOOL_EMAIL, "definitely-wrong", c)
    check("5. wrong password rejected (401)", bad.get("status") == 401, f"status={bad.get('status')}")

    # 6. Unknown email -> 401 (no user enumeration)
    unknown = login(f"nobody-{suffix}@example.com", "whatever", c)
    check("6. unknown email rejected (401)", unknown.get("status") == 401, f"status={unknown.get('status')}")

    # 7. Refresh rotation: new token works, old one is rejected
    rot = c.post(f"{API}/auth/refresh", json={"refresh_token": refresh_a})
    new_refresh = (rot.json() if rot.content else {}).get("refresh_token", "")
    check("7a. refresh rotates token", rot.status_code == 200 and new_refresh and new_refresh != refresh_a,
          f"status={rot.status_code}")
    reuse = c.post(f"{API}/auth/refresh", json={"refresh_token": refresh_a})
    check("7b. revoked refresh token rejected", reuse.status_code == 401, f"status={reuse.status_code}")

    # 8. Tenant isolation: School B token vs School A fee record
    b_login = login(SCHOOL_B_EMAIL, PASS_WORD, c)
    token_b = b_login.get("access_token", "")
    fees_a = c.get(f"{API}/fees", headers=auth(token_a))
    items_a = (fees_a.json() if fees_a.content else {}).get("items") or []
    fee_a_id = items_a[0]["id"] if items_a else None
    sb = c.get(f"{API}/students?page=1&page_size=100", headers=auth(token_b))
    sb_rows = (sb.json() if sb.content else {}).get("students") or []
    leaks = [row for row in sb_rows if str(row.get("admission_no", "")).startswith("DPIA")]
    check("8a. tenant isolation (School B student list has no School A rows)", not leaks, f"leaks={len(leaks)}")
    if token_b and fee_a_id:
        cross = c.post(f"{API}/fees/{fee_a_id}/collect", headers=auth(token_b), json={"amount": 10, "payment_mode": "UPI"})
        check("8b. tenant isolation (School B cannot collect School A fee)",
              cross.status_code in (403, 404), f"status={cross.status_code}")
    else:
        check("8b. tenant isolation (skipped: no fee data)", False, "missing token/fee")

    # 9. Permission denial: teacher staff is blocked from fee mutations (write test)
    created = None
    staff_id = None
    created_staff_email = None
    if os.environ.get("ALLOW_WRITES") == "1":
        created = c.post(
            f"{API}/staff",
            headers=auth(token_a),
            json={
                "name": "QA Teacher",
                "email": f"qa.teacher.{suffix}@eduvault.in",
                "password": TENANT_PASSWORD,
                "role_label": "teacher",
                "subject": "Mathematics",
            },
        )
        if created.status_code in (200, 201):
            created_staff_email = f"qa.teacher.{suffix}@eduvault.in"
            staff_id = (created.json() or {}).get("id")
            t_login = login(created_staff_email, TENANT_PASSWORD, c)
            t_token = t_login.get("access_token", "")
            t_codes = ((t_login.get("school") or {}).get("permission_codes") or [])
            denied = c.post(
                f"{API}/fees",
                headers=auth(t_token),
                json={"student_id": 1, "amount_due": 100, "amount_paid": 0},
            )
            check("9a. permission denial (teacher cannot create fee invoice)",
                  denied.status_code == 403, f"status={denied.status_code}")
            denied2 = c.post(f"{API}/fees/1/collect", headers=auth(t_token),
                             json={"amount": 100, "payment_mode": "UPI"})
            check("9b. permission denial (teacher cannot collect fees)",
                  denied2.status_code == 403 and "fees.collect" not in t_codes,
                  f"status={denied2.status_code} codes={t_codes}")

            # 9c. Disabled account -> 403
            if staff_id:
                c.put(f"{API}/staff/{staff_id}", headers=auth(token_a), json={"is_active": False})
            dis = login(created_staff_email, TENANT_PASSWORD, c)
            check("9c. disabled account rejected (403)", dis.get("status") == 403, f"status={dis.get('status')}")
        else:
            check("9a. permission denial (staff create failed)", False, f"status={created.status_code}")

        # 10. Register a new school tenant (write test)
        reg_email = f"principal.{suffix}@newschool.in"
        reg = c.post(
            f"{API}/auth/register",
            json={
                "school_name": f"QA Public School {suffix}",
                "principal_name": "QA Principal",
                "email": reg_email,
                "password": TENANT_PASSWORD,
                "city": "Pune",
                "board": "CBSE",
            },
        )
        reg_body = reg.json() if reg.content else {}
        reg_roles = (reg_body.get("school") or {}).get("roles") or []
        check("10. register creates tenant + school_admin role",
              reg.status_code == 200 and "school_admin" in reg_roles,
              f"status={reg.status_code} roles={reg_roles}")
    else:
        print("SKIP  9a-9c, 10 (write tests disabled; set ALLOW_WRITES=1 to enable)")

    # 11. Logout revokes the refresh token
    if new_refresh:
        out = c.post(f"{API}/auth/logout", json={"refresh_token": new_refresh})
        after = c.post(f"{API}/auth/refresh", json={"refresh_token": new_refresh})
        check("11. logout revokes refresh token", out.status_code == 200 and after.status_code == 401,
              f"logout={out.status_code} refresh={after.status_code}")
    else:
        check("11. logout revokes refresh token (skipped)", False, "no refresh token")

    # cleanup
    if created_staff_email:
        staff_rows = c.get(f"{API}/staff", headers=auth(token_a))
        rows = (staff_rows.json() if staff_rows.content else {}).get("items") or []
        for row in rows:
            if row.get("email") == created_staff_email and row.get("id"):
                c.delete(f"{API}/staff/{row['id']}", headers=auth(token_a))
                break

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n{passed}/{total} checks passed")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
