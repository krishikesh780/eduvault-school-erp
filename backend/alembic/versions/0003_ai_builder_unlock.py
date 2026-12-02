"""0003 AI builder unlock request columns

Revision ID: 0003_ai_builder_unlock
Revises: 0002_ai_builder_quick
Create Date: 2026-12-02

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003_ai_builder_unlock"
down_revision: Union[str, None] = "0002_ai_builder_quick"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("ai_website_builds", sa.Column("unlock_requested_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("ai_website_builds", sa.Column("unlock_request_note", sa.Text(), server_default=""))


def downgrade() -> None:
    op.drop_column("ai_website_builds", "unlock_request_note")
    op.drop_column("ai_website_builds", "unlock_requested_at")
