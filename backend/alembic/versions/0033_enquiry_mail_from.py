"""0033 enquiry mail from/cc columns

Persist the mailbox that sent each enquiry email and the CC address so the
Leads inbox can show Email sent and the sender.

Revision ID: 0033_enquiry_mail_from
Revises: 0032_tenant_smtp
Create Date: 2026-12-22
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0033_enquiry_mail_from"
down_revision: Union[str, None] = "0032_tenant_smtp"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "enquiry_mail_logs" not in tables:
        return
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("enquiry_mail_logs")}
    if "from_email" not in cols:
        op.add_column(
            "enquiry_mail_logs",
            sa.Column("from_email", sa.String(160), server_default=""),
        )
    if "cc_email" not in cols:
        op.add_column(
            "enquiry_mail_logs",
            sa.Column("cc_email", sa.String(160), server_default=""),
        )


def downgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "enquiry_mail_logs" not in tables:
        return
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("enquiry_mail_logs")}
    if "cc_email" in cols:
        op.drop_column("enquiry_mail_logs", "cc_email")
    if "from_email" in cols:
        op.drop_column("enquiry_mail_logs", "from_email")
