"""Permanent tenant removal, driven by the live schema.

The old delete handler in `website.py` enumerated ~15 tables by hand. The product
grew to 42+ tenant tables, so a "deleted" client left rows behind in
`client_subscriptions`, `client_orders`, `billing_documents`, `roles`,
`website_reviews`, `lead_contacts`… and the email stayed taken because the login
row survived.

This module asks the database which tables are tenant-scoped and deletes from all
of them, so a new table added next month is covered without touching this file.

Bulk performance (this is what made "delete 25 test clients" feel stuck):

- The schema is introspected **once** per engine and cached, instead of once per
  client. Introspection is ~45 catalog round trips; on a hosted Postgres that
  alone cost seconds per client.
- Tables are ordered children-first from the live foreign keys, so the delete
  never trips a constraint and never needs a retry pass.
- A whole batch is deleted with one statement per table (`school_id IN (...)`),
  not one statement per table per client.
- The happy path runs without `SAVEPOINT`s. Only if a statement fails does the
  chunk roll back to a single savepoint and retry table-by-table with per-table
  savepoints, so a broken constraint still cannot abort the batch.
"""

from __future__ import annotations

import logging
import time
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

import sqlalchemy as sa
from sqlalchemy.orm import Session

log = logging.getLogger("eduvault.tenant_purge")

# Rows that must outlive the tenant. `audit_logs` is the platform's record of
# what happened (including this very deletion) — wiping it would erase the
# evidence trail, so it is deliberately kept and only loses its FK by design
# (the column has no constraint).
PROTECTED_TABLES: Set[str] = {"schools", "audit_logs"}

# A child table can reference another tenant table (attendance -> students), and
# Postgres enforces that. Schema order is derived from the foreign keys, and
# anything still blocked is retried a few times until a pass makes no progress.
_MAX_PASSES = 4

# Clients per transaction. Small enough that one poisoned client cannot force a
# 200-row rollback, large enough that the batch is a handful of statements.
CHUNK_SIZE = 50

# How long a discovered schema stays trusted. A newly deployed table appears
# within minutes without a restart, and every purge does not pay for the walk.
_SCHEMA_TTL_SECONDS = 300

_schema_cache: Dict[str, Tuple[float, List[str]]] = {}


# ── schema discovery ───────────────────────────────────────────────────────
def _bind_key(db: Session) -> str:
    bind = db.get_bind()
    url = getattr(bind, "url", None)
    return str(url if url is not None else bind)


def _order_children_first(inspector, scoped: Sequence[str]) -> List[str]:
    """Order tenant tables so a referencing table is deleted before its parent."""
    scoped_set = set(scoped)
    parents: Dict[str, Set[str]] = {}
    for table in scoped:
        deps: Set[str] = set()
        try:
            for fk in inspector.get_foreign_keys(table):
                ref = fk.get("referred_table")
                if ref in scoped_set and ref != table:
                    deps.add(ref)
        except Exception:  # noqa: BLE001 - unknown FKs fall back to constraint retry
            log.debug("foreign keys unreadable for %s", table)
        parents[table] = deps

    order: List[str] = []
    state: Dict[str, str] = {}

    def visit(table: str) -> None:
        marker = state.get(table)
        if marker:  # done or on the stack (cycle) — leave it in place
            return
        state[table] = "visiting"
        for parent in parents.get(table, ()):
            visit(parent)
        state[table] = "done"
        order.append(table)

    for table in scoped:
        visit(table)
    order.reverse()  # parents last, children first
    return order


def _discover_postgres(db: Session) -> List[str]:
    """One catalog query. Postgres checks constraints at statement end, and the
    whole sweep runs as a single command, so no parent/child ordering is needed."""
    sql = sa.text(
        "SELECT table_name FROM information_schema.columns "
        "WHERE column_name = 'school_id' "
        "AND table_schema = ANY(current_schemas(false))"
    )
    names = {row[0] for row in db.execute(sql)}
    return sorted(name for name in names if name not in PROTECTED_TABLES)


def _discover_generic(db: Session) -> List[str]:
    inspector = sa.inspect(db.get_bind())
    scoped: List[str] = []
    for table in inspector.get_table_names():
        if table in PROTECTED_TABLES:
            continue
        try:
            columns = {c["name"] for c in inspector.get_columns(table)}
        except Exception:  # noqa: BLE001 - a broken view must not stop the purge
            continue
        if "school_id" in columns:
            scoped.append(table)
    return _order_children_first(inspector, scoped)


