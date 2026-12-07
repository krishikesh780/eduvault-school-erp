"""0022 plan modules — a plan now decides which modules a tenant may install.

`billing_plans.modules_json` = `{"all": [...], "by_category": {"school": [...]}}`.
Empty means "use this category's built-in module set", so existing plans keep
working unchanged.

Revision ID: 0022_plan_modules
Revises: 0021_domain_mapping
Create Date: 2026-12-06
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0022_plan_modules"
down_revision: Union[str, None] = "0021_domain_mapping"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("billing_plans") as batch_op:
        batch_op.add_column(sa.Column("modules_json", sa.Text(), server_default="{}", nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("billing_plans") as batch_op:
        batch_op.drop_column("modules_json")
