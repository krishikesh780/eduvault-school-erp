"""Verify a super admin login end to end (no secrets printed)."""
import os
import sys

import httpx

BASE = (os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8020").rstrip("/")
EMAIL = os.environ.get("ADMIN_EMAIL", "info.selectionaim@gmail.com")
PW = os.environ.get("ADMIN_PW", "")


def main():
    if not PW:
        print("set ADMIN_PW")
        return 2
    api = f"{BASE}/api/v1"
    r = httpx.post(f"{api}/auth/login", json={"email": EMAIL, "password": PW}, timeout=60)
    body = r.json() if r.content else {}
    school = body.get("school") or {}
    print(f"login={r.status_code} provider={school.get('auth_provider')} type={school.get('account_type')}")
    print(f"roles={school.get('roles')} codes={len(school.get('permission_codes') or [])}")
    tok = body.get("access_token")
    if not tok:
        return 1
    me = httpx.get(f"{api}/auth/me", headers={"Authorization": f"Bearer {tok}"}, timeout=30)
    print(f"me={me.status_code} email={(me.json() or {}).get('email')}")
    adm = httpx.get(f"{api}/website/admin/all", headers={"Authorization": f"Bearer {tok}"}, timeout=60)
    print(f"admin_endpoint={adm.status_code}")
    ok = r.status_code == 200 and school.get("account_type") == "team" and adm.status_code == 200
    print("SUPER_ADMIN_OK" if ok else "SUPER_ADMIN_FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
