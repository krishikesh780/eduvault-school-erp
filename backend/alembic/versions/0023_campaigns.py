"""0023 campaign centre — Super Admin broadcasts + data-receipt alert settings.

Adds `automation_campaigns` (composed/scheduled mail), `automation_campaign_sends`
(per-recipient ledger with a unique guard) and `platform_alert_settings` (which
arrivals email the Super Admin).

Revision ID: 0023_campaigns
Revises: 0022_plan_modules
Create Date: 2026-12-07
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0023_campaigns"
down_revision: Union[str, None] = "0022_plan_modules"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "automation_campaigns",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("audience", sa.String(length=20), server_default="clients", nullable=True),
        sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
        sa.Column("trigger", sa.String(length=40), server_default="manual", nullable=True),
        sa.Column("name", sa.String(length=140), server_default="", nullable=True),
        sa.Column("subject", sa.String(length=200), server_default="", nullable=True),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="draft", nullable=True),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("recipients", sa.Integer(), server_default="0", nullable=True),
        sa.Column("delivered", sa.Integer(), server_default="0", nullable=True),
        sa.Column("failed", sa.Integer(), server_default="0", nullable=True),
        sa.Column("created_by", sa.String(length=160), server_default="", nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_automation_campaigns_audience", "automation_campaigns", ["audience"])
    op.create_index("ix_automation_campaigns_school_id", "automation_campaigns", ["school_id"])
    op.create_index("ix_automation_campaigns_status", "automation_campaigns", ["status"])
    op.create_index("ix_automation_campaigns_scheduled_at", "automation_campaigns", ["scheduled_at"])

    op.create_table(
        "automation_campaign_sends",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "campaign_id",
            sa.Integer(),
            sa.ForeignKey("automation_campaigns.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
        sa.Column("name", sa.String(length=140), server_default="", nullable=True),
        sa.Column("email", sa.String(length=160), server_default="", nullable=True),
        sa.Column("email_norm", sa.String(length=160), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="sent", nullable=True),
        sa.Column("detail", sa.String(length=300), server_default="", nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("campaign_id", "email_norm", name="uq_campaign_send_email"),
    )
    op.create_index("ix_automation_campaign_sends_campaign_id", "automation_campaign_sends", ["campaign_id"])
    op.create_index("ix_automation_campaign_sends_school_id", "automation_campaign_sends", ["school_id"])
    op.create_index("ix_automation_campaign_sends_email_norm", "automation_campaign_sends", ["email_norm"])

    op.create_table(
        "platform_alert_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("event", sa.String(length=40), nullable=False),
        sa.Column("is_enabled", sa.Boolean(), server_default=sa.true(), nullable=True),
        sa.Column("to_emails", sa.String(length=400), server_default="", nullable=True),
        sa.Column("subject", sa.String(length=200), server_default="", nullable=True),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("event", name="uq_platform_alert_event"),
    )
    op.create_index("ix_platform_alert_settings_event", "platform_alert_settings", ["event"])


def downgrade() -> None:
    op.drop_table("platform_alert_settings")
    op.drop_table("automation_campaign_sends")
    op.drop_table("automation_campaigns")
