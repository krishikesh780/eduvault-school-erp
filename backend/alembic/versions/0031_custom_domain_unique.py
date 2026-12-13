"""0031 custom domain uniqueness — one domain belongs to exactly one client.

The Super Admin panel already rejects a duplicate (`_domain_in_use`), but two
concurrent saves could still race past that check and leave two tenants pointing
at the same host, which then resolves to whichever row the public resolver reads
first. A partial unique index makes the database the last word.

Only non-empty domains are indexed, so the (many) clients without a custom domain
stay unaffected, on both SQLite and Postgres.

Idempotent like 0024/0026/0028/0029/0030: a local database may already carry the
index, and pre-existing duplicates are cleared before it is created.

Revision ID: 0031_custom_domain_unique
Revises: 0030_pharmacy_sync
Create Date: 2026-12-11
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0031_custom_domain_unique"
down_revision: Union[str, None] = "0030_pharmacy_sync"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_INDEX = "uq_school_websites_custom_domain"


def _has_index(insp, table: str, name: str) -> bool:
    try:
        return any(ix.get("name") == name for ix in insp.get_indexes(table))
    except Exception:  # noqa: BLE001 - table may not exist yet
        return False


def _dedupe(bind) -> None:
    """Keep the newest row per domain; clear the rest so the index can be built.

    A duplicate is always an accident (the app-level check exists), so the older
    row is the stale one. Clearing the column is safe: the panel re-adds it and
    the hosting mapping is re-created on save.
    """
    try:
        bind.execute(
            sa.text(
                """
                UPDATE school_websites
                   SET custom_domain = '', domain_status = 'none'
                 WHERE custom_domain <> ''
                   AND id NOT IN (
                       SELECT MAX(id) FROM school_websites
                        WHERE custom_domain <> ''
                        GROUP BY custom_domain
                   )
                """
            )
        )
    except Exception:  # noqa: BLE001 - an empty table is the normal case
        pass


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    if "school_websites" not in set(insp.get_table_names()):
        return
    if _has_index(insp, "school_websites", _INDEX):
        return
    _dedupe(op.get_bind())
    op.create_index(
        _INDEX,
        "school_websites",
        ["custom_domain"],
        unique=True,
        postgresql_where=sa.text("custom_domain <> ''"),
        sqlite_where=sa.text("custom_domain <> ''"),
    )


def downgrade() -> None:
    insp = sa.inspect(op.get_bind())
    if "school_websites" in set(insp.get_table_names()) and _has_index(insp, "school_websites", _INDEX):
        op.drop_index(_INDEX, table_name="school_websites")
