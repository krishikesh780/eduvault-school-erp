"""End-to-end smoke test against the running backend (Supabase Postgres)."""
import json
import os
import time
import urllib.error
import urllib.request

BASE = os.getenv("SMOKE_BASE", "http://127.0.0.1:8020")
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

st, body, ms = call("GET", "/ready")
check("ready", st == 200 and isinstance(body, dict) and body.get("status") == "ready", body)

st, body, ms = call("GET", "/api/v1/public/website-samples")
samples = body.get("samples") if isinstance(body, dict) else None
classics = {"emerald", "crimson", "royal", "indigo", "smartweb-platform"}
catalog = [
    row for row in (samples or [])
    if isinstance(row, dict) and str(row.get("id") or "") not in classics
]
laid_out = [
    row for row in catalog
    if isinstance(row.get("design"), dict) and row["design"].get("programme_layout")
]
check(
    "catalog theme layouts",
    st == 200 and isinstance(samples, list) and catalog and len(laid_out) == len(catalog),
    {"catalog": len(catalog), "with_layout": len(laid_out)},
)

# A Super Admin can hide a shipped theme from the public list. Preview still
# has to serve the uniqueness layout for those keys.
for key in ("tax-ledger", "school-heritage", "food-tiffin", "pg-rooms"):
    st, body, ms = call("GET", "/api/v1/public/theme-samples/" + key)
    website = body.get("website") if isinstance(body, dict) else None
    design = website.get("theme_design") if isinstance(website, dict) else None
    check(
        "theme preview " + key,
        st == 200 and isinstance(design, dict) and bool(design.get("programme_layout")),
        {"status": st, "layout": (design or {}).get("programme_layout") if isinstance(design, dict) else None},
    )

if ADMIN_EMAIL and ADMIN_PASSWORD:
    # login super admin
    st, body, ms = call("POST", "/api/v1/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    token_admin = body.get("access_token") if isinstance(body, dict) else None
    check("login super admin", st == 200 and bool(token_admin), body)

    # super admin db overview reports PostgreSQL
    st, body, ms = call("GET", "/api/v1/website/admin/db-overview", token=token_admin)
    check(
        "super admin db-overview",
        st == 200 and isinstance(body, dict) and body.get("engine") == "PostgreSQL",
        str(body)[:200],
    )
else:
    print("SKIP admin checks: SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD are not set")

failed = [r for r in results if not r[1]]
print("\n%d/%d passed" % (len(results) - len(failed), len(results)))
if failed:
    raise SystemExit(1)
