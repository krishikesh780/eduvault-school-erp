"""0021 domain mapping — track automatic Cloud Run custom-domain hosting.

Google registers a mapping per client hostname and issues the managed SSL cert.
The Super Admin DNS tab shows that lifecycle, so we keep the last snapshot
(`domain_mapping_json`) and a coarse state (`domain_mapping_status`) per site.

Revision ID: 0021_domain_mapping
Revises: 0020_team_roles
Create Date: 2026-12-06
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0021_domain_mapping"
down_revision: Union[str, None] = "0020_team_roles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("school_websites") as batch_op:
        batch_op.add_column(
            sa.Column("domain_mapping_status", sa.String(length=24), server_default="none", nullable=True)
        )
        batch_op.add_column(
            sa.Column("domain_mapping_json", sa.Text(), server_default="{}", nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("school_websites") as batch_op:
        batch_op.drop_column("domain_mapping_json")
        batch_op.drop_column("domain_mapping_status")
