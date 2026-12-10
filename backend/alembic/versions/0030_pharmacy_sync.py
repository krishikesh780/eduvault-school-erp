"""0030 pharmacy stock sync — Marg / Vyapar reconcile settings, machine keys.

Adds what a scheduled ERP push needs and never had:

- `pharmacy_sync_settings`  (per-store switches + last-run result)
- `pharmacy_sync_keys`      (sha256 machine credentials, revocable)
- `pharmacy_import_jobs.summary_json` (per-run counters for the Sync page)

Idempotent like 0024/0026/0028/0029: a local SQLite database may already carry
these tables from `Base.metadata.create_all`, so every step checks first.

Revision ID: 0030_pharmacy_sync
Revises: 0029_pharmacy_compliance
Create Date: 2026-12-10
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0030_pharmacy_sync"
down_revision: Union[str, None] = "0029_pharmacy_compliance"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(insp, table: str, column: str) -> bool:
    try:
        return any(c["name"] == column for c in insp.get_columns(table))
    except Exception:  # noqa: BLE001 - table may not exist yet
        return False


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    tables = set(insp.get_table_names())

    if "pharmacy_import_jobs" in tables and not _has_column(insp, "pharmacy_import_jobs", "summary_json"):
        op.add_column(
            "pharmacy_import_jobs",
            sa.Column("summary_json", sa.Text(), server_default="{}", nullable=True),
        )

    insp = sa.inspect(op.get_bind())
    tables = set(insp.get_table_names())

    if "pharmacy_sync_settings" not in tables:
        op.create_table(
            "pharmacy_sync_settings",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "school_id",
                sa.Integer(),
                sa.ForeignKey("schools.id", ondelete="CASCADE"),
                nullable=False,
                unique=True,
            ),
            sa.Column("source", sa.String(length=20), server_default="marg"),
            sa.Column("auto_publish", sa.Boolean(), server_default=sa.true()),
            sa.Column("zero_missing", sa.Boolean(), server_default=sa.true()),
            sa.Column("last_file_hash", sa.String(length=64), server_default=""),
            sa.Column("last_sync_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_rows", sa.Integer(), server_default="0"),
            sa.Column("last_zeroed", sa.Integer(), server_default="0"),
            sa.Column("last_status", sa.String(length=20), server_default=""),
            sa.Column("last_error", sa.Text(), server_default=""),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )

    if "pharmacy_sync_keys" not in tables:
        op.create_table(
            "pharmacy_sync_keys",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "school_id",
                sa.Integer(),
                sa.ForeignKey("schools.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("key_hash", sa.String(length=64), nullable=False, unique=True),
            sa.Column("key_prefix", sa.String(length=12), server_default=""),
            sa.Column("label", sa.String(length=120), server_default=""),
            sa.Column("is_active", sa.Boolean(), server_default=sa.true()),
            sa.Column("created_by", sa.String(length=160), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_pharmacy_sync_keys_school_id", "pharmacy_sync_keys", ["school_id"])
        op.create_index("ix_pharmacy_sync_keys_is_active", "pharmacy_sync_keys", ["is_active"])


def downgrade() -> None:
    insp = sa.inspect(op.get_bind())
    tables = set(insp.get_table_names())
    if "pharmacy_sync_keys" in tables:
        op.drop_table("pharmacy_sync_keys")
    if "pharmacy_sync_settings" in tables:
        op.drop_table("pharmacy_sync_settings")
    if "pharmacy_import_jobs" in tables and _has_column(insp, "pharmacy_import_jobs", "summary_json"):
        op.drop_column("pharmacy_import_jobs", "summary_json")
