"""0008 website video gallery

Video gallery (embedded YouTube / Facebook / Instagram) for every school website.

Revision ID: 0008_video_gallery
Revises: 0007_theme_key_len
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0008_video_gallery"
down_revision: Union[str, None] = "0007_theme_key_len"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_column("school_websites", "videos_json"):
        op.add_column(
            "school_websites",
            sa.Column("videos_json", sa.Text(), server_default="[]"),
        )


def downgrade() -> None:
    op.drop_column("school_websites", "videos_json")
