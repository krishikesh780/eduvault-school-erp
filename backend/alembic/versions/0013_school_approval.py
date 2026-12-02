"""0013 school approval status

Self-registered schools must never receive the full ERP before a platform
admin reviews them. Adds an explicit lifecycle on `schools`:

    pending  -> just registered, modules locked
    active   -> approved by super admin
    rejected -> declined (kept for re-application / support)
    suspended-> was active, access revoked by admin

Existing schools are backfilled to `active` so no demo tenant loses access.

Revision ID: 0013_school_approval
Revises: 0012_gallery_show_all
Create Date: 2026-12-03

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0013_school_approval"
down_revision: Union[str, None] = "0012_gallery_show_all"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(table: str, column: str) -> bool:
    return column in {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    if not _has_column("schools", "status"):
        op.add_column("schools", sa.Column("status", sa.String(20), server_default="active"))
    if not _has_column("schools", "review_note"):
        op.add_column("schools", sa.Column("review_note", sa.Text(), server_default=""))
    if not _has_column("schools", "approved_at"):
        op.add_column("schools", sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True))

    op.execute("UPDATE schools SET status = 'active' WHERE status IS NULL OR status = ''")
    op.execute("CREATE INDEX IF NOT EXISTS ix_schools_status ON schools (status)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_schools_status")
    op.drop_column("schools", "approved_at")
    op.drop_column("schools", "review_note")
    op.drop_column("schools", "status")
