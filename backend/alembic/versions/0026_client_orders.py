"""0026 client orders — the "My Orders" plan-purchase ledger.

`client_subscriptions` is the *live* row (one per school, overwritten on every
plan change). That loses history: after an upgrade a client can no longer see the
Free plan it started on. `client_orders` is append-only — one row per activation
(signup, paid checkout, admin assignment) with the plan snapshotted at that time.

Idempotent like 0024: the app's SQLite boot already creates model tables, and
production runs this revision, so both paths must converge without error.

Revision ID: 0026_client_orders
Revises: 0025_schema_parity
Create Date: 2026-12-09
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0026_client_orders"
down_revision: Union[str, None] = "0025_schema_parity"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _inspector():
    return sa.inspect(op.get_bind())


def upgrade() -> None:
    insp = _inspector()
    if "client_orders" in insp.get_table_names():
        return

    op.create_table(
        "client_orders",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "school_id",
            sa.Integer(),
            sa.ForeignKey("schools.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "plan_id",
            sa.Integer(),
            sa.ForeignKey("billing_plans.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("plan_code", sa.String(length=40), server_default="", nullable=True),
        sa.Column("plan_name", sa.String(length=120), server_default="", nullable=True),
        sa.Column("billing_cycle", sa.String(length=20), server_default="monthly", nullable=True),
        sa.Column("price_minor", sa.Integer(), server_default="0", nullable=True),
        sa.Column("currency", sa.String(length=8), server_default="INR", nullable=True),
        sa.Column("status", sa.String(length=20), server_default="active", nullable=True),
        sa.Column("source", sa.String(length=16), server_default="admin", nullable=True),
        sa.Column("reference", sa.String(length=120), nullable=True),
        sa.Column("started_on", sa.String(length=10), server_default="", nullable=True),
        sa.Column("renews_on", sa.String(length=10), server_default="", nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("school_id", "reference", name="uq_client_order_reference"),
    )
    op.create_index("ix_client_orders_school_id", "client_orders", ["school_id"])
    op.create_index("ix_client_orders_plan_code", "client_orders", ["plan_code"])
    op.create_index("ix_client_orders_status", "client_orders", ["status"])
    op.create_index("ix_client_orders_source", "client_orders", ["source"])
    op.create_index("ix_client_orders_created_at", "client_orders", ["created_at"])


def downgrade() -> None:
    insp = _inspector()
    if "client_orders" not in insp.get_table_names():
        return
    existing = {i["name"] for i in insp.get_indexes("client_orders")}
    for name in (
        "ix_client_orders_created_at",
        "ix_client_orders_source",
        "ix_client_orders_status",
        "ix_client_orders_plan_code",
        "ix_client_orders_school_id",
    ):
        if name in existing:
            op.drop_index(name, table_name="client_orders")
    op.drop_table("client_orders")
