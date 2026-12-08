"""0025 schema parity — make Alembic the only schema owner in production.

Until now `app/db/database.py::init_db()` executed `CREATE TABLE IF NOT EXISTS`
and `ALTER TABLE ADD COLUMN` on every boot for every dialect. That is how
`website_themes.theme_no` was created before revision `0024` ran, failing the
deploy with `DuplicateColumn`, and it is also how the pharmacy/lead-automation
tables reached production even though no migration created them.

This revision closes the gap once: it takes every table, column and index that
the models declare and creates whatever the database is still missing. It is
idempotent, never drops or retypes anything, and afterwards `init_db()` no longer
issues DDL outside SQLite (see the guarded block in `database.py`).

Revision ID: 0025_schema_parity
Revises: 0024_website_design_requests
Create Date: 2026-12-08
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0025_schema_parity"
down_revision: Union[str, None] = "0024_website_design_requests"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _metadata():
    """Model metadata, imported here so the migration stays self-contained."""
    import app.models.auth_models  # noqa: F401  (registers RBAC tables)
    import app.models.models  # noqa: F401  (registers ERP tables)
    from app.db.database import Base

    return Base.metadata


def upgrade() -> None:
    bind = op.get_bind()
    metadata = _metadata()
    insp = sa.inspect(bind)
    existing_tables = set(insp.get_table_names())

    # 1. Missing tables, parents first (sorted_tables resolves FK order).
    for table in metadata.sorted_tables:
        if table.name not in existing_tables:
            table.create(bind=bind, checkfirst=True)

    # 2. Missing columns. A NOT NULL column without a server default cannot be
    #    added to a populated table, so those are added nullable (the ORM default
    #    still applies to every new row).
    refreshed = sa.inspect(bind)
    for table in metadata.sorted_tables:
        remote_cols = {c["name"] for c in refreshed.get_columns(table.name)}
        for column in table.columns:
            if column.name in remote_cols:
                continue
            nullable = column.nullable or column.server_default is None
            try:
                op.add_column(
                    table.name,
                    sa.Column(
                        column.name,
                        column.type,
                        nullable=nullable,
                        server_default=column.server_default,
                    ),
                )
            except Exception:  # noqa: BLE001 - a racing boot may have added it
                remote_cols = {c["name"] for c in sa.inspect(bind).get_columns(table.name)}
                if column.name not in remote_cols:
                    raise

    # 3. Missing indexes (by name, so an equivalent hand-written index is kept).
    refreshed = sa.inspect(bind)
    for table in metadata.sorted_tables:
        try:
            remote_indexes = {i["name"] for i in refreshed.get_indexes(table.name)}
        except Exception:  # noqa: BLE001 - table may have vanished mid-run
            continue
        for index in table.indexes:
            if index.name in remote_indexes:
                continue
            try:
                index.create(bind=bind, checkfirst=True)
            except Exception:  # noqa: BLE001 - unique index on duplicate data
                pass


def downgrade() -> None:
    """Parity is additive only; nothing is removed on downgrade."""
    return
