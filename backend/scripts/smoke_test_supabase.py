"""End-to-end smoke test against the running backend (Supabase Postgres)."""
import json
import os
import time
import urllib.error
import urllib.request

BASE = os.getenv("SMOKE_BASE", "http://127.0.0.1:8020")
SCHOOL_EMAIL = os.getenv("SMOKE_SCHOOL_EMAIL", "")
SCHOOL_PASSWORD = os.getenv("SMOKE_SCHOOL_PASSWORD", "")
ADMIN_EMAIL = os.getenv("SMOKE_ADMIN_EMAIL", "")
ADMIN_PASSWORD = os.getenv("SMOKE_ADMIN_PASSWORD", "")
results = []


def call(method, path, body=None, token=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    start = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            payload = resp.read().decode()
            return resp.status, json.loads(payload) if payload else None, round((time.time() - start) * 1000)
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode()[:200], round((time.time() - start) * 1000)


def check(name, ok, detail=""):
    results.append((name, ok, detail))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)))


# health
st, body, ms = call("GET", "/health")
check("health", st == 200 and body.get("database") == "postgresql" and body.get("db_status") == "ok", body)

if not (SCHOOL_EMAIL and SCHOOL_PASSWORD and ADMIN_EMAIL and ADMIN_PASSWORD):
    raise SystemExit(
        "SMOKE_SCHOOL_EMAIL, SMOKE_SCHOOL_PASSWORD, SMOKE_ADMIN_EMAIL and "
        "SMOKE_ADMIN_PASSWORD must be set in the environment."
    )

# login school A
st, body, ms = call("POST", "/api/v1/auth/login", {"email": SCHOOL_EMAIL, "password": SCHOOL_PASSWORD})
token_a = body.get("access_token") if isinstance(body, dict) else None
check("login school A", st == 200 and bool(token_a), body)
print("   login ms:", ms)

# login super admin
st, body, ms = call("POST", "/api/v1/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
token_admin = body.get("access_token") if isinstance(body, dict) else None
check("login super admin", st == 200 and bool(token_admin), body)

st, body, ms = call("GET", "/api/v1/auth/me", token=token_a)
check("auth/me", st == 200 and body.get("email") == SCHOOL_EMAIL, body)

st, body, ms = call("GET", "/api/v1/dashboard/summary", token=token_a)
check("dashboard summary", st == 200 and "students" in json.dumps(body).lower(), body)
print("   dashboard ms:", ms)

st, body, ms = call("GET", "/api/v1/students?page=1&page_size=5", token=token_a)
total = body.get("pagination", {}).get("total", 0) if isinstance(body, dict) else 0
check("students list", st == 200 and total > 0, body if st != 200 else total)

st, body, ms = call("GET", "/api/v1/fees", token=token_a)
check("fees register", st == 200 and len(body.get("items", body.get("rows", []))) > 0, str(body)[:160])

st, body, ms = call("GET", "/api/v1/admissions", token=token_a)
check("admissions", st == 200, str(body)[:160])

st, body, ms = call("GET", "/api/v1/notices", token=token_a)
check("notices", st == 200 and body.get("items") is not None, str(body)[:160])

st, body, ms = call("GET", "/api/v1/public/school/delhi-public-international-academy")
site = body.get("website", body) if isinstance(body, dict) else {}
check("public website", st == 200 and site.get("slug") == "delhi-public-international-academy", str(body)[:160])

# write test: create notice on Postgres, verify, then delete
st, created, ms = call(
    "POST",
    "/api/v1/notices",
    {"title": "Supabase migration smoke test", "category": "General", "body": "auto-deleted", "is_public": False},
    token=token_a,
)
check("notice create (write)", st == 200 and created.get("id"), created)
if st == 200 and isinstance(created, dict) and created.get("id"):
    st2, body2, _ = call("DELETE", "/api/v1/notices/%s" % created["id"], token=token_a)
    check("notice delete (write)", st2 in (200, 204), body2)

# super admin db overview now reports PostgreSQL
st, body, ms = call("GET", "/api/v1/website/admin/db-overview", token=token_admin)
check(
    "super admin db-overview",
    st == 200 and isinstance(body, dict) and body.get("engine") == "PostgreSQL" and body.get("tables", {}).get("students", 0) > 0,
    str(body)[:200],
)

failed = [r for r in results if not r[1]]
print("\n%d/%d passed" % (len(results) - len(failed), len(results)))
if failed:
    raise SystemExit(1)