def _discover(db: Session) -> List[str]:
    if db.get_bind().dialect.name == "postgresql":
        return _discover_postgres(db)
    return _discover_generic(db)


def tenant_scoped_tables(db: Session) -> List[str]:
    """Every table with a `school_id` column, children before parents."""
    key = _bind_key(db)
    now = time.time()
    cached = _schema_cache.get(key)
    if cached and now - cached[0] < _SCHEMA_TTL_SECONDS:
        return list(cached[1])
    tables = _discover(db)
    _schema_cache[key] = (now, tables)
    return list(tables)


def clear_schema_cache(db: Optional[Session] = None) -> None:
    """Drop the cached table order (after a migration, or in tests)."""
    if db is None:
        _schema_cache.clear()
        return
    _schema_cache.pop(_bind_key(db), None)


# ── deletes ────────────────────────────────────────────────────────────────
def _bind_ids(sql, ids: Sequence[int]):
    params = [i for i in ids]
    stmt = sa.text(sql).bindparams(sa.bindparam("ids", expanding=True))
    return stmt, {"ids": params}


def _delete_by_school(db: Session, table: str, ids: Sequence[int]) -> int:
    stmt, params = _bind_ids(f"DELETE FROM {table} WHERE school_id IN :ids", ids)
    result = db.execute(stmt, params)
    return int(result.rowcount or 0)


def _delete_owned(db: Session, table: str, key: str, outer: str, ids: Sequence[int]) -> int:
    """Delete rows in `table` whose `key` points at a tenant-owned `outer` row."""
    stmt, params = _bind_ids(
        f"DELETE FROM {table} WHERE {key} IN (SELECT id FROM {outer} WHERE school_id IN :ids)",
        ids,
    )
    result = db.execute(stmt, params)
    return int(result.rowcount or 0)


# Rows without a `school_id` of their own but owned transitively by the login or
# the roles. `ON DELETE CASCADE` covers this in Postgres; SQLite defaults to
# foreign_keys=OFF, so delete explicitly and stay dialect-independent.
_OWNED_TABLES: Tuple[Tuple[str, str, str], ...] = (
    ("refresh_sessions", "user_id", "auth_users"),
    ("user_roles", "user_id", "auth_users"),
    ("role_permissions", "role_id", "roles"),
)


def _delete_owned_rows(db: Session, ids: Sequence[int], counts: Dict[str, int]) -> None:
    for table, key, outer in _OWNED_TABLES:
        try:
            rows = _delete_owned(db, table, key, outer, ids)
            if rows:
                counts[table] = counts.get(table, 0) + rows
        except Exception as exc:  # noqa: BLE001 - table may not exist on an old DB
            log.debug("purge %s skipped: %s", table, exc)


def _delete_tenant_rows(db: Session, tables: Sequence[str], ids: Sequence[int]) -> Dict[str, int]:
    """One statement per table for the whole batch. Raises on a constraint."""
    counts: Dict[str, int] = {}
    for table in tables:
        rows = _delete_by_school(db, table, ids)
        if rows:
            counts[table] = counts.get(table, 0) + rows
    return counts


def _pg_delete_specs(tables: Sequence[str]) -> List[Tuple[str, str]]:
    """(table, DELETE … RETURNING 1) for every table the purge touches."""
    scoped = set(tables)
    any_ids = "ANY(CAST(:ids AS integer[]))"
    specs: List[Tuple[str, str]] = []
    for table, key, outer in _OWNED_TABLES:
        if table in scoped:  # already covered by the school_id sweep
            continue
        specs.append(
            (
                table,
                f"DELETE FROM {table} WHERE {key} IN "
                f"(SELECT id FROM {outer} WHERE school_id = {any_ids}) RETURNING 1",
            )
        )
    for table in tables:
        specs.append((table, f"DELETE FROM {table} WHERE school_id = {any_ids} RETURNING 1"))
    return specs


def _delete_everything_single_statement(
    db: Session, tables: Sequence[str], ids: Sequence[int]
) -> Dict[str, int]:
    """Postgres: the whole sweep in one data-modifying CTE, with row counts.

    A hosted Postgres can be 200-400 ms away per statement, so 44 deletes cost
    more than the work itself. Postgres runs them as one command (constraints are
    checked at statement end, by which point the children are gone too) and
    returns the counts, so a 25-client wipe is a couple of round trips.
    """
    specs = _pg_delete_specs(tables)
    if not specs:
        return {}
    refs = ", ".join(f"d{i} AS ({sql})" for i, (_t, sql) in enumerate(specs))
    picks = ", ".join(f"(SELECT count(*) FROM d{i})" for i in range(len(specs)))
    result = db.execute(sa.text(f"WITH {refs} SELECT {picks}"), {"ids": list(ids)}).first()
    counts: Dict[str, int] = {}
    for (table, _sql), rows in zip(specs, result or ()):
        if rows:
            counts[table] = counts.get(table, 0) + int(rows)
    return counts


