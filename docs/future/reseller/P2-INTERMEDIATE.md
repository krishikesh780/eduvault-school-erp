# P2 — Intermediate

Goal: a reseller can do everything from a panel, and a client gets a real login.
Start only after P1 is merged and the tests are green.

---

## Task 2.1 — Reseller panel shell

- `frontend/src/pages/ResellerPage.jsx` at `/reseller` (own layout, not the school `Layout.jsx`).
- Sidebar: **Clients · New Client · Wallet · Slots · Account**.
- Nav and buttons derive from `reseller_permissions` returned by the login payload —
  same `usePermission()` pattern the tenant app uses. Codes only, no role names.
- Route guard: `GET /reseller/me` on boot; 401/403 → redirect to `/reseller/login`.

---

## Task 2.2 — Client list + detail

- Table: name, category, domain, status, expiry, slot, `Open` / `Renew` / `Suspend`.
- Detail tabs reuse the existing Super Admin client-control components where possible
  (theme, content, domain), but every request is scoped by the reseller dependency in P1.
- The domain tab is the existing `ClientDomainPanel` with `schoolId` — no new DNS logic.

---

## Task 2.3 — Email invite instead of a password

Reseller does not set the client's password.

1. `POST /reseller/clients/{id}/invite` → creates a one-time token
   (reuse the pattern behind `GET/POST /auth/reset-password`, `auth.py:649`/`:664`,
   or add a dedicated `client_invites` table with `token_hash`, `expires_at`, `used_at`).
2. Email contains `/<category>/accept-invite?token=...`.
3. Client sets their password → normal `AuthUser` + `school_admin` role → can log in.

Rules: token is hashed at rest, single-use, expires in 7 days, resend invalidates the old one.

---

## Task 2.4 — Renewal

- `POST /reseller/clients/{id}/renew {years: 1}`:
  - debit `price_per_slot_minor * years` from the wallet
  - extend `reseller_slots.expires_on`
  - unsuspend the tenant if it had lapsed
- Panel shows "expires in N days" with an amber/red tone — same visual language as the
  domain connection states.

---

## Task 2.5 — Expiry sweep

Extend `sweep_expired` (`backend/app/core/subscriptions.py:308`) with a reseller pass:

- `status = "assigned"` and `expires_on < today` → slot `expired`, tenant `suspended`.
- **Do not unpublish or delete the website.** Data stays; the public site returns a
  holding page or 404. Restoring is one renewal, not a rebuild.
- Idempotent: running the sweep twice changes nothing the second time.
- Audit every transition (`reseller.slot.expired`).

---

## Task 2.6 — Super Admin screens

- `/admin/resellers` list: name, price, wallet, unused/assigned/expired slots, revenue.
- Detail: wallet ledger (append-only, read-only in UI), clients, top-up form with
  reference number, price editor, transfer a client to another reseller.
- All actions audited via the existing `write_audit`.

---

## Task 2.7 — Working-mode polish (what makes it feel finished)

- Empty states: "No slots left — top up your wallet" with the exact amount needed.
- Slot purchase shows the price before confirming: `5 slots × ₹2000 = ₹10,000`.
- A reseller sees the **exact** amount required to renew every expiring client in one line.
- Error copy: never "403" — "This client belongs to another reseller."

---

## Task 2.8 — Tests

- Invite token: single use, expires, resend invalidates, hashed at rest.
- Renewal extends expiry and unsuspends in one transaction.
- Sweep suspends exactly the expired slots, twice is a no-op.
- Reseller detail endpoint for a foreign client → 404.
- Frontend build + the existing RBAC matrix test still pass.

---

## P2 done means

A non-technical reseller can sign in, buy slots, create a client, email the invite,
pick a theme, connect a custom domain and renew — without calling us.
