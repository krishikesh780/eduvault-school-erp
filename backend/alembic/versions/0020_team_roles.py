"""0020 team roles — let a platform team member carry a custom RBAC role.

`admin_team_members.role_label` was a closed enum, so a role created in the
Access editor could never be attached to a team member. `role_id` points at the
`roles` row instead; `role_label` stays for legacy rows.

Revision ID: 0020_team_roles
Revises: 0019_control_plane
Create Date: 2026-12-06
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0020_team_roles"
down_revision: Union[str, None] = "0019_control_plane"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("admin_team_members") as batch_op:
        batch_op.add_column(sa.Column("role_id", sa.Integer(), nullable=True))
        batch_op.create_index("ix_admin_team_members_role_id", ["role_id"])


def downgrade() -> None:
    with op.batch_alter_table("admin_team_members") as batch_op:
        batch_op.drop_index("ix_admin_team_members_role_id")
        batch_op.drop_column("role_id")
