"""Verify Firebase identity path is active (prints no secrets)."""
import os
import sys

import httpx

BASE = (os.environ.get("SMOKE_BASE") or "http://127.0.0.1:8020").rstrip("/")
API = f"{BASE}/api/v1"


def login(email, pw):
    r = httpx.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=60)
    data = r.json() if r.content else {}
    return r.status_code, data


def main():
    email = os.environ.get("SMOKE_SCHOOL_EMAIL") or "dpia@eduvault.in"
    pw = os.environ.get("SMOKE_SCHOOL_PASSWORD") or ""
    if not pw:
        print("SMOKE_SCHOOL_PASSWORD is required")
        return 1
    st1, d1 = login(email, pw)
    print(f"login#1 status={st1} provider={(d1.get('school') or {}).get('auth_provider')}")
    st2, d2 = login(email, pw)
    print(f"login#2 status={st2} provider={(d2.get('school') or {}).get('auth_provider')}")
    ok = st1 == 200 and st2 == 200 and (d2.get("school") or {}).get("auth_provider") == "firebase"
    print("FIREBASE_PATH_ACTIVE" if ok else "FIREBASE_PATH_NOT_ACTIVE")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
