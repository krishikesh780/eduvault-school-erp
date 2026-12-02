"""0006 AI theme designer columns

Revision ID: 0006_theme_ai
Revises: 0005_website_themes
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0006_theme_ai"
down_revision: Union[str, None] = "0005_website_themes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("website_themes", sa.Column("category", sa.String(length=40), server_default="school"))
    op.add_column("website_themes", sa.Column("source", sa.String(length=20), server_default="manual"))
    op.add_column("website_themes", sa.Column("layout_spec_json", sa.Text(), server_default="{}"))
    op.add_column("website_themes", sa.Column("content_json", sa.Text(), server_default="{}"))


def downgrade() -> None:
    op.drop_column("website_themes", "content_json")
    op.drop_column("website_themes", "layout_spec_json")
    op.drop_column("website_themes", "source")
    op.drop_column("website_themes", "category")
