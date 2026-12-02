"""0012 gallery show-all limits

The 10 / 12 defaults silently hid photos and videos a school had already
uploaded. Raise the defaults to 50 and lift rows still on the legacy values so
every uploaded item is displayed on the public website.

Revision ID: 0012_gallery_show_all
Revises: 0011_notice_board
Create Date: 2026-12-03

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0012_gallery_show_all"
down_revision: Union[str, None] = "0011_notice_board"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_column("school_websites", "gallery_photo_limit"):
        op.add_column("school_websites", sa.Column("gallery_photo_limit", sa.Integer(), server_default="50"))
    if not _has_column("school_websites", "gallery_video_limit"):
        op.add_column("school_websites", sa.Column("gallery_video_limit", sa.Integer(), server_default="50"))

    op.execute(
        "UPDATE school_websites SET gallery_photo_limit = 50 "
        "WHERE gallery_photo_limit IS NULL OR gallery_photo_limit = 10"
    )
    op.execute(
        "UPDATE school_websites SET gallery_video_limit = 50 "
        "WHERE gallery_video_limit IS NULL OR gallery_video_limit = 12"
    )


def downgrade() -> None:
    op.execute("UPDATE school_websites SET gallery_photo_limit = 10 WHERE gallery_photo_limit = 50")
    op.execute("UPDATE school_websites SET gallery_video_limit = 12 WHERE gallery_video_limit = 50")
