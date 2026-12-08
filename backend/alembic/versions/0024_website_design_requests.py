"""0024 website design requests — clients ask for designs by number.

Adds `website_design_requests` (ranked 1..3 design choices + fulfilment state)
and `website_themes.theme_no`, the stable number a client quotes ("theme #37").

Revision ID: 0024_website_design_requests
Revises: 0023_campaigns
Create Date: 2026-12-08
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0024_website_design_requests"
down_revision: Union[str, None] = "0023_campaigns"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _inspector():
    return sa.inspect(op.get_bind())


def upgrade() -> None:
    # `Base.metadata.create_all` on boot can have created these objects already
    # (the app self-heals on startup), so every step checks before it acts.
    insp = _inspector()
    theme_cols = {c["name"] for c in insp.get_columns("website_themes")}
    theme_indexes = {i["name"] for i in insp.get_indexes("website_themes")}
    if "theme_no" not in theme_cols:
        with op.batch_alter_table("website_themes") as batch_op:
            batch_op.add_column(sa.Column("theme_no", sa.Integer(), nullable=True))
    if "ix_website_themes_theme_no" not in theme_indexes:
        op.create_index("ix_website_themes_theme_no", "website_themes", ["theme_no"], unique=False)

    if "website_design_requests" in insp.get_table_names():
        return

    op.create_table(
        "website_design_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "school_id",
            sa.Integer(),
            sa.ForeignKey("schools.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("requested_by_user_id", sa.Integer(), nullable=True),
        sa.Column("category", sa.String(length=40), server_default="school", nullable=True),
        sa.Column("theme_keys_json", sa.Text(), server_default="[]", nullable=True),
        sa.Column("note", sa.Text(), server_default="", nullable=True),
        sa.Column("phone", sa.String(length=40), server_default="", nullable=True),
        sa.Column("requested_domain", sa.String(length=180), server_default="", nullable=True),
        sa.Column("status", sa.String(length=24), server_default="submitted", nullable=True),
        sa.Column("admin_theme_key", sa.String(length=40), server_default="", nullable=True),
        sa.Column("admin_note", sa.Text(), server_default="", nullable=True),
        sa.Column(
            "build_id",
            sa.Integer(),
            sa.ForeignKey("ai_website_builds.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_website_design_requests_school_id", "website_design_requests", ["school_id"])
    op.create_index("ix_website_design_requests_status", "website_design_requests", ["status"])
    op.create_index(
        "ix_website_design_requests_school_status",
        "website_design_requests",
        ["school_id", "status"],
    )


def downgrade() -> None:
    insp = _inspector()
    if "website_design_requests" in insp.get_table_names():
        existing = {i["name"] for i in insp.get_indexes("website_design_requests")}
        for name in (
            "ix_website_design_requests_school_status",
            "ix_website_design_requests_status",
            "ix_website_design_requests_school_id",
        ):
            if name in existing:
                op.drop_index(name, table_name="website_design_requests")
        op.drop_table("website_design_requests")

    theme_cols = {c["name"] for c in insp.get_columns("website_themes")}
    theme_indexes = {i["name"] for i in insp.get_indexes("website_themes")}
    with op.batch_alter_table("website_themes") as batch_op:
        if "ix_website_themes_theme_no" in theme_indexes:
            batch_op.drop_index("ix_website_themes_theme_no")
        if "theme_no" in theme_cols:
            batch_op.drop_column("theme_no")
