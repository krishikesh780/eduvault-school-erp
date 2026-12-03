"""0014 demo lead category and country

The public "Request Free Demo" form is nation-wide and multi-category, so each
lead now carries the business category and the visitor's country alongside the
existing contact fields. Both are additive and nullable-safe.

Revision ID: 0014_demo_lead_geo
Revises: 0013_school_approval
Create Date: 2026-12-03

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0014_demo_lead_geo"
down_revision: Union[str, None] = "0013_school_approval"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_column("saas_demo_enquiries", "category"):
        op.add_column("saas_demo_enquiries", sa.Column("category", sa.String(40), server_default=""))
    if not _has_column("saas_demo_enquiries", "country"):
        op.add_column("saas_demo_enquiries", sa.Column("country", sa.String(60), server_default=""))


def downgrade() -> None:
    op.drop_column("saas_demo_enquiries", "country")
    op.drop_column("saas_demo_enquiries", "category")
