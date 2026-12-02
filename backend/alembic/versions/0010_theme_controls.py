"""0010 theme content controls

Per-theme content control: navbar labels/visibility, section toggles, gallery style.

Revision ID: 0010_theme_controls
Revises: 0009_gallery_limits
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0010_theme_controls"
down_revision: Union[str, None] = "0009_gallery_limits"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_column("school_websites", "theme_controls_json"):
        op.add_column("school_websites", sa.Column("theme_controls_json", sa.Text(), server_default="{}"))


def downgrade() -> None:
    op.drop_column("school_websites", "theme_controls_json")
