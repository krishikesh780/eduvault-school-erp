"""0029 pharmacy compliance — UP FSDA disclosures, generic names, import kind.

Adds the three model changes that shipped with the pharmacy compliance module but
never had an owning revision:

- `pharmacy_products.generic_name`  (generic/salt name disclosed to customers)
- `pharmacy_import_jobs.kind`       (`bill` | `stock` register imports)
- `pharmacy_compliance_profiles`    (drug licence, registered pharmacist,
  licensed premises, hospital PTR/PTC flag and the published JSON snapshot)

Idempotent like 0024/0026/0028: a local SQLite database may already carry the
columns from `Base.metadata.create_all`, so every step checks first.

Revision ID: 0029_pharmacy_compliance
Revises: 0028_school_is_demo
Create Date: 2026-12-10
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0029_pharmacy_compliance"
down_revision: Union[str, None] = "0028_school_is_demo"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(insp, table: str, column: str) -> bool:
    try:
        return any(c["name"] == column for c in insp.get_columns(table))
    except Exception:  # noqa: BLE001 - table may not exist yet
        return False


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    tables = set(insp.get_table_names())

    if "pharmacy_products" in tables and not _has_column(insp, "pharmacy_products", "generic_name"):
        op.add_column(
            "pharmacy_products",
            sa.Column("generic_name", sa.String(length=200), server_default="", nullable=True),
        )

    if "pharmacy_import_jobs" in tables and not _has_column(insp, "pharmacy_import_jobs", "kind"):
        op.add_column(
            "pharmacy_import_jobs",
            sa.Column("kind", sa.String(length=20), server_default="bill", nullable=True),
        )

    insp = sa.inspect(op.get_bind())
    if "pharmacy_compliance_profiles" not in set(insp.get_table_names()):
        op.create_table(
            "pharmacy_compliance_profiles",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "school_id",
                sa.Integer(),
                sa.ForeignKey("schools.id", ondelete="CASCADE"),
                nullable=False,
                unique=True,
            ),
            # Drug licence
            sa.Column("dl_number", sa.String(length=80), server_default=""),
            sa.Column("dl_form", sa.String(length=20), server_default="20"),
            sa.Column("dl_holder_name", sa.String(length=200), server_default=""),
            sa.Column("dl_issuing_authority", sa.String(length=200), server_default=""),
            sa.Column("dl_valid_from", sa.String(length=10), server_default=""),
            sa.Column("dl_valid_to", sa.String(length=10), server_default=""),
            sa.Column("dl_cert_url", sa.String(length=300), server_default=""),
            # Registered pharmacist
            sa.Column("pharmacist_name", sa.String(length=200), server_default=""),
            sa.Column("pharmacist_reg_no", sa.String(length=80), server_default=""),
            sa.Column("pharmacist_council", sa.String(length=200), server_default=""),
            sa.Column("pharmacist_valid_from", sa.String(length=10), server_default=""),
            sa.Column("pharmacist_valid_to", sa.String(length=10), server_default=""),
            sa.Column("pharmacist_photo_url", sa.String(length=300), server_default=""),
            # Licensed premises
            sa.Column("premises_line1", sa.String(length=240), server_default=""),
            sa.Column("premises_line2", sa.String(length=240), server_default=""),
            sa.Column("premises_city", sa.String(length=100), server_default=""),
            sa.Column("premises_state", sa.String(length=100), server_default=""),
            sa.Column("premises_pin", sa.String(length=20), server_default=""),
            sa.Column("premises_phone", sa.String(length=40), server_default=""),
            # Hospital pharmacy transparency (PTR / PTC / MRP)
            sa.Column("is_hospital_pharmacy", sa.Boolean(), server_default=sa.false()),
            # Publish state
            sa.Column("is_published", sa.Boolean(), server_default=sa.false()),
            sa.Column("published_json", sa.Text(), server_default="{}"),
            sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("published_by", sa.String(length=160), server_default=""),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index(
            "ix_pharmacy_compliance_profiles_is_published",
            "pharmacy_compliance_profiles",
            ["is_published"],
        )


def downgrade() -> None:
    insp = sa.inspect(op.get_bind())
    tables = set(insp.get_table_names())
    if "pharmacy_compliance_profiles" in tables:
        op.drop_table("pharmacy_compliance_profiles")
    if "pharmacy_products" in tables and _has_column(insp, "pharmacy_products", "generic_name"):
        op.drop_column("pharmacy_products", "generic_name")
    if "pharmacy_import_jobs" in tables and _has_column(insp, "pharmacy_import_jobs", "kind"):
        op.drop_column("pharmacy_import_jobs", "kind")
