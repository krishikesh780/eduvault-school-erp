"""Permanent tenant removal, driven by the live schema.

The old delete handler in `website.py` enumerated ~15 tables by hand. The product
grew to 42+ tenant tables, so a "deleted" client left rows behind in
`client_subscriptions`, `client_orders`, `billing_documents`, `roles`,
`website_reviews`, `lead_contacts`… and the email stayed taken because the login
row survived.

This module asks the database which tables are tenant-scoped and deletes from all
of them, so a new table added next month is covered without touching this file.
"""

from __future__ import annotations

import logging
from typing import Dict, Iterable, List, Set

import sqlalchemy as sa
from sqlalchemy.orm import Session

log = logging.getLogger("eduvault.tenant_purge")

# Rows that must outlive the tenant. `audit_logs` is the platform's record of
# what happened (including this very deletion) — wiping it would erase the
# evidence trail, so it is deliberately kept and only loses its FK by design
# (the column has no constraint).
PROTECTED_TABLES: Set[str] = {"schools", "audit_logs"}

# A child table can reference another tenant table (attendance -> students), and
# Postgres enforces that. Deleting in schema order would fail, so failed tables
# are retried a few times until a pass makes no progress.
_MAX_PASSES = 4


def tenant_scoped_tables(db: Session) -> List[str]:
    """Every table with a `school_id` column, from the live schema."""
    inspector = sa.inspect(db.get_bind())
    out: List[str] = []
    for table in inspector.get_table_names():
        if table in PROTECTED_TABLES:
            continue
        try:
            columns = {c["name"] for c in inspector.get_columns(table)}
        except Exception:  # noqa: BLE001 - a broken view must not stop the purge
            continue
        if "school_id" in columns:
            out.append(table)
    return out


def _subquery_delete(db: Session, table: str, key: str, outer: str, school_id: int) -> int:
    """Delete rows in `table` whose `key` points at a tenant-owned `outer` row."""
    sql = sa.text(
        f"DELETE FROM {table} "
        f"WHERE {key} IN (SELECT id FROM {outer} WHERE school_id = :sid)"
    )
    with db.begin_nested():
        result = db.execute(sql, {"sid": int(school_id)})
        return int(result.rowcount or 0)


def _delete_by_school(db: Session, table: str, school_id: int) -> int:
    with db.begin_nested():
        result = db.execute(
            sa.text(f"DELETE FROM {table} WHERE school_id = :sid"), {"sid": int(school_id)}
        )
        return int(result.rowcount or 0)


def purge_tenant(db: Session, school_id: int) -> Dict[str, object]:
    """Delete one client and everything that belongs to it. Caller commits.

    Returns a summary so the caller can audit exactly what went and the tests can
    assert nothing was left behind.
    """
    from app.models.models import School

    school = db.query(School).filter(School.id == int(school_id)).first()
    if school is None:
        return {"ok": False, "reason": "not_found", "id": int(school_id)}

    sid = int(school_id)
    name = school.school_name or ""
    email = school.email or ""
    counts: Dict[str, int] = {}

    # Rows without a `school_id` of their own but owned transitively by the login
    # or the roles. `ON DELETE CASCADE` covers this in Postgres; SQLite defaults
    # to foreign_keys=OFF, so delete explicitly and stay dialect-independent.
    for table, key, outer in (
        ("refresh_sessions", "user_id", "auth_users"),
        ("user_roles", "user_id", "auth_users"),
        ("role_permissions", "role_id", "roles"),
    ):
        try:
            rows = _subquery_delete(db, table, key, outer, sid)
            if rows:
                counts[table] = rows
        except Exception as exc:  # noqa: BLE001 - table may not exist on an old DB
            log.debug("purge %s skipped for school %s: %s", table, sid, exc)

    tables = tenant_scoped_tables(db)
    pending = list(tables)
    for _ in range(_MAX_PASSES):
        failed: List[str] = []
        for table in pending:
            try:
                rows = _delete_by_school(db, table, sid)
                if rows:
                    counts[table] = counts.get(table, 0) + rows
            except Exception as exc:  # noqa: BLE001 - retried below or reported
                log.debug("purge %s deferred for school %s: %s", table, sid, exc)
                failed.append(table)
        if not failed or len(failed) == len(pending):
            # No progress this pass: stop instead of looping on a real blocker.
            for table in failed:
                log.warning("purge could not clear %s for school %s", table, sid)
            break
        pending = failed

    # Parents go last: `schools` is the FK target other rows pointed at.
    db.delete(school)
    db.flush()
    counts["schools"] = 1

    return {
        "ok": True,
        "id": sid,
        "school_name": name,
        "email": email,
        "counts": counts,
        "tables": len(tables),
    }


def guard_reason(school) -> str:
    """Why a client must not be deleted, or "" when it may be."""
    if school is None:
        return "not_found"
    if (school.role or "") == "super_admin":
        return "protected:platform"
    if bool(getattr(school, "is_demo", False)):
        return "protected:demo"
    return ""


def purge_many(db: Session, school_ids: Iterable[int]) -> Dict[str, object]:
    """Delete several clients, reporting per id so one blocker cannot abort all."""
    from app.models.models import School

    deleted: List[int] = []
    skipped: List[Dict[str, object]] = []
    for raw in school_ids:
        try:
            sid = int(raw)
        except (TypeError, ValueError):
            skipped.append({"id": raw, "reason": "invalid"})
            continue
        school = db.query(School).filter(School.id == sid).first()
        reason = guard_reason(school)
        if reason:
            skipped.append(
                {
                    "id": sid,
                    "reason": reason,
                    "school_name": getattr(school, "school_name", "") or "",
                }
            )
            continue
        try:
            result = purge_tenant(db, sid)
            # Commit per tenant: a later failure in the batch must not roll back
            # a client that was already removed.
            db.commit()
            if result.get("ok"):
                deleted.append(sid)
            else:
                skipped.append({"id": sid, "reason": str(result.get("reason") or "failed")})
        except Exception as exc:  # noqa: BLE001 - one bad row must not abort the batch
            db.rollback()
            log.warning("bulk purge failed for school %s", sid, exc_info=True)
            skipped.append({"id": sid, "reason": f"error:{str(exc)[:120]}"})
    return {"deleted": deleted, "skipped": skipped, "count": len(deleted)}
