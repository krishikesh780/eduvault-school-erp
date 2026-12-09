"""Guard: the frontend category catalog must match the backend one.

A category that exists on the backend but not in `frontend/src/lib/siteCategories.js`
silently loses its picker entry, its copy maps and — before this guard — its public
URL prefix, which bounced the client dashboard preview to `/dashboard`.

Runs with the standard library only, from any working directory.
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND_CATEGORIES = ROOT / "backend" / "app" / "core" / "site_categories.py"
FRONTEND_CATEGORIES = ROOT / "frontend" / "src" / "lib" / "siteCategories.js"
SITE_ROUTES = ROOT / "frontend" / "src" / "lib" / "siteRoutes.js"

# Must match RESERVED_SEGMENTS in siteRoutes.js: a category can never slugify to
# one of these, because those first path segments already belong to the app.
RESERVED = {
  "__", "admin", "ai-website-builder", "api", "assets", "admissions",
  "attendance", "automation", "dashboard", "fees", "inquiries", "login",
  "module", "notices", "preview", "reset-password", "site", "staff", "students",
  "theme-preview", "uploads", "website", "website-setup", "website-themes",
}


def backend_keys() -> list[str]:
    """Parse `CATEGORIES` without importing the app (no FastAPI needed)."""
    tree = ast.parse(BACKEND_CATEGORIES.read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.AnnAssign) and getattr(node.target, "id", "") == "CATEGORIES":
            node = node.value
        elif isinstance(node, ast.Assign) and any(
            getattr(t, "id", "") == "CATEGORIES" for t in node.targets
        ):
            node = node.value
        else:
            continue
        if not isinstance(node, ast.List):
            raise SystemExit("check_category_parity: CATEGORIES is not a list literal")
        keys = []
        for item in node.elts:
            if not isinstance(item, ast.Dict):
                raise SystemExit("check_category_parity: CATEGORIES entry is not a dict")
            for k, v in zip(item.keys, item.values):
                if (
                    isinstance(k, ast.Constant)
                    and k.value == "key"
                    and isinstance(v, ast.Constant)
                    and isinstance(v.value, str)
                ):
                    keys.append(v.value)
        return keys
    raise SystemExit("check_category_parity: CATEGORIES not found in site_categories.py")


def frontend_keys() -> list[str]:
    text = FRONTEND_CATEGORIES.read_text(encoding="utf-8")
    block = re.search(r"SITE_CATEGORIES\s*=\s*\[(.*?)\];", text, re.S)
    if not block:
        raise SystemExit("check_category_parity: SITE_CATEGORIES not found")
    return re.findall(r"id:\s*'([^']+)'", block.group(1))


def slugify(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (value or "").strip().lower()).strip("-")


def main() -> int:
    back = backend_keys()
    front = frontend_keys()
    errors: list[str] = []

    missing = [k for k in back if k not in front]
    extra = [k for k in front if k not in back]
    if missing:
        errors.append(
            "missing from frontend/src/lib/siteCategories.js: " + ", ".join(missing)
        )
    if extra:
        errors.append(
            "not in backend site_categories.py: " + ", ".join(extra)
        )

    overrides = SITE_ROUTES.read_text(encoding="utf-8")
    for key in back:
        prefix = slugify(key)
        if not prefix:
            errors.append(f"category {key!r} slugifies to an empty prefix")
        elif prefix in RESERVED:
            errors.append(
                f"category {key!r} slugifies to reserved path {prefix!r} (see siteRoutes.js)"
            )
        elif f"{key}:" not in overrides:
            errors.append(
                f"category {key!r} has no entry in siteRoutes.js CATEGORY_PREFIXES"
            )

    if errors:
        print("category parity FAILED:")
        for e in errors:
            print("  -", e)
        return 1

    print(f"category parity OK ({len(back)} categories): " + ", ".join(back))
    return 0


if __name__ == "__main__":
    sys.exit(main())
