"""Apply the canonical pricing ladder in `db/seed/plans.json` to the database.

The seed file is the source of truth; this script is the only thing that copies
it into `billing_plans`. It is deliberately *additive by code*:

- a plan whose `code` is in the seed file is updated field by field
- a plan the platform team created in Billing -> Plans is never touched
- nothing is ever deleted

`--dry-run` prints a field-by-field diff. Running it twice reports zero changes.
The legacy `enterprise` row (hidden, Rs 14,999) is only repaired: capability
flags that are missing from its stored limits are switched on, so re-activating
it cannot ship a plan with no theme editor.

Usage (from backend/):
    python scripts/sync_plan_catalogue.py --dry-run
    python scripts/sync_plan_catalogue.py
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core import billing as B  # noqa: E402
from app.core import plans as P  # noqa: E402
from app.core.audit import write_audit  # noqa: E402
from app.db.database import SessionLocal  # noqa: E402
from app.models.models import BillingPlan  # noqa: E402

SEED_FILE = Path(__file__).resolve().parents[1] / "app" / "db" / "seed" / "plans.json"

# Fields the sync owns. `code`, `is_active` and `id` are intentionally absent:
# a platform admin's activation choice must survive a catalogue sync.
FIELDS: Tuple[str, ...] = (
    "name",
    "description",
    "price_minor",
    "currency",
    "billing_cycle",
    "features_json",
    "not_included_json",
    "limits_json",
    "modules_json",
    "custom_price",
    "is_featured",
    "is_public",
    "sort_order",
)

LEGACY_ENTERPRISE = "enterprise"


def load_seed() -> List[Dict[str, Any]]:
    data = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    items = data.get("plans") if isinstance(data, dict) else data
    return [item for item in (items or []) if str(item.get("code") or "").strip()]


def seed_values(item: Dict[str, Any]) -> Dict[str, Any]:
    code = str(item["code"]).strip().lower()
    limits = P.normalize_limits(item.get("limits") or P.default_limits_for_code(code))
    return {
        "name": str(item.get("name") or code.title()),
        "description": str(item.get("description") or ""),
        "price_minor": B.to_minor(item.get("price")),
        "currency": "INR",
        "billing_cycle": str(item.get("billing_cycle") or "monthly"),
        "features_json": json.dumps(list(item.get("features") or []), ensure_ascii=False),
        "not_included_json": json.dumps(list(item.get("not_included") or []), ensure_ascii=False),
        "limits_json": P.dump_limits(limits),
        "modules_json": P.dump_modules(item.get("modules") or {}),
        "custom_price": bool(item.get("custom_price", False)),
        "is_featured": bool(item.get("is_featured", False)),
        "is_public": bool(item.get("is_public", True)),
        "sort_order": int(item.get("sort_order") or 100),
    }


def comparable(field: str, value: Any) -> Any:
    if field.endswith("_json"):
        try:
            parsed = json.loads(value or "null")
        except (TypeError, ValueError):
            return value
        # Compare what the app resolves, not the raw document: "{}" and
        # {"all": [], "by_category": {}} mean the same "use the category bundle".
        if field == "limits_json":
            return P.normalize_limits(parsed or {})
        if field == "modules_json":
            return P.normalize_modules(parsed)
        return parsed
    return value


def describe(field: str, old: Any, new: Any) -> List[str]:
    before = comparable(field, old)
    after = comparable(field, new)
    if isinstance(before, dict) and isinstance(after, dict) and field.endswith("_json"):
        return [
            f"{field}.{key}: {before.get(key)!r} -> {after.get(key)!r}"
            for key in sorted(set(before) | set(after))
            if before.get(key) != after.get(key)
        ]
    if isinstance(before, list) and isinstance(after, list) and field.endswith("_json"):
        added = [x for x in after if x not in before]
        removed = [x for x in before if x not in after]
        out = []
        if added:
            out.append(f"{field} + {added!r}")
        if removed:
            out.append(f"{field} - {removed!r}")
        return out
    return [f"{field}: {before!r} -> {after!r}"]


def diff_plan(plan: BillingPlan, values: Dict[str, Any]) -> Dict[str, Any]:
    """Fields whose stored value differs from the seed, and why."""
    changed: Dict[str, Any] = {}
    for field in FIELDS:
        current = getattr(plan, field, None)
        wanted = values[field]
        if comparable(field, current) != comparable(field, wanted):
            changed[field] = wanted
    return changed


def repair_legacy_enterprise(db) -> Tuple[Dict[str, Any], List[str]]:
    """Switch on capability flags the legacy row never stored.

    Old rows are missing the newer flags entirely, so `parse_limits` fell back to
    "off" and re-activating Rs 14,999 shipped a plan with no theme editor.
    """
    row = db.query(BillingPlan).filter(BillingPlan.code == LEGACY_ENTERPRISE).first()
    if row is None:
        return {}, []
    try:
        raw = json.loads(getattr(row, "limits_json", None) or "{}")
    except (TypeError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        return {}, []
    missing = [key for key in P.FEATURE_KEYS if key not in raw]
    if not missing:
        return {}, []
    resolved = P.parse_limits(raw, {})
    for key in missing:
        resolved[key] = True
    return {"limits_json": P.dump_limits(resolved)}, [f"flags enabled: {missing!r}"]


def _is_full_snapshot(raw: Any) -> bool:
    """A stored override that spells out every quota *and* flag.

    Overrides are meant to be deltas ("this client gets +2 seats"). A complete
    map is what the old assignment code wrote from `SAFE_DEFAULTS`, and it froze
    the tenant: later plan edits (e.g. turning the theme editor on) never landed.
    """
    try:
        src = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return False
    if not isinstance(src, dict):
        return False
    keys = set(src)
    return set(P.QUOTA_KEYS).issubset(keys) and set(P.FEATURE_KEYS).issubset(keys)


def repair_client_overrides(db, dry_run: bool) -> List[str]:
    """Replace per-client limit snapshots with deltas so the plan governs.

    A full snapshot is a legacy artifact of the old assignment code; its values
    are today's effective limits, so nothing a client can *use* changes — only
    future plan edits now reach them. Partial overrides (a real negotiation) are
    left untouched.
    """
    from app.models.models import ClientSubscription, School

    notes: List[str] = []
    for sub in db.query(ClientSubscription).all():
        if not _is_full_snapshot(getattr(sub, "limits_json", None)):
            continue
        plan = (
            db.query(BillingPlan).filter(BillingPlan.id == sub.plan_id).first()
            if sub.plan_id
            else None
        )
        if plan is None:
            continue
        school = db.query(School).filter(School.id == sub.school_id).first()
        who = (getattr(school, "email", "") or f"school #{sub.school_id}") if school else str(sub.school_id)
        notes.append(f"- {who}: full limit snapshot cleared (plan {plan.code} now governs)")
        if not dry_run:
            sub.limits_json = "{}"
    return notes


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="report changes without writing")
    ap.add_argument("--only", default="", help="sync a single plan code")
    ap.add_argument(
        "--skip-client-overrides",
        action="store_true",
        help="leave per-client limit snapshots untouched",
    )
    args = ap.parse_args()

    seed = load_seed()
    if args.only:
        wanted = args.only.strip().lower()
        seed = [item for item in seed if str(item["code"]).strip().lower() == wanted]
        if not seed:
            print(f"no seed plan with code {wanted!r}", file=sys.stderr)
            return 1

    db = SessionLocal()
    created = updated = untouched = 0
    try:
        for item in seed:
            code = str(item["code"]).strip().lower()
            values = seed_values(item)
            row = db.query(BillingPlan).filter(BillingPlan.code == code).first()
            if row is None:
                print(f"+ {code}: create ({values['name']})")
                created += 1
                if args.dry_run:
                    continue
                db.add(
                    BillingPlan(
                        code=code,
                        is_active=True,
                        **values,
                    )
                )
                db.flush()
                write_audit(
                    db,
                    "billing.plan.catalog_synced",
                    target=code,
                    meta={"action": "create", "fields": sorted(values)},
                )
                continue
            changed = diff_plan(row, values)
            if not changed:
                untouched += 1
                continue
            updated += 1
            print(f"~ {code}: {len(changed)} field(s)")
            for field, wanted in changed.items():
                for line in describe(field, getattr(row, field, None), wanted):
                    print(f"    {line}")
            if args.dry_run:
                continue
            for field, wanted in changed.items():
                setattr(row, field, wanted)
            db.flush()
            write_audit(
                db,
                "billing.plan.catalog_synced",
                target=code,
                meta={"action": "update", "fields": sorted(changed)},
            )

        legacy_changed, notes = repair_legacy_enterprise(db)
        if legacy_changed:
            updated += 1
            print(f"~ {LEGACY_ENTERPRISE}: legacy flags repaired")
            for note in notes:
                print(f"    {note}")
            if not args.dry_run:
                row = (
                    db.query(BillingPlan)
                    .filter(BillingPlan.code == LEGACY_ENTERPRISE)
                    .first()
                )
                if row is not None:
                    for field, wanted in legacy_changed.items():
                        setattr(row, field, wanted)
                    db.flush()
                    write_audit(
                        db,
                        "billing.plan.catalog_synced",
                        target=LEGACY_ENTERPRISE,
                        meta={"action": "repair_flags"},
                    )

        if not args.skip_client_overrides:
            notes = repair_client_overrides(db, args.dry_run)
            if notes:
                print("~ per-client limit snapshots")
                for note in notes:
                    print(f"    {note}")
                updated += len(notes)
                if not args.dry_run:
                    write_audit(
                        db,
                        "billing.plan.catalog_synced",
                        target="client_subscriptions",
                        meta={"action": "compact_overrides", "count": len(notes)},
                    )

        if args.dry_run:
            db.rollback()
        else:
            db.commit()
    finally:
        db.close()

    mode = "dry-run" if args.dry_run else "applied"
    print(f"{mode}: {created} created, {updated} updated, {untouched} already in sync")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
