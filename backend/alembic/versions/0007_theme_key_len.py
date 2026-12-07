"""0007 widen website theme keys

AI-generated theme keys (e.g. "theme-7-royal-rank-blueprint") exceed the old
VARCHAR(24) columns on school_websites.

Revision ID: 0007_theme_key_len
Revises: 0006_theme_ai
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0007_theme_key_len"
down_revision: Union[str, None] = "0006_theme_ai"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # `batch_alter_table` rebuilds the table on SQLite (which has no ALTER
    # COLUMN) and emits a plain ALTER on PostgreSQL.
    with op.batch_alter_table("school_websites") as batch_op:
        batch_op.alter_column(
            "theme_color",
            existing_type=sa.String(length=24),
            type_=sa.String(length=80),
            existing_nullable=True,
        )
        batch_op.alter_column(
            "requested_theme",
            existing_type=sa.String(length=24),
            type_=sa.String(length=80),
            existing_nullable=True,
        )


def downgrade() -> None:
    with op.batch_alter_table("school_websites") as batch_op:
        batch_op.alter_column(
            "requested_theme",
            existing_type=sa.String(length=80),
            type_=sa.String(length=24),
            existing_nullable=True,
        )
        batch_op.alter_column(
            "theme_color",
            existing_type=sa.String(length=80),
            type_=sa.String(length=24),
            existing_nullable=True,
        )
