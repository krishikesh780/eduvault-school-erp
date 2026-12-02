"""0004 school website photo gallery

Revision ID: 0004_website_gallery
Revises: 0003_ai_builder_unlock
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004_website_gallery"
down_revision: Union[str, None] = "0003_ai_builder_unlock"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("school_websites", sa.Column("photos_json", sa.Text(), server_default="[]"))


def downgrade() -> None:
    op.drop_column("school_websites", "photos_json")
