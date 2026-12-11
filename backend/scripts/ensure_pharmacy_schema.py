"""Create the pharmacy module tables (idempotent, every dialect).

Boot already calls the same `checkfirst=True` creation inside `init_db`, but a
release that runs Alembic on a fresh production database can apply this first:

    cd backend
    python scripts/ensure_pharmacy_schema.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db.database import engine  # noqa: E402
from app.models.models import (  # noqa: E402
    PharmacyBatch,
    PharmacyCatalogPublication,
    PharmacyCatalogSetting,
    PharmacyComplianceProfile,
    PharmacyImportJob,
    PharmacyProduct,
    PharmacyPurchase,
    PharmacyPurchaseItem,
    PharmacySale,
    PharmacySaleItem,
    PharmacySyncKey,
    PharmacySyncSetting,
)

TABLES = (
    PharmacyProduct,
    PharmacyPurchase,
    PharmacyBatch,
    PharmacyPurchaseItem,
    PharmacySale,
    PharmacySaleItem,
    PharmacyImportJob,
    PharmacyCatalogSetting,
    PharmacyCatalogPublication,
    PharmacyComplianceProfile,
    PharmacySyncSetting,
    PharmacySyncKey,
)


def main() -> int:
    for model in TABLES:
        model.__table__.create(bind=engine, checkfirst=True)
        print(f"ok  {model.__tablename__}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
