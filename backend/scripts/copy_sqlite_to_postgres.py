"""Copy local SQLite data into the Postgres/Supabase database set in DATABASE_URL.

Usage (from backend/):
    python scripts/copy_sqlite_to_postgres.py            # only empty target tables
    python scripts/copy_sqlite_to_postgres.py --force    # overwrite target tables
    SQLITE_PATH=./school_erp.db python scripts/copy_sqlite_to_postgres.py
"""
from __future__ import annotations

import os
import sys
from datetime import datetime
from pathlib import Path

from sqlalchemy import Boolean, DateTime, create_engine, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.models.models import Base  # noqa: E402

settings = get_settings()
target_url = settings.DATABASE_URL
if target_url.startswith("sqlite"):
    sys.exit("DATABASE_URL must point to Postgres/Supabase (set it in backend/.env)")

base_dir = Path(__file__).resolve().parents[1]
src_path = Path(os.getenv("SQLITE_PATH", base_dir / "school_erp.db"))
if not src_path.exists():
    sys.exit(f"SQLite source not found: {src_path}")

force = "--force" in sys.argv
src = create_engine(f"sqlite:///{src_path}", future=True)
dst = create_engine(target_url, future=True)

Base.metadata.create_all(bind=dst)


def coerce(column, value):
    if value is None:
        return None
    if isinstance(column.type, Boolean):
        return bool(value)
    if isinstance(column.type, DateTime) and isinstance(value, str):
        for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M:%S.%f%z"):
            try:
                return datetime.strptime(value, fmt)
            except ValueError:
                continue
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None
    return value


with src.connect() as source, dst.begin() as target:
    try:
        # SQLite data can contain orphan FK rows (FKs were never enforced there)
        target.execute(text("SET session_replication_role = replica"))
    except Exception:
        pass

    for table in Base.metadata.sorted_tables:
        rows = [dict(row._mapping) for row in source.execute(table.select())]
        if not rows:
            print(f"{table.name}: 0 rows")
            continue
        existing = target.execute(text(f"SELECT COUNT(*) FROM {table.name}")).scalar_one()
        if existing and not force:
            print(f"{table.name}: skipped (target has {existing} rows)")
            continue
        if existing and force:
            target.execute(text(f"DELETE FROM {table.name}"))
        payload = [{key: coerce(table.c[key], val) for key, val in row.items()} for row in rows]
        target.execute(table.insert(), payload)
        print(f"{table.name}: {len(payload)} rows")

    # Keep Postgres id sequences in sync with copied ids
    for table in Base.metadata.sorted_tables:
        if "id" in table.c:
            target.execute(
                text(
                    f"SELECT setval(pg_get_serial_sequence('{table.name}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {table.name}), 1))"
                )
            )

print("Data copy complete.")
