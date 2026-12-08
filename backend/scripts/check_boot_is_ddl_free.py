"""Assert that booting the app does not change the schema.

Production schema is owned by Alembic. `init_db()` self-healed columns on every
dialect, which created `website_themes.theme_no` before revision 0024 ran and
broke the deploy with `DuplicateColumn`. This script snapshots the schema,
runs the real `init_db()`, and fails if a single table or column appeared.

Usage (against a migrated, non-SQLite database):
    DATABASE_URL=postgresql://... RUN_DB_SEED=0 python scripts/check_boot_is_ddl_free.py
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("RUN_DB_SEED", "0")

import sqlalchemy as sa  # noqa: E402


def snapshot(url: str) -> set[tuple[str, str]]:
    engine = sa.create_engine(url)
    insp = sa.inspect(engine)
    seen: set[tuple[str, str]] = set()
    for table in insp.get_table_names():
        for column in insp.get_columns(table):
            seen.add((table, column["name"]))
    return seen


def main() -> int:
    from app.core.config import get_settings

    url = os.getenv("DATABASE_URL") or get_settings().DATABASE_URL
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)

    if url.startswith("sqlite"):
        print("skip: this check only means something against a migrated Postgres database")
        return 0

    before = snapshot(url)

    from app.db.database import init_db

    init_db()

    after = snapshot(url)
    added = sorted(after - before)
    if not added:
        print(f"boot is DDL-free — {len(after)} columns unchanged")
        return 0

    print("init_db() changed the schema outside SQLite:", file=sys.stderr)
    for table, column in added:
        print(f"  added {table}.{column}", file=sys.stderr)
    print("Move that DDL into an Alembic revision.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
