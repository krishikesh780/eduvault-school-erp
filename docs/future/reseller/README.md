# Reseller Panel — Future Build Plan

Status: **not started**. This folder is the single source of truth for the reseller funnel.
Build order is by difficulty: **P1 (easy) → P2 (intermediate) → P3 (advanced)**.
Only P1 is the MVP; nothing after P1 should be started before P1 is live and tested.

---

## 1. Business model (agreed)

| Item | Decision |
|---|---|
| Reseller buy price | **Configurable per reseller** (`price_per_slot_minor`), never hardcoded |
| Billing unit | 1 website slot = 1 client website, 1 year |
| Payment | **Prepaid wallet** — reseller pays first, slots are issued after credit |
| Top-up | Super Admin confirms a manual UPI/bank payment → wallet credit |
| Client price | Reseller's own call. We never store or see it |
| Reseller panel | Simple, on EduVault brand. White-label is P3 |
| Client login | **Email invite link** → client sets their own password |

---

## 2. Non-negotiables (security boundary)

These are the rules that make this feature safe. Breaking any one of them is a data leak.

1. **Do not add `role="reseller"` to `schools`.** 46 queries filter on `School.role`
   (`backend/app/api/v1/website.py` alone has 18), so a reseller row would leak into
   every client list, billing list and feature list. Resellers get their **own table**.
2. Every reseller endpoint resolves the school server-side and asserts
   `School.reseller_id == current_reseller.id` before returning anything.
   UI hiding is not a boundary.
3. One slot is consumed by exactly one client — enforced by a partial unique index,
   not by an `if` in Python.
4. Wallet can never go negative — debit and slot issue happen in **one transaction**.
5. Permission **codes** only (`reseller.clients.create`), never role-name checks.
6. Append-only ledger. Balance is derived from the last row, never updated in place.

---

## 3. Data model (target)

```
resellers(id, name, email UNIQUE, password_hash, code UNIQUE,
          price_per_slot_minor, currency, is_active, created_at)

reseller_ledger(id, reseller_id, kind, amount_minor, slots,
                balance_after_minor, reference, note, created_by, created_at)
   kind = topup | slot_purchase | refund | adjustment      # append-only

reseller_slots(id, reseller_id, school_id NULL, status,
               purchased_on, expires_on, price_minor, order_ref)
   status = unused | assigned | expired | released

schools.reseller_id  (nullable, indexed)
```

Money is stored in **minor units** (paise), matching `ClientOrder.price_minor`
(`backend/app/models/models.py:1077`).

---

## 4. Where it plugs into the existing code

| Need | Existing anchor |
|---|---|
| Reseller login | `POST /auth/login` (`backend/app/api/v1/auth.py:439`), `_issue_tokens` (:264) |
| Permission catalog + seed | `backend/app/db/auth_seed.py:15` (`PERMISSION_CATALOG`) |
| Admin-guard pattern to copy | `require_admin_perm` (`backend/app/core/auth.py:722`) |
| Client creation to reuse | `POST /website/admin/clients` (`backend/app/api/v1/website.py:10588`) |
| Client password reset (invite reuse) | `GET/POST /auth/reset-password` (`auth.py:649`, `:664`) |
| Plan quotas | `QUOTA_FIELDS` (`backend/app/core/plans.py:55`), `custom_domains` already exists |
| Orders ledger to mirror | `ClientOrder` (`backend/app/models/models.py:1053`) |
| Expiry sweep | `sweep_expired` (`backend/app/core/subscriptions.py:308`) |
| Migrations | latest is `0031_custom_domain_unique` → new one is `0032` |

---

## 5. Phases

| Phase | Difficulty | Scope | Doc |
|---|---|---|---|
| **P1** | Easy | DB tables, wallet, slot purchase, create client, list own clients. Super Admin does everything by hand around it | [P1-MVP.md](P1-MVP.md) |
| **P2** | Intermediate | Reseller panel UI, email invite, renew, theme/domain setup, full Super Admin screens | [P2-INTERMEDIATE.md](P2-INTERMEDIATE.md) |
| **P3** | Advanced | Online payments, white-label, analytics, API keys, bulk | [P3-ADVANCED.md](P3-ADVANCED.md) |
| — | Backlog | Raw idea list, unprioritised | [BACKLOG.md](BACKLOG.md) |

---

## 6. MVP definition (P1 done = shippable)

A reseller can, through the API (no dedicated UI yet):

1. Log in.
2. Have a wallet balance credited by Super Admin.
3. Buy N slots at their configured price.
4. Create a client from an unused slot.
5. See only their own clients.

Super Admin can: create a reseller, set their price, credit the wallet, and see every
reseller's slots and clients. Nothing else. No gateway, no white-label, no renewals.

**Acceptance:** reseller A can never read reseller B's client, and a wallet debit can
never happen without the slot row being created in the same commit.
