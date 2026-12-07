"""0015 lead automation

Email-first lead automation: contacts, drip sequences + steps, enrollments,
the sent-mail ledger, a suppression list and per-owner settings.

`owner_key` is used inside every unique key instead of a nullable `school_id`
because Postgres treats NULLs as distinct, which would leave the platform
prospect pool impossible to de-duplicate.

Revision ID: 0015_lead_automation
Revises: 0014_demo_lead_geo
Create Date: 2026-12-04

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0015_lead_automation"
down_revision: Union[str, None] = "0014_demo_lead_geo"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_table(name: str) -> bool:
    return name in set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    if not _has_table("lead_contacts"):
        op.create_table(
            "lead_contacts",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
            sa.Column("owner_key", sa.String(24), nullable=False, server_default="platform"),
            sa.Column("source", sa.String(40), server_default="manual"),
            sa.Column("source_id", sa.Integer(), nullable=True),
            sa.Column("name", sa.String(140), server_default=""),
            sa.Column("email", sa.String(160), server_default=""),
            sa.Column("email_norm", sa.String(160), nullable=False),
            sa.Column("phone", sa.String(40), server_default=""),
            sa.Column("category", sa.String(40), server_default=""),
            sa.Column("stage", sa.String(30), server_default="new"),
            sa.Column("dob", sa.String(30), server_default=""),
            sa.Column("contact_status", sa.String(20), server_default="ready"),
            sa.Column("opt_out_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("owner_key", "email_norm", name="uq_lead_contact_owner_email"),
        )
        op.create_index("ix_lead_contacts_owner_key", "lead_contacts", ["owner_key"])
        op.create_index("ix_lead_contacts_email_norm", "lead_contacts", ["email_norm"])
        op.create_index("ix_lead_contacts_school_id", "lead_contacts", ["school_id"])
        op.create_index("ix_lead_contacts_contact_status", "lead_contacts", ["contact_status"])

    if not _has_table("lead_sequences"):
        op.create_table(
            "lead_sequences",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
            sa.Column("owner_key", sa.String(24), nullable=False, server_default="platform"),
            sa.Column("category", sa.String(40), server_default="school"),
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("trigger", sa.String(30), server_default="new_lead"),
            sa.Column("trigger_value", sa.String(60), server_default=""),
            sa.Column("is_active", sa.Boolean(), server_default=sa.true()),
            sa.Column("is_system", sa.Boolean(), server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
        )
        op.create_index("ix_lead_sequences_owner_key", "lead_sequences", ["owner_key"])
        op.create_index("ix_lead_sequences_school_id", "lead_sequences", ["school_id"])

    if not _has_table("lead_sequence_steps"):
        op.create_table(
            "lead_sequence_steps",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "sequence_id",
                sa.Integer(),
                sa.ForeignKey("lead_sequences.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("step_no", sa.Integer(), nullable=False),
            sa.Column("delay_hours", sa.Integer(), server_default="0"),
            sa.Column("channel", sa.String(20), server_default="email"),
            sa.Column("subject", sa.String(200), server_default=""),
            sa.Column("body", sa.Text(), server_default=""),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("sequence_id", "step_no", name="uq_lead_step_no"),
        )
        op.create_index("ix_lead_sequence_steps_sequence_id", "lead_sequence_steps", ["sequence_id"])

    if not _has_table("lead_enrollments"):
        op.create_table(
            "lead_enrollments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
            sa.Column("owner_key", sa.String(24), nullable=False, server_default="platform"),
            sa.Column(
                "contact_id",
                sa.Integer(),
                sa.ForeignKey("lead_contacts.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "sequence_id",
                sa.Integer(),
                sa.ForeignKey("lead_sequences.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("status", sa.String(20), server_default="pending"),
            sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("attempts", sa.Integer(), server_default="0"),
            sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_error", sa.String(300), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("contact_id", "sequence_id", name="uq_lead_enrollment"),
        )
        op.create_index("ix_lead_enrollments_owner_key", "lead_enrollments", ["owner_key"])
        op.create_index("ix_lead_enrollments_school_id", "lead_enrollments", ["school_id"])
        op.create_index("ix_lead_enrollments_contact_id", "lead_enrollments", ["contact_id"])
        op.create_index("ix_lead_enrollments_status_run", "lead_enrollments", ["status", "next_run_at"])

    if not _has_table("lead_email_logs"):
        op.create_table(
            "lead_email_logs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
            sa.Column("owner_key", sa.String(24), nullable=False, server_default="platform"),
            sa.Column(
                "enrollment_id",
                sa.Integer(),
                sa.ForeignKey("lead_enrollments.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "step_id",
                sa.Integer(),
                sa.ForeignKey("lead_sequence_steps.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("to_email", sa.String(160), server_default=""),
            sa.Column("subject", sa.String(200), server_default=""),
            sa.Column("status", sa.String(20), server_default="sent"),
            sa.Column("provider_response", sa.String(300), server_default=""),
            sa.Column("sent_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("enrollment_id", "step_id", name="uq_lead_email_step"),
        )
        op.create_index("ix_lead_email_logs_owner_key", "lead_email_logs", ["owner_key"])
        op.create_index("ix_lead_email_logs_school_id", "lead_email_logs", ["school_id"])

    if not _has_table("lead_suppressions"):
        op.create_table(
            "lead_suppressions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("owner_key", sa.String(24), nullable=False, server_default="platform"),
            sa.Column("email_norm", sa.String(160), nullable=False),
            sa.Column("reason", sa.String(40), server_default="opt_out"),
            sa.Column("note", sa.String(240), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("owner_key", "email_norm", name="uq_lead_suppression"),
        )
        op.create_index("ix_lead_suppressions_email_norm", "lead_suppressions", ["email_norm"])

    if not _has_table("lead_automation_settings"):
        op.create_table(
            "lead_automation_settings",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
            sa.Column("owner_key", sa.String(24), nullable=False, server_default="platform"),
            sa.Column("is_enabled", sa.Boolean(), server_default=sa.false()),
            sa.Column("from_name", sa.String(120), server_default=""),
            sa.Column("reply_to", sa.String(160), server_default=""),
            sa.Column("daily_cap", sa.Integer(), server_default="100"),
            sa.Column("timezone_label", sa.String(60), server_default="Asia/Kolkata"),
            sa.Column("backfill_enabled", sa.Boolean(), server_default=sa.false()),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.UniqueConstraint("owner_key", name="uq_lead_setting_owner"),
        )


def downgrade() -> None:
    for table in (
        "lead_automation_settings",
        "lead_suppressions",
        "lead_email_logs",
        "lead_enrollments",
        "lead_sequence_steps",
        "lead_sequences",
        "lead_contacts",
    ):
        if _has_table(table):
            op.drop_table(table)
