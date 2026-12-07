"""0018 plan entitlements

Pricing → permissions contract (see app/core/plans.py):

* `billing_plans.limits_json`     quota + feature flags a plan grants
* `billing_plans.custom_price`    "Custom / talk to us" tier marker
* `client_subscriptions.limits_json`  per-client negotiated overrides
* `plan_usage`                     monthly meters (distinct theme edits, AI builds)

Idempotent: every step checks the live schema first, so this migration is safe
to re-run and safe on both SQLite and Postgres.

Revision ID: 0018_plan_entitlements
Revises: 0017_billing_pos
Create Date: 2026-12-05

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0018_plan_entitlements"
down_revision: Union[str, None] = "0017_billing_pos"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_table(name: str) -> bool:
    return name in set(sa.inspect(op.get_bind()).get_table_names())


def _columns(table: str) -> set:
    if not _has_table(table):
        return set()
    return {col["name"] for col in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    plan_cols = _columns("billing_plans")
    if plan_cols and "limits_json" not in plan_cols:
        op.add_column("billing_plans", sa.Column("limits_json", sa.Text(), server_default="{}"))
    if plan_cols and "custom_price" not in plan_cols:
        op.add_column("billing_plans", sa.Column("custom_price", sa.Boolean(), server_default=sa.false()))

    sub_cols = _columns("client_subscriptions")
    if sub_cols and "limits_json" not in sub_cols:
        op.add_column("client_subscriptions", sa.Column("limits_json", sa.Text(), server_default="{}"))

    if not _has_table("plan_usage"):
        op.create_table(
            "plan_usage",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("school_id", sa.Integer(), sa.ForeignKey("schools.id", ondelete="CASCADE"), nullable=False),
            sa.Column("period", sa.String(7), server_default=""),
            sa.Column("kind", sa.String(80), server_default=""),
            sa.Column("count", sa.Integer(), server_default="1"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("school_id", "period", "kind", name="uq_plan_usage_meter"),
        )
        op.create_index("ix_plan_usage_school_id", "plan_usage", ["school_id"])
        op.create_index("ix_plan_usage_period", "plan_usage", ["period"])
        op.create_index("ix_plan_usage_kind", "plan_usage", ["kind"])


def downgrade() -> None:
    if _has_table("plan_usage"):
        op.drop_table("plan_usage")
    if "limits_json" in _columns("client_subscriptions"):
        op.drop_column("client_subscriptions", "limits_json")
    if "custom_price" in _columns("billing_plans"):
        op.drop_column("billing_plans", "custom_price")
    if "limits_json" in _columns("billing_plans"):
        op.drop_column("billing_plans", "limits_json")
