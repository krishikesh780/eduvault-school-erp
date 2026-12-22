"""0032 tenant SMTP + enquiry mail logs

Clients may send enquiry mail through their own SMTP. Incomplete or disabled
rows fall back to the platform Brevo mailbox. Delivery of both the customer
acknowledgement and the owner alert is recorded in enquiry_mail_logs.

Revision ID: 0032_tenant_smtp
Revises: 0031_custom_domain_unique
Create Date: 2026-12-22
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0032_tenant_smtp"
down_revision: Union[str, None] = "0031_custom_domain_unique"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "tenant_smtp_configs" not in tables:
        op.create_table(
            "tenant_smtp_configs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=False),
            sa.Column("is_enabled", sa.Boolean(), server_default=sa.false()),
            sa.Column("host", sa.String(180), server_default=""),
            sa.Column("port", sa.Integer(), server_default="587"),
            sa.Column("smtp_user", sa.String(180), server_default=""),
            sa.Column("password_enc", sa.Text(), server_default=""),
            sa.Column("from_email", sa.String(160), server_default=""),
            sa.Column("from_name", sa.String(120), server_default=""),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_tenant_smtp_configs_school_id", "tenant_smtp_configs", ["school_id"], unique=True)
    if "enquiry_mail_logs" not in tables:
        op.create_table(
            "enquiry_mail_logs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=True),
            sa.Column("inquiry_id", sa.Integer(), nullable=True),
            sa.Column("role", sa.String(20), server_default="customer"),
            sa.Column("to_email", sa.String(160), server_default=""),
            sa.Column("transport", sa.String(20), server_default="platform"),
            sa.Column("status", sa.String(20), server_default="sent"),
            sa.Column("detail", sa.String(300), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_enquiry_mail_logs_school_id", "enquiry_mail_logs", ["school_id"])
        op.create_index("ix_enquiry_mail_logs_inquiry_id", "enquiry_mail_logs", ["inquiry_id"])


def downgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "enquiry_mail_logs" in tables:
        op.drop_table("enquiry_mail_logs")
    if "tenant_smtp_configs" in tables:
        op.drop_table("tenant_smtp_configs")
