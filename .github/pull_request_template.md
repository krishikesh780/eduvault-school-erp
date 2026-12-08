## What changed

<!-- One or two lines. Link the issue if there is one. -->

## Why

<!-- The bug, the request, or the risk this removes. -->

## How it was verified

- [ ] `ruff check backend/app backend/alembic` passes locally
- [ ] `python backend/scripts/check_lock.py` passes (new runtime dependency pinned in `requirements.lock.txt`)
- [ ] `pytest -q` passes
- [ ] `cd backend && alembic upgrade head && python scripts/check_schema_parity.py` passes (new model column has an owning migration)
- [ ] Screenshot / curl output for UI or API changes

## Risk

- [ ] Database migration (forward-only — mention the rollback story)
- [ ] New runtime dependency (lock updated)
- [ ] Auth / tenancy / permission codes touched
- [ ] Deploy workflow or infra changed
- [ ] None of the above

## Deploy notes

<!-- Anything the operator must do before/after merge: new secret, env var,
staging database, data backfill, feature flag. -->
