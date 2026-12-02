"""0009 per-client gallery limits

Photo / video gallery limits configurable per client from Super Admin.

Revision ID: 0009_gallery_limits
Revises: 0008_video_gallery
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0009_gallery_limits"
down_revision: Union[str, None] = "0008_video_gallery"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_column("school_websites", "gallery_photo_limit"):
        op.add_column("school_websites", sa.Column("gallery_photo_limit", sa.Integer(), server_default="10"))
    if not _has_column("school_websites", "gallery_video_limit"):
        op.add_column("school_websites", sa.Column("gallery_video_limit", sa.Integer(), server_default="12"))


def downgrade() -> None:
    op.drop_column("school_websites", "gallery_video_limit")
    op.drop_column("school_websites", "gallery_photo_limit")
