"""0002 AI builder quick flow columns

Revision ID: 0002_ai_builder_quick
Revises: 3be3ff47fee4
Create Date: 2026-12-01

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_ai_builder_quick"
down_revision: Union[str, None] = "3be3ff47fee4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("ai_website_builds", sa.Column("rewrites_used", sa.Integer(), server_default="0"))
    op.add_column("ai_website_builds", sa.Column("rewrite_date", sa.String(length=10), server_default=""))
    op.add_column("ai_website_builds", sa.Column("completeness", sa.Integer(), server_default="0"))
    op.add_column("ai_website_builds", sa.Column("language", sa.String(length=20), server_default="English"))
    op.add_column("ai_website_builds", sa.Column("tone", sa.String(length=20), server_default="warm"))


def downgrade() -> None:
    op.drop_column("ai_website_builds", "tone")
    op.drop_column("ai_website_builds", "language")
    op.drop_column("ai_website_builds", "completeness")
    op.drop_column("ai_website_builds", "rewrite_date")
    op.drop_column("ai_website_builds", "rewrites_used")
