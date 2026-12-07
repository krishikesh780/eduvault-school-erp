"""0016 automation provider configs

Super Admin-managed gateway credentials for the three outbound channels
(email / whatsapp / sms). One row per channel; secrets stay in `secret_json`
and are never returned by the API.

Revision ID: 0016_automation_provider_configs
Revises: 0015_lead_automation
Create Date: 2026-12-04

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0016_automation_provider_configs"
down_revision: Union[str, None] = "0015_lead_automation"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    if "automation_provider_configs" in set(sa.inspect(op.get_bind()).get_table_names()):
        return
    op.create_table(
        "automation_provider_configs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("channel", sa.String(20), nullable=False),
        sa.Column("provider", sa.String(40), server_default="smtp"),
        sa.Column("is_enabled", sa.Boolean(), server_default=sa.false()),
        sa.Column("config_json", sa.Text(), server_default="{}"),
        sa.Column("secret_json", sa.Text(), server_default="{}"),
        sa.Column("last_tested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_test_status", sa.String(20), server_default=""),
        sa.Column("last_test_note", sa.String(300), server_default=""),
        sa.Column("updated_by", sa.String(160), server_default=""),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_automation_provider_configs_channel",
        "automation_provider_configs",
        ["channel"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("ix_automation_provider_configs_channel", table_name="automation_provider_configs")
    op.drop_table("automation_provider_configs")
