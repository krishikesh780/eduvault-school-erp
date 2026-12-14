# P1 — MVP (Easy)

Goal: the money + slot + client-create loop works end to end, driven by API calls.
No new UI beyond a Super Admin "Resellers" list. If P1 is not live, do not start P2.

**Why this is easy:** every piece already exists in some form — auth tokens, permission
catalog, client creation, wallet-style ledger (`ClientOrder`), expiry sweep. P1 is mostly
composition plus one migration.

---

## Task 1.1 — Migration `0032_reseller`

New file `backend/alembic/versions/0032_resellers.py`, `down_revision = "0031_custom_domain_unique"`.

- `resellers` — `email` UNIQUE, `code` UNIQUE, `price_per_slot_minor` default 200000 (₹2000)
- `reseller_ledger` — index on `(reseller_id, id)`
- `reseller_slots`:
  - partial unique index `uq_reseller_slot_school` on `school_id` `WHERE school_id IS NOT NULL`
    (one slot per client, enforced by the DB)
  - index on `(reseller_id, status)`
  - index on `expires_on`
- `schools.reseller_id` — nullable FK `SET NULL`, indexed

Idempotent like 0024/0028/0031: check `inspect` before creating each object.

Models go in `backend/app/models/models.py` (or `models/reseller_models.py` if the file grows).

---

## Task 1.2 — Reseller identity

- `resellers.password_hash` uses the same PBKDF2 helper as `schools`.
- `POST /auth/reseller-login` in `backend/app/api/v1/auth.py`:
  - returns `{access_token, token_type, reseller: {...}}`
  - token subject is `reseller:<id>` so it can never be mistaken for a school token
- `current_reseller()` dependency: verify token → load row → `is_active` check → 403 if not.
- Permissions seeded in `backend/app/db/auth_seed.py` `PERMISSION_CATALOG`:

```
reseller.wallet.read        reseller.slots.purchase
reseller.clients.read       reseller.clients.create
```

System role `reseller_owner` gets all four; Super Admin gets them via its existing role.

---

## Task 1.3 — Wallet (append-only)

`backend/app/core/reseller_wallet.py`:

- `balance(db, reseller_id)` → last `balance_after_minor` or 0
- `credit(db, reseller_id, amount_minor, kind, reference, note, created_by)` → new ledger row
- `debit(db, reseller_id, amount_minor, kind, reference, note)`:
  - re-read balance **inside** the transaction, `SELECT ... FOR UPDATE` on Postgres
  - raise 402 if `balance - amount < 0`
  - write ledger row with the new balance
- Never `UPDATE` an existing ledger row. Corrections are a new `adjustment` row.

Endpoints:

| Method | Path | Who |
|---|---|---|
| GET | `/reseller/wallet` | reseller (own) |
| POST | `/admin/resellers/{id}/wallet/topup` | super admin |

---

## Task 1.4 — Slots

| Method | Path | Behaviour |
|---|---|---|
| POST | `/reseller/slots/purchase` | body `{slots: N}`; debit `N * price_per_slot_minor`, then create N `unused` slots — one commit |
| GET | `/reseller/slots` | counts by status + list |

Rules:

- `N >= 1` and `N <= 100` per call (sanity cap).
- `expires_on` is set when the slot is **assigned**, not when purchased — the year starts
  at client creation.
- A failed debit must leave zero slot rows behind: single `db.commit()`, `db.rollback()` on error.

---

## Task 1.5 — Create a client from a slot

`POST /reseller/clients` body `{slot_id, name, category, email, city, phone}`.

Inside one transaction:

1. Load slot with `reseller_id = current` and `status = "unused"` → else 404/409.
2. Ensure the email is free in `schools` → 409.
3. Create `School` with `reseller_id = current_reseller.id`, `status = "pending"`
   (the existing approval gate), `role` untouched (`"school"`).
4. Create `SchoolWebsite` (slug via the existing `_unique_slug`).
5. Assign the hidden plan code `reseller_website` (see 1.6).
6. Slot → `status="assigned"`, `school_id`, `expires_on = today + 365d`.
7. `db.commit()`.

Reuse the service logic behind `POST /website/admin/clients`
(`backend/app/api/v1/website.py:10588`) instead of duplicating it — extract the shared
part into a function both callers use.

---

## Task 1.6 — Hidden plan

Add a plan row `code = "reseller_website"` to `backend/app/db/seed/plans.json`:

- limits: `custom_domains = 1`, `staff_seats = 2`, `themes_available = 0` (full catalogue),
  `ai_generations_per_month = 1`
- `is_hidden = true` behaviour: exclude it from every plan-listing endpoint
  (`backend/app/api/v1/billing.py` plan lists) so a retail client never sees it.

---

## Task 1.7 — Super Admin minimum

| Method | Path | Behaviour |
|---|---|---|
| GET | `/admin/resellers` | list + wallet balance + slot counts |
| POST | `/admin/resellers` | create (name, email, password, price, code) |
| PUT | `/admin/resellers/{id}` | price, active flag |
| POST | `/admin/resellers/{id}/wallet/topup` | manual UPI/bank confirm → credit |
| GET | `/admin/resellers/{id}/clients` | that reseller's clients only |
| POST | `/admin/resellers/{id}/clients/{school_id}/reassign` | move a client to another reseller |

All behind `require_admin_perm("manage_schools")`.

---

## Task 1.8 — Tests (`backend/tests/test_reseller.py`)

- Wallet debit cannot go below zero (402, no slot rows created).
- Purchase of 3 slots at ₹2000 → balance drops by 600000 minor, 3 unused slots.
- Same slot used twice → second call 409.
- Reseller A reading reseller B's client → 404 (not 403; do not confirm existence).
- Create client sets `schools.reseller_id`, slot assigned, `expires_on` +365d.
- Hidden plan never appears in the public plan list.

Run:

```powershell
cd D:\School-Management\backend
python -m ruff check app
$env:DATABASE_URL="sqlite:///./tmp_reseller.db"; python -m alembic upgrade head
python -m pytest tests/test_reseller.py -q
python scripts\check_schema_parity.py
```

---

## P1 done means

- Super Admin can create a reseller and credit ₹10,000.
- That reseller buys 5 slots and creates 5 clients via API.
- No reseller can reach another reseller's data.
- Ledger is append-only and the balance always matches the last row.
