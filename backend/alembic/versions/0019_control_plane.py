"""0019 control plane registry

DB-backed registries so the Super Admin console is data, not code:

* `website_categories`  business verticals (modules, labels, groups, edu flag)
* `admin_panels`        the nine Super Admin sidebar menus (permission-gated)
* `billing_plans.is_featured`  explicit "most popular" marker (no index math)

Idempotent on SQLite and Postgres.

Revision ID: 0019_control_plane
Revises: 0018_plan_entitlements
Create Date: 2026-12-06

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0019_control_plane"
down_revision: Union[str, None] = "0018_plan_entitlements"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_table(name: str) -> bool:
    return name in set(sa.inspect(op.get_bind()).get_table_names())


def _columns(table: str) -> set:
    if not _has_table(table):
        return set()
    return {col["name"] for col in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_table("website_categories"):
        op.create_table(
            "website_categories",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("key", sa.String(40), nullable=False, unique=True, index=True),
            sa.Column("label", sa.String(80), nullable=False, server_default=""),
            sa.Column("short", sa.String(120), server_default=""),
            sa.Column("blurb", sa.Text(), server_default=""),
            sa.Column("emoji", sa.String(8), server_default=""),
            sa.Column("edu", sa.Boolean(), server_default=sa.false(), index=True),
            sa.Column("sort_order", sa.Integer(), server_default="100"),
            sa.Column("is_active", sa.Boolean(), server_default=sa.true(), index=True),
            sa.Column("config_json", sa.Text(), server_default="{}"),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
        )

    if not _has_table("admin_panels"):
        op.create_table(
            "admin_panels",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("key", sa.String(40), nullable=False, unique=True, index=True),
            sa.Column("label", sa.String(80), nullable=False, server_default=""),
            sa.Column("path", sa.String(160), nullable=False, server_default=""),
            sa.Column("icon", sa.String(40), server_default=""),
            sa.Column("permission", sa.String(80), server_default="", index=True),
            sa.Column("group", sa.String(40), server_default="main"),
            sa.Column("sort_order", sa.Integer(), server_default="100"),
            sa.Column("is_active", sa.Boolean(), server_default=sa.true(), index=True),
            sa.Column("external", sa.Boolean(), server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
        )

    plan_cols = _columns("billing_plans")
    if plan_cols and "is_featured" not in plan_cols:
        op.add_column("billing_plans", sa.Column("is_featured", sa.Boolean(), server_default=sa.false()))


def downgrade() -> None:
    if _has_table("admin_panels"):
        op.drop_table("admin_panels")
    if _has_table("website_categories"):
        op.drop_table("website_categories")
    plan_cols = _columns("billing_plans")
    if plan_cols and "is_featured" in plan_cols:
        op.drop_column("billing_plans", "is_featured")
