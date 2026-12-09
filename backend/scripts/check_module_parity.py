"""Guard: the module surfaces agree with each other.

Four places describe "what a client can open":

    db/seed FeatureModule rows   (DEFAULT_MODULES in api/v1/features.py)
    category bundles             (BASE_MODULES + _STRUCTURE in core/catalog.py)
    plugin contracts             (PLUGIN_MANIFESTS in core/plugin_registry.py)
    plan entitlements            (FEATURE_FIELDS / MODULE_REQUIRES in core/plans.py)

A key that exists in one and not the other is either a sidebar item with no
plugin contract (untestable) or a plan flag that can never be switched on.
Stdlib only (`ast`), so the CI lint job needs no app dependencies.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "backend" / "app"

FEATURES = APP / "api" / "v1" / "features.py"
CATALOG = APP / "core" / "catalog.py"
PLUGINS = APP / "core" / "plugin_registry.py"
PLANS = APP / "core" / "plans.py"
SEED = APP / "db" / "auth_seed.py"

# Modules that are intentionally row-only (no plugin contract to self-test):
# a dashboard page with no API of its own.
CORE_ONLY = {"overview"}


def parse(path: Path) -> ast.Module:
    return ast.parse(path.read_text(encoding="utf-8"), filename=str(path))


def literals(path: Path) -> dict[str, ast.AST]:
    """Every module-level `NAME = <value>` assignment (incl. annotated)."""
    out: dict[str, ast.AST] = {}
    for node in parse(path).body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    out[target.id] = node.value
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            out[node.target.id] = node.value
    return out


def const(value: ast.AST) -> list[str] | str | None:
    if isinstance(value, ast.Constant) and isinstance(value.value, str):
        return value.value
    if isinstance(value, (ast.List, ast.Tuple)):
        return [e.value for e in value.elts if isinstance(e, ast.Constant) and isinstance(e.value, str)]
    return None


def dict_keys(node: ast.AST) -> list[str]:
    if not isinstance(node, ast.Dict):
        return []
    return [k.value for k in node.keys if isinstance(k, ast.Constant) and isinstance(k.value, str)]


def dict_value(node: ast.AST, key: str) -> ast.AST | None:
    if not isinstance(node, ast.Dict):
        return None
    for k, v in zip(node.keys, node.values):
        if isinstance(k, ast.Constant) and k.value == key:
            return v
    return None


def seed_registry() -> list[str]:
    node = literals(FEATURES).get("DEFAULT_MODULES")
    if not isinstance(node, (ast.List, ast.Tuple)):
        raise SystemExit("check_module_parity: DEFAULT_MODULES not found")
    keys = []
    for item in node.elts:
        key = dict_value(item, "module_key")
        if isinstance(key, ast.Constant) and isinstance(key.value, str):
            keys.append(key.value)
    return keys


def category_modules() -> dict[str, list[str]]:
    names = literals(CATALOG)
    base = const(names.get("BASE_MODULES")) or []
    structure = names.get("_STRUCTURE")
    out: dict[str, list[str]] = {}
    if not isinstance(structure, ast.Dict):
        raise SystemExit("check_module_parity: _STRUCTURE not found")
    for key, value in zip(structure.keys, structure.values):
        if not (isinstance(key, ast.Constant) and isinstance(key.value, str)):
            continue
        declared = const(dict_value(value, "module_keys")) or []
        out[key.value] = list(base) + list(declared)
    return out


def manifest_modules() -> dict[str, list[str]]:
    node = literals(PLUGINS).get("PLUGIN_MANIFESTS")
    if not isinstance(node, ast.Dict):
        raise SystemExit("check_module_parity: PLUGIN_MANIFESTS not found")
    out: dict[str, list[str]] = {}
    for key, value in zip(node.keys, node.values):
        if isinstance(key, ast.Constant) and isinstance(key.value, str):
            out[key.value] = const(dict_value(value, "permissions")) or []
    return out


def permission_codes() -> set[str]:
    node = literals(SEED).get("PERMISSION_CATALOG")
    if not isinstance(node, (ast.List, ast.Tuple)):
        raise SystemExit("check_module_parity: PERMISSION_CATALOG not found")
    codes = set()
    for item in node.elts:
        if isinstance(item, ast.Tuple) and item.elts and isinstance(item.elts[0], ast.Constant):
            codes.add(str(item.elts[0].value))
    return codes


def plan_flags() -> tuple[set[str], dict[str, str]]:
    names = literals(PLANS)
    features = names.get("FEATURE_FIELDS")
    requires = names.get("MODULE_REQUIRES")
    fields = set(dict_keys(features)) if features is not None else set()
    requires_map: dict[str, str] = {}
    if isinstance(requires, ast.Dict):
        for k, v in zip(requires.keys, requires.values):
            if isinstance(k, ast.Constant) and isinstance(v, ast.Constant):
                requires_map[str(k.value)] = str(v.value)
    if not fields:
        raise SystemExit("check_module_parity: FEATURE_FIELDS not found")
    return fields, requires_map


def module_permissions_from_api() -> dict[str, str]:
    """module_key -> declared `permission` from the DEFAULT_MODULES seed."""
    node = literals(FEATURES).get("DEFAULT_MODULES")
    out: dict[str, str] = {}
    if not isinstance(node, (ast.List, ast.Tuple)):
        return out
    for item in node.elts:
        key = dict_value(item, "module_key")
        perm = dict_value(item, "permission")
        if isinstance(key, ast.Constant) and isinstance(perm, ast.Constant):
            out[str(key.value)] = str(perm.value or "")
    return out


def main() -> int:
    registry = seed_registry()
    manifests = manifest_modules()
    categories = category_modules()
    codes = permission_codes()
    fields, requires = plan_flags()
    legacy_flags = set()
    perms_node = literals(APP / "core" / "perm_codes.py").get("LEGACY_PERM_TO_CODES")
    if isinstance(perms_node, ast.Dict):
        legacy_flags = {str(k.value) for k in perms_node.keys if isinstance(k, ast.Constant)}

    errors: list[str] = []
    registry_set = set(registry)

    dupes = [k for k in registry_set if registry.count(k) > 1]
    if dupes:
        errors.append("DUPLICATE module_key in DEFAULT_MODULES: " + ", ".join(sorted(dupes)))

    # 1. Every manifest belongs to a seeded sidebar row.
    for key in sorted(manifests):
        if key not in registry_set:
            errors.append(f"PLUGIN_MANIFESTS[{key!r}] has no FeatureModule seed row")

    # 2. Every seeded row has a plugin contract (or is an explicit core-only page).
    for key in registry:
        if key not in manifests and key not in CORE_ONLY:
            errors.append(f"module {key!r} has no PLUGIN_MANIFESTS entry")

    # 3. Every category bundle references real modules.
    for category, keys in sorted(categories.items()):
        for key in keys:
            if key not in registry_set:
                errors.append(f"category {category!r} bundles unknown module {key!r}")

    # 4. Manifest permissions exist in the catalogue.
    for key, perms in sorted(manifests.items()):
        unknown = [p for p in perms if p not in codes]
        if unknown:
            errors.append(f"PLUGIN_MANIFESTS[{key!r}] declares unknown codes: {', '.join(unknown)}")

    # 5. Registry `permission` values are real (flag or code).
    for key, perm in sorted(module_permissions_from_api().items()):
        if perm and perm not in codes and perm not in legacy_flags:
            errors.append(f"module {key!r} permission {perm!r} is neither a code nor a legacy flag")

    # 6. Plan wiring points at real modules.
    for key, flag in sorted(requires.items()):
        if key not in registry_set:
            errors.append(f"MODULE_REQUIRES[{key!r}] is not a seeded module")
        if flag not in fields:
            errors.append(f"MODULE_REQUIRES[{key!r}] points at unknown feature field {flag!r}")

    if errors:
        print("module parity FAILED:")
        for err in errors:
            print("  -", err)
        return 1

    print(
        f"module parity OK ({len(registry)} modules, {len(manifests)} manifests, "
        f"{len(categories)} categories, {len(codes)} codes)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
