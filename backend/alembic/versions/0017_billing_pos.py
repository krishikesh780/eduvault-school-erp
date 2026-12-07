"""0017 billing POS

Platform billing: plan catalogue, per-client subscriptions, add-on services,
quotations/invoices and the payment ledger.

Money columns are integer minor units (paise). Date columns are ISO
`YYYY-MM-DD` strings so renewals mean the same calendar day on SQLite and
Postgres, and so a stored invoice never shifts across timezones.

Revision ID: 0017_billing_pos
Revises: 0016_automation_provider_configs
Create Date: 2026-12-05

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0017_billing_pos"
down_revision: Union[str, None] = "0016_automation_provider_configs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_table(name: str) -> bool:
    return name in set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    if not _has_table("billing_plans"):
        op.create_table(
            "billing_plans",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("code", sa.String(40), nullable=False),
            sa.Column("name", sa.String(120), nullable=False),
            sa.Column("description", sa.Text(), server_default=""),
            sa.Column("price_minor", sa.Integer(), server_default="0"),
            sa.Column("currency", sa.String(8), server_default="INR"),
            sa.Column("billing_cycle", sa.String(20), server_default="monthly"),
            sa.Column("features_json", sa.Text(), server_default="[]"),
            sa.Column("is_active", sa.Boolean(), server_default=sa.true()),
            sa.Column("is_public", sa.Boolean(), server_default=sa.true()),
            sa.Column("sort_order", sa.Integer(), server_default="100"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_billing_plans_code", "billing_plans", ["code"], unique=True)

    if not _has_table("client_subscriptions"):
        op.create_table(
            "client_subscriptions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=False),
            sa.Column("plan_id", sa.Integer(), sa.ForeignKey("billing_plans.id", ondelete="SET NULL"), nullable=True),
            sa.Column("plan_name", sa.String(120), server_default=""),
            sa.Column("status", sa.String(20), server_default="active"),
            sa.Column("billing_cycle", sa.String(20), server_default="monthly"),
            sa.Column("price_minor", sa.Integer(), server_default="0"),
            sa.Column("currency", sa.String(8), server_default="INR"),
            sa.Column("discount_percent", sa.Integer(), server_default="0"),
            sa.Column("seats", sa.Integer(), server_default="1"),
            sa.Column("started_on", sa.String(10), server_default=""),
            sa.Column("renews_on", sa.String(10), server_default=""),
            sa.Column("trial_ends_on", sa.String(10), server_default=""),
            sa.Column("auto_renew", sa.Boolean(), server_default=sa.true()),
            sa.Column("notes", sa.Text(), server_default=""),
            sa.Column("cancelled_at", sa.String(10), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("school_id", name="uq_client_subscription_school"),
        )
        op.create_index("ix_client_subscriptions_school_id", "client_subscriptions", ["school_id"])
        op.create_index("ix_client_subscriptions_status", "client_subscriptions", ["status"])
        op.create_index("ix_client_subscriptions_renews_on", "client_subscriptions", ["renews_on"])

    if not _has_table("client_services"):
        op.create_table(
            "client_services",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=False),
            sa.Column("name", sa.String(140), nullable=False),
            sa.Column("description", sa.Text(), server_default=""),
            sa.Column("amount_minor", sa.Integer(), server_default="0"),
            sa.Column("currency", sa.String(8), server_default="INR"),
            sa.Column("cycle", sa.String(20), server_default="monthly"),
            sa.Column("quantity", sa.Integer(), server_default="1"),
            sa.Column("is_active", sa.Boolean(), server_default=sa.true()),
            sa.Column("started_on", sa.String(10), server_default=""),
            sa.Column("renews_on", sa.String(10), server_default=""),
            sa.Column("sort_order", sa.Integer(), server_default="100"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_client_services_school_id", "client_services", ["school_id"])

    if not _has_table("billing_documents"):
        op.create_table(
            "billing_documents",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("doc_type", sa.String(16), server_default="invoice"),
            sa.Column("number", sa.String(40), nullable=False),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="SET NULL"), nullable=True),
            sa.Column("client_name", sa.String(180), server_default=""),
            sa.Column("client_email", sa.String(180), server_default=""),
            sa.Column("client_phone", sa.String(40), server_default=""),
            sa.Column("client_address", sa.Text(), server_default=""),
            sa.Column("status", sa.String(20), server_default="draft"),
            sa.Column("issue_date", sa.String(10), server_default=""),
            sa.Column("due_date", sa.String(10), server_default=""),
            sa.Column("period_start", sa.String(10), server_default=""),
            sa.Column("period_end", sa.String(10), server_default=""),
            sa.Column("currency", sa.String(8), server_default="INR"),
            sa.Column("line_items_json", sa.Text(), server_default="[]"),
            sa.Column("subtotal_minor", sa.Integer(), server_default="0"),
            sa.Column("discount_minor", sa.Integer(), server_default="0"),
            sa.Column("tax_percent", sa.Integer(), server_default="0"),
            sa.Column("tax_minor", sa.Integer(), server_default="0"),
            sa.Column("total_minor", sa.Integer(), server_default="0"),
            sa.Column("amount_paid_minor", sa.Integer(), server_default="0"),
            sa.Column("notes", sa.Text(), server_default=""),
            sa.Column("terms", sa.Text(), server_default=""),
            sa.Column("public_token", sa.String(80), nullable=False),
            sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("converted_document_id", sa.Integer(), nullable=True),
            sa.Column("converted_from_id", sa.Integer(), nullable=True),
            sa.Column("created_by", sa.String(160), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_billing_documents_number", "billing_documents", ["number"], unique=True)
        op.create_index("ix_billing_documents_public_token", "billing_documents", ["public_token"], unique=True)
        op.create_index("ix_billing_documents_doc_type", "billing_documents", ["doc_type"])
        op.create_index("ix_billing_documents_status", "billing_documents", ["status"])
        op.create_index("ix_billing_documents_school_id", "billing_documents", ["school_id"])
        op.create_index("ix_billing_documents_issue_date", "billing_documents", ["issue_date"])

    if not _has_table("billing_payments"):
        op.create_table(
            "billing_payments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "document_id",
                sa.Integer(),
                sa.ForeignKey("billing_documents.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="SET NULL"), nullable=True),
            sa.Column("amount_minor", sa.Integer(), server_default="0"),
            sa.Column("currency", sa.String(8), server_default="INR"),
            sa.Column("method", sa.String(24), server_default="upi"),
            sa.Column("reference", sa.String(120), server_default=""),
            sa.Column("paid_on", sa.String(10), server_default=""),
            sa.Column("note", sa.Text(), server_default=""),
            sa.Column("recorded_by", sa.String(160), server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_billing_payments_document_id", "billing_payments", ["document_id"])
        op.create_index("ix_billing_payments_school_id", "billing_payments", ["school_id"])


def downgrade() -> None:
    if _has_table("billing_payments"):
        op.drop_table("billing_payments")
    if _has_table("billing_documents"):
        op.drop_table("billing_documents")
    if _has_table("client_services"):
        op.drop_table("client_services")
    if _has_table("client_subscriptions"):
        op.drop_table("client_subscriptions")
    if _has_table("billing_plans"):
        op.drop_table("billing_plans")
