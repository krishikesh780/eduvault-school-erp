"""Guard: RBAC has ONE source of truth.

Fails when a second copy of the role/permission map reappears, or when a guard
asks for a permission that does not exist in the catalogue:

1. `DESIGNATION_PRESETS` (or any hand-written role -> flags dict) outside
   `core/perm_codes.py` and `db/auth_seed.py`.
2. A role name string used as business logic (`if role == "teacher"`).
3. A `require_*perm("...")` / `require_admin_any("...")` code that is neither in
   `PERMISSION_CATALOG` nor a known legacy flag.
4. A permission code granted by a system role but missing from the catalogue.

Stdlib only (`ast`), so the CI lint job needs no app dependencies.
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
APP = BACKEND / "app"
FRONTEND_SRC = ROOT / "frontend" / "src"
SEED = APP / "db" / "auth_seed.py"
PERM_CODES = APP / "core" / "perm_codes.py"
FEATURES = APP / "api" / "v1" / "features.py"
PANELS = APP / "api" / "v1" / "panels.py"

# The auth payload used to ship a `permissions` boolean map next to
# `permission_codes`. Reading it again is the regression this guard catches.
# Role/member/`form` lists are a different thing and stay allowed.
LEGACY_ACCOUNT_READ = re.compile(
    r"\b(school|me|account|profile|session)\s*\??\s*\.\s*permissions\b"
)

# Files that are *allowed* to name roles / own the mapping.
OWNERS = {
    "app/db/auth_seed.py",
    "app/core/perm_codes.py",
}

GUARD_FUNCS = {
    "require_school_perm",
    "require_school_perm_school",
    "require_school_codes_school",
    "require_admin_perm",
    "require_admin_any",
}

RISKY_ROLE_KEYS = {
    "role", "role_label", "role_id", "designation", "role_name", "tenant_role",
}

# `School.role`/`account_type` are platform-tier markers (`super_admin` runs the
# platform console, `owner` is the tenant account owner) — not RBAC role slugs.
PLATFORM_MARKERS = {"super_admin", "owner"}


def rel(path: Path) -> str:
    return path.relative_to(BACKEND).as_posix()


def module_ast(path: Path) -> ast.Module:
    return ast.parse(path.read_text(encoding="utf-8"), filename=str(path))


def const_list(node: ast.AST) -> list[str]:
    """`["a", "b"]` (or a Name bound to one) -> ['a', 'b']."""
    if isinstance(node, ast.Name):
        bound = NAMES.get(node.id)
        return const_list(bound) if bound is not None else []
    if isinstance(node, (ast.List, ast.Tuple)):
        return [e.value for e in node.elts if isinstance(e, ast.Constant) and isinstance(e.value, str)]
    return []


NAMES: dict[str, ast.AST] = {}


def load_seed() -> tuple[set[str], dict[str, list[str]]]:
    tree = module_ast(SEED)
    catalog: set[str] = set()
    roles: dict[str, list[str]] = {}
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    NAMES[target.id] = node.value
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            NAMES[node.target.id] = node.value
    catalog_node = NAMES.get("PERMISSION_CATALOG")
    if not isinstance(catalog_node, (ast.List, ast.Tuple)):
        raise SystemExit("check_rbac_consistency: PERMISSION_CATALOG is not a literal list")
    for item in catalog_node.elts:
        if isinstance(item, ast.Tuple) and item.elts and isinstance(item.elts[0], ast.Constant):
            catalog.add(str(item.elts[0].value))
    roles_node = NAMES.get("SYSTEM_ROLES")
    if not isinstance(roles_node, ast.Dict):
        raise SystemExit("check_rbac_consistency: SYSTEM_ROLES is not a literal dict")
    for key, value in zip(roles_node.keys, roles_node.values):
        if not (isinstance(key, ast.Constant) and isinstance(value, ast.Tuple)):
            continue
        perms = const_list(value.elts[1]) if len(value.elts) > 1 else []
        roles[str(key.value)] = perms
    return catalog, roles


def load_flags() -> set[str]:
    tree = module_ast(PERM_CODES)
    for node in tree.body:
        if isinstance(node, ast.AnnAssign) and getattr(node.target, "id", "") == "LEGACY_PERM_TO_CODES":
            return {
                str(k.value)
                for k in (node.value.keys if isinstance(node.value, ast.Dict) else [])
                if isinstance(k, ast.Constant)
            }
    raise SystemExit("check_rbac_consistency: LEGACY_PERM_TO_CODES not found")


def called_guard_args(tree: ast.Module) -> list[tuple[str, str, int]]:
    """(func, literal-arg, lineno) for every guard decorator call."""
    out: list[tuple[str, str, int]] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Name):
            continue
        name = node.func.id
        if name not in GUARD_FUNCS:
            continue
        for arg in node.args:
            if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                out.append((name, arg.value, node.lineno))
    return out


def role_literal_comparisons(tree: ast.Module) -> list[tuple[str, int]]:
    """`x.role == "teacher"` / `{"teacher": ...}` keyed by a role field."""
    hits: list[tuple[str, int]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Compare) and isinstance(node.left, ast.Attribute):
            if node.left.attr in RISKY_ROLE_KEYS:
                for comp in node.comparators:
                    if isinstance(comp, ast.Constant) and isinstance(comp.value, str):
                        hits.append((comp.value, node.lineno))
        elif isinstance(node, ast.Compare) and isinstance(node.left, ast.Name):
            if node.left.id in RISKY_ROLE_KEYS:
                for comp in node.comparators:
                    if isinstance(comp, ast.Constant) and isinstance(comp.value, str):
                        hits.append((comp.value, node.lineno))
    return hits


def panel_permissions() -> list[tuple[str, int]]:
    """(permission, lineno) for every non-empty `PANEL_SEED.permission`."""
    tree = module_ast(PANELS)
    out: list[tuple[str, int]] = []
    for node in tree.body:
        if isinstance(node, ast.AnnAssign):
            target, value = node.target, node.value
        elif isinstance(node, ast.Assign):
            target = node.targets[0] if node.targets else None
            value = node.value
        else:
            continue
        if getattr(target, "id", "") != "PANEL_SEED":
            continue
        for elt in getattr(value, "elts", []):
            if not isinstance(elt, ast.Dict):
                continue
            for k, v in zip(elt.keys, elt.values):
                if (
                    isinstance(k, ast.Constant)
                    and k.value == "permission"
                    and isinstance(v, ast.Constant)
                    and isinstance(v.value, str)
                    and v.value
                ):
                    out.append((v.value, v.lineno))
    return out


def legacy_frontend_reads() -> list[tuple[str, int, str]]:
    """`school?.permissions` style reads of the dropped auth mirror."""
    hits: list[tuple[str, int, str]] = []
    if not FRONTEND_SRC.is_dir():
        return hits
    for path in sorted(FRONTEND_SRC.rglob("*")):
        if path.suffix not in {".js", ".jsx", ".ts", ".tsx"}:
            continue
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            match = LEGACY_ACCOUNT_READ.search(line)
            if match:
                hits.append((path.relative_to(ROOT).as_posix(), lineno, match.group(0)))
    return hits


def main() -> int:
    catalog, roles = load_seed()
    flags = load_flags()
    errors: list[str] = []

    # 1. Catalogue integrity: every role's codes exist.
    for slug, codes in roles.items():
        unknown = [c for c in codes if c not in catalog]
        if unknown:
            errors.append(f"SYSTEM_ROLES[{slug!r}] grants unknown codes: {', '.join(unknown)}")
        if not codes:
            errors.append(f"SYSTEM_ROLES[{slug!r}] grants no codes")

    tenant_roles = [s for s in roles if not s.startswith("platform_")]
    platform_roles = [s for s in roles if s.startswith("platform_")]
    if not tenant_roles:
        errors.append("no tenant system roles defined")
    if not platform_roles:
        errors.append("no platform system roles defined")

    # 2. No second copy of the role -> flags map, no role-name business logic.
    for path in sorted(APP.rglob("*.py")):
        key = rel(path)
        try:
            tree = module_ast(path)
        except SyntaxError as exc:  # pragma: no cover
            errors.append(f"{key}: cannot parse ({exc})")
            continue
        for node in tree.body:
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id in {"DESIGNATION_PRESETS", "SCHOOL_ROLE_PRESETS", "ROLE_PERM_PRESETS"}:
                        if not isinstance(node.value, ast.Dict):
                            continue  # derived from the catalogue — fine
                        if key in OWNERS:
                            continue
                        errors.append(
                            f"{key}: role preset map {target.id} is a second source of truth"
                        )
        if key in OWNERS:
            continue
        for literal, line in role_literal_comparisons(tree):
            if literal in PLATFORM_MARKERS:
                continue
            if literal in roles:
                errors.append(
                    f"{key}:{line}: business logic compares against the role name {literal!r} "
                    "(use a permission code)"
                )

    # 3. Every guard argument exists.
    for path in sorted(APP.rglob("*.py")):
        try:
            tree = module_ast(path)
        except SyntaxError:  # pragma: no cover
            continue
        for func, value, line in called_guard_args(tree):
            if value in catalog or value in flags:
                continue
            errors.append(f"{rel(path)}:{line}: {func}({value!r}) is not a known permission code or flag")

    # 4. Feature registry permissions resolve.
    try:
        tree = module_ast(FEATURES)
        for node in ast.walk(tree):
            if isinstance(node, ast.Dict):
                keys = [k.value for k in node.keys if isinstance(k, ast.Constant)]
                if "module_key" not in keys or "permission" not in keys:
                    continue
                for k, v in zip(node.keys, node.values):
                    if (
                        isinstance(k, ast.Constant)
                        and k.value == "permission"
                        and isinstance(v, ast.Constant)
                        and v.value
                        and v.value not in flags
                        and v.value not in catalog
                    ):
                        errors.append(
                            f"app/api/v1/features.py: module permission {v.value!r} is unknown"
                        )
    except SyntaxError:  # pragma: no cover
        errors.append("app/api/v1/features.py: cannot parse")

    # 5. Admin panels gate on catalogue codes, never a legacy flag or a role name.
    try:
        for code, line in panel_permissions():
            if code in catalog:
                continue
            errors.append(
                f"app/api/v1/panels.py:{line}: panel permission {code!r} is not a catalogue code"
            )
    except SyntaxError:  # pragma: no cover
        errors.append("app/api/v1/panels.py: cannot parse")

    # 6. The frontend must not read the retired `permissions` boolean mirror.
    for path, line, snippet in legacy_frontend_reads():
        errors.append(f"{path}:{line}: reads the retired auth mirror `{snippet}` (use permission codes)")

    if errors:
        print("rbac consistency FAILED:")
        for err in errors:
            print("  -", err)
        return 1

    print(
        f"rbac consistency OK ({len(catalog)} codes, "
        f"{len(roles)} system roles, {len(flags)} legacy flags)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