def _delete_tenant_rows_safe(db: Session, tables: Sequence[str], ids: Sequence[int]) -> Dict[str, int]:
    """Slow path: a savepoint per table, retrying blocked tables a few passes."""
    counts: Dict[str, int] = {}
    pending = list(tables)
    for _ in range(_MAX_PASSES):
        failed: List[str] = []
        for table in pending:
            try:
                with db.begin_nested():
                    rows = _delete_by_school(db, table, ids)
                if rows:
                    counts[table] = counts.get(table, 0) + rows
            except Exception as exc:  # noqa: BLE001 - retried below or reported
                log.debug("purge %s deferred for %s: %s", table, list(ids), exc)
                failed.append(table)
        if not failed or len(failed) == len(pending):
            # No progress this pass: stop instead of looping on a real blocker.
            for table in failed:
                log.warning("purge could not clear %s for %s", table, list(ids))
            break
        pending = failed
    return counts


def _purge_chunk(db: Session, ids: Sequence[int]) -> Dict[str, int]:
    """Remove every tenant row for `ids`. Caller commits (and rolls back)."""
    from app.models.models import School

    ids = [int(i) for i in ids]
    if not ids:
        return {}

    counts: Dict[str, int] = {}
    tables = tenant_scoped_tables(db)
    is_postgres = db.get_bind().dialect.name == "postgresql"

    # Fast path. Postgres collapses the whole sweep into one statement; SQLite
    # runs one statement per table (cheap over a local file). A savepoint keeps
    # the chunk recoverable when a constraint does fire.
    try:
        with db.begin_nested():
            if is_postgres:
                counts.update(_delete_everything_single_statement(db, tables, ids))
            else:
                _delete_owned_rows(db, ids, counts)
                counts.update(_delete_tenant_rows(db, tables, ids))
    except Exception as exc:  # noqa: BLE001 - fall back to the careful pass
        log.info("purge fast path fell back for %s: %s", ids, exc)
        _delete_owned_rows(db, ids, counts)
        counts.update(_delete_tenant_rows_safe(db, tables, ids))

    # Parents go last: `schools` is the FK target other rows pointed at.
    removed = db.query(School).filter(School.id.in_(ids)).delete(synchronize_session=False)
    counts["schools"] = int(removed or 0)
    db.flush()
    return counts


# ── public API ─────────────────────────────────────────────────────────────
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

    counts = _purge_chunk(db, [sid])
    return {
        "ok": True,
        "id": sid,
        "school_name": name,
        "email": email,
        "counts": counts,
        "tables": len(tenant_scoped_tables(db)),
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


def purge_tenants(db: Session, school_ids: Iterable[int]) -> Dict[str, object]:
    """Delete several clients in chunks, reporting per id.

    The batch is deleted as a batch (one statement per table per chunk) and only
    falls back to one-at-a-time when a chunk cannot be committed, so one bad
    client never blocks the other 24.
    """
    from app.models.models import School

    deleted: List[int] = []
    skipped: List[Dict[str, object]] = []
    valid: List[int] = []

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
        if sid not in valid:
            valid.append(sid)

    for start in range(0, len(valid), CHUNK_SIZE):
        chunk = valid[start : start + CHUNK_SIZE]
        try:
            _purge_chunk(db, chunk)
            db.commit()
            deleted.extend(chunk)
            continue
        except Exception as exc:  # noqa: BLE001 - isolate the failing client
            db.rollback()
            log.warning("bulk purge chunk failed (%s ids): %s", len(chunk), exc)
        for sid in chunk:
            try:
                _purge_chunk(db, [sid])
                db.commit()
                deleted.append(sid)
            except Exception as exc:  # noqa: BLE001 - one bad row must not abort all
                db.rollback()
                log.warning("bulk purge failed for school %s", sid, exc_info=True)
                skipped.append({"id": sid, "reason": f"error:{str(exc)[:120]}"})

    return {"deleted": deleted, "skipped": skipped, "count": len(deleted)}


# Kept for the existing call sites and tests that import the old name.
purge_many = purge_tenants
