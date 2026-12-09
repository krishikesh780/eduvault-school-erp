"""0027 plan changes — the prorated plan-change engine's intent record.

`client_subscriptions` keeps the live plan only, and `client_orders` records what
was granted. Neither can answer "the client upgraded on day 10 — how much credit
did the old plan carry, and what were they charged?". `client_plan_changes` is
that row: quoted with the full breakdown before any money moves, then applied
exactly once.

Idempotent like 0024/0026: the app's SQLite boot already creates model tables
and production runs this revision, so both paths must converge without error.

Revision ID: 0027_plan_changes
Revises: 0026_client_orders
Create Date: 2026-12-09
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0027_plan_changes"
down_revision: Union[str, None] = "0026_client_orders"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _inspector():
    return sa.inspect(op.get_bind())


def _has_column(insp, table: str, column: str) -> bool:
    try:
        return any(c["name"] == column for c in insp.get_columns(table))
    except Exception:  # noqa: BLE001 - table may not exist yet
        return False


def upgrade() -> None:
    insp = _inspector()
    tables = set(insp.get_table_names())

    if "client_plan_changes" not in tables:
        op.create_table(
            "client_plan_changes",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "school_id",
                sa.Integer(),
                sa.ForeignKey("schools.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("status", sa.String(length=20), server_default="quoted", nullable=True),
            sa.Column("change_type", sa.String(length=20), server_default="upgrade", nullable=True),
            sa.Column(
                "from_plan_id",
                sa.Integer(),
                sa.ForeignKey("billing_plans.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("from_plan_code", sa.String(length=40), server_default="", nullable=True),
            sa.Column("from_plan_name", sa.String(length=120), server_default="", nullable=True),
            sa.Column("from_price_minor", sa.Integer(), server_default="0", nullable=True),
            sa.Column("from_cycle", sa.String(length=20), server_default="", nullable=True),
            sa.Column(
                "to_plan_id",
                sa.Integer(),
                sa.ForeignKey("billing_plans.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("to_plan_code", sa.String(length=40), server_default="", nullable=True),
            sa.Column("to_plan_name", sa.String(length=120), server_default="", nullable=True),
            sa.Column("to_price_minor", sa.Integer(), server_default="0", nullable=True),
            sa.Column("to_cycle", sa.String(length=20), server_default="", nullable=True),
            sa.Column("effective_on", sa.String(length=10), server_default="", nullable=True),
            sa.Column("period_start", sa.String(length=10), server_default="", nullable=True),
            sa.Column("period_end", sa.String(length=10), server_default="", nullable=True),
            sa.Column("days_total", sa.Integer(), server_default="0", nullable=True),
            sa.Column("days_left", sa.Integer(), server_default="0", nullable=True),
            sa.Column("credit_minor", sa.Integer(), server_default="0", nullable=True),
            sa.Column("charge_minor", sa.Integer(), server_default="0", nullable=True),
            sa.Column("tax_percent", sa.Integer(), server_default="0", nullable=True),
            sa.Column("tax_minor", sa.Integer(), server_default="0", nullable=True),
            sa.Column("total_minor", sa.Integer(), server_default="0", nullable=True),
            sa.Column("currency", sa.String(length=8), server_default="INR", nullable=True),
            sa.Column("renewal_on", sa.String(length=10), server_default="", nullable=True),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("source", sa.String(length=20), server_default="client", nullable=True),
            sa.Column("reference", sa.String(length=120), server_default="", nullable=True),
            sa.Column("created_by", sa.String(length=160), server_default="", nullable=True),
            sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("applied_order_id", sa.Integer(), nullable=True),
            sa.Column("document_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_client_plan_changes_school_id", "client_plan_changes", ["school_id"])
        op.create_index("ix_client_plan_changes_status", "client_plan_changes", ["status"])
        op.create_index("ix_client_plan_changes_change_type", "client_plan_changes", ["change_type"])
        op.create_index("ix_client_plan_changes_effective_on", "client_plan_changes", ["effective_on"])
        op.create_index("ix_client_plan_changes_created_at", "client_plan_changes", ["created_at"])

    # Additive columns on the two existing billing tables. Re-inspected between
    # each add so a partially-applied revision can be re-run safely.
    insp = _inspector()
    if "client_orders" in set(insp.get_table_names()):
        if not _has_column(insp, "client_orders", "change_type"):
            op.add_column("client_orders", sa.Column("change_type", sa.String(length=20), server_default="", nullable=True))
        if not _has_column(insp, "client_orders", "from_plan_code"):
            op.add_column("client_orders", sa.Column("from_plan_code", sa.String(length=40), server_default="", nullable=True))
        if not _has_column(insp, "client_orders", "credit_minor"):
            op.add_column("client_orders", sa.Column("credit_minor", sa.Integer(), server_default="0", nullable=True))
        if not _has_column(insp, "client_orders", "amount_due_minor"):
            op.add_column("client_orders", sa.Column("amount_due_minor", sa.Integer(), server_default="0", nullable=True))
        if not _has_column(insp, "client_orders", "plan_change_id"):
            op.add_column("client_orders", sa.Column("plan_change_id", sa.Integer(), nullable=True))

    insp = _inspector()
    if "billing_plans" in set(insp.get_table_names()):
        if not _has_column(insp, "billing_plans", "proration_policy"):
            op.add_column(
                "billing_plans",
                sa.Column("proration_policy", sa.String(length=20), server_default="", nullable=True),
            )


def downgrade() -> None:
    insp = _inspector()
    tables = set(insp.get_table_names())
    if "billing_plans" in tables and _has_column(insp, "billing_plans", "proration_policy"):
        op.drop_column("billing_plans", "proration_policy")

    if "client_orders" in tables:
        insp = _inspector()
        for name in ("plan_change_id", "amount_due_minor", "credit_minor", "from_plan_code", "change_type"):
            if _has_column(insp, "client_orders", name):
                op.drop_column("client_orders", name)

    insp = _inspector()
    if "client_plan_changes" in set(insp.get_table_names()):
        existing = {i["name"] for i in insp.get_indexes("client_plan_changes")}
        for name in (
            "ix_client_plan_changes_created_at",
            "ix_client_plan_changes_effective_on",
            "ix_client_plan_changes_change_type",
            "ix_client_plan_changes_status",
            "ix_client_plan_changes_school_id",
        ):
            if name in existing:
                op.drop_index(name, table_name="client_plan_changes")
        op.drop_table("client_plan_changes")
