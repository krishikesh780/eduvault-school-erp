"""0028 schools.is_demo — mark the tenants that ship with the product.

The demo logins on the landing page (DPIA / St. Xavier's / Greenwood) are real
rows in `schools`, so a permanent delete could wipe a demo account and break the
public "try a demo school" buttons. The protection is data on the row rather than
an email allowlist inside the delete handler.

Idempotent like 0024/0026/0027: the app's SQLite boot already adds the column and
production runs this revision, so both paths must converge without error.

Revision ID: 0028_school_is_demo
Revises: 0027_plan_changes
Create Date: 2026-12-09
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0028_school_is_demo"
down_revision: Union[str, None] = "0027_plan_changes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(insp, table: str, column: str) -> bool:
    try:
        return any(c["name"] == column for c in insp.get_columns(table))
    except Exception:  # noqa: BLE001 - table may not exist yet
        return False


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    if "schools" not in set(insp.get_table_names()):
        return
    if not _has_column(insp, "schools", "is_demo"):
        op.add_column(
            "schools",
            sa.Column("is_demo", sa.Boolean(), server_default=sa.false(), nullable=True),
        )
    # Backfill in one statement: the demo tenants are a fixed, known set.
    op.execute(
        sa.text(
            "UPDATE schools SET is_demo = TRUE WHERE email IN "
            "('dpia@eduvault.in', 'xaviers@eduvault.in', 'greenwood@eduvault.in')"
        )
    )


def downgrade() -> None:
    insp = sa.inspect(op.get_bind())
    if "schools" not in set(insp.get_table_names()):
        return
    if _has_column(insp, "schools", "is_demo"):
        op.drop_column("schools", "is_demo")
