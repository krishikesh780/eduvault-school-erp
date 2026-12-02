"""0011 notice board fields

Public notice board: exam/result/activity updates with event date, image and a
downloadable PDF/office attachment. Tenant-scoped on the existing school_id.

Revision ID: 0011_notice_board
Revises: 0010_theme_controls
Create Date: 2026-12-03

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0011_notice_board"
down_revision: Union[str, None] = "0010_theme_controls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    wanted = {
        "event_date": sa.Column("event_date", sa.String(length=20), server_default=""),
        "image_url": sa.Column("image_url", sa.String(length=500), server_default=""),
        "attachment_url": sa.Column("attachment_url", sa.String(length=500), server_default=""),
        "attachment_name": sa.Column("attachment_name", sa.String(length=200), server_default=""),
        "is_pinned": sa.Column("is_pinned", sa.Boolean(), server_default=sa.false()),
        "updated_at": sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    }
    for column, ddl in wanted.items():
        if not _has_column("school_notices", column):
            op.add_column("school_notices", ddl)


def downgrade() -> None:
    for column in ("updated_at", "is_pinned", "attachment_name", "attachment_url", "image_url", "event_date"):
        if _has_column("school_notices", column):
            op.drop_column("school_notices", column)
