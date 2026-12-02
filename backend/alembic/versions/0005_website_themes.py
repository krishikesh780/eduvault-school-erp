"""0004 website themes registry

Revision ID: 0005_website_themes
Revises: 0004_website_gallery
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0005_website_themes"
down_revision: Union[str, None] = "0004_website_gallery"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "website_themes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("theme_key", sa.String(length=40), nullable=False),
        sa.Column("label", sa.String(length=80), nullable=False, server_default="Theme"),
        sa.Column("tag", sa.String(length=80), server_default=""),
        sa.Column("layout", sa.String(length=40), server_default="emerald"),
        sa.Column("swatch", sa.String(length=20), server_default="#00703c"),
        sa.Column("accent", sa.String(length=20), server_default="#facc15"),
        sa.Column("image", sa.String(length=300), server_default=""),
        sa.Column("description", sa.String(length=300), server_default=""),
        sa.Column("is_active", sa.Boolean(), server_default=sa.true()),
        sa.Column("is_system", sa.Boolean(), server_default=sa.false()),
        sa.Column("sort_order", sa.Integer(), server_default="100"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_website_themes_id", "website_themes", ["id"])
    op.create_index("ix_website_themes_theme_key", "website_themes", ["theme_key"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_website_themes_theme_key", table_name="website_themes")
    op.drop_index("ix_website_themes_id", table_name="website_themes")
    op.drop_table("website_themes")
