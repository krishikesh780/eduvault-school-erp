"""Fail the build when the migrated database is missing model tables or columns.

Runs after `alembic upgrade head` (see the `postgres-integration` CI job). This
is the guard that would have caught the `DuplicateColumn: theme_no` deploy: a
model column with no owning migration. Deliberately ignores type differences and
index renames — those are cosmetic and already differ in old revisions.

Usage:
    DATABASE_URL=postgresql://... python scripts/check_schema_parity.py
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import app.models.auth_models  # noqa: E402,F401
import app.models.models  # noqa: E402,F401
import sqlalchemy as sa  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.db.database import Base  # noqa: E402


def main() -> int:
    url = os.getenv("DATABASE_URL") or get_settings().DATABASE_URL
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)

    engine = sa.create_engine(url)
    insp = sa.inspect(engine)
    existing_tables = set(insp.get_table_names())

    missing_tables: list[str] = []
    missing_columns: list[str] = []

    for table in Base.metadata.sorted_tables:
        if table.name not in existing_tables:
            missing_tables.append(table.name)
            continue
        remote_cols = {c["name"] for c in insp.get_columns(table.name)}
        for column in table.columns:
            if column.name not in remote_cols:
                missing_columns.append(f"{table.name}.{column.name}")

    if not missing_tables and not missing_columns:
        print(f"schema parity OK — {len(Base.metadata.sorted_tables)} tables verified")
        return 0

    print("schema parity FAILED — the database is behind the models:", file=sys.stderr)
    for name in missing_tables:
        print(f"  missing table:  {name}", file=sys.stderr)
    for name in missing_columns:
        print(f"  missing column: {name}", file=sys.stderr)
    print(
        "\nAdd an Alembic revision (or extend 0025_schema_parity) that creates "
        "these objects. Do not rely on init_db(): it no longer runs DDL outside SQLite.",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
