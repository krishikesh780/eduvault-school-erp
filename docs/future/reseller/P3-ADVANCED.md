# P3 — Advanced

Goal: reseller becomes a real business product. Each task is independent — pick by demand,
not by order. Every item here needs a written decision before code.

---

## Task 3.1 — Online payments

- Razorpay / UPI checkout for wallet top-up; webhook → `credit()` with the gateway reference.
- Idempotency: one `reference` → one ledger row (unique constraint, like
  `ClientOrder`'s `uq_client_order_reference`).
- Server-side amount verification, never trust the client's amount.
- Failed/abandoned payments write nothing.

---

## Task 3.2 — White-label

- Reseller's own logo, colour, favicon on `/reseller` and on the invite/accept pages.
- Custom reseller domain (e.g. `panel.theirbrand.com`) mapped to our app — this reuses the
  domain flow already built for client websites.
- Email sender name/from must be verified before it is allowed (SPF/DKIM check), otherwise
  invites land in spam.

**Hard rule:** white-label changes skin only. The reseller still cannot read another
reseller's clients — that check lives in the dependency, not the theme.

---

## Task 3.3 — API keys for resellers

- `reseller_api_keys(id, reseller_id, key_hash, label, last_used_at, revoked_at)`
- Scoped endpoints: create client, list clients, purchase slots.
- Rate limit per key; every key action audited.
- Key shown once on creation, hashed at rest, revocable.

---

## Task 3.4 — Analytics

- Per reseller: sites live, sites pending, custom domains connected, expiring in 30 days.
- Revenue: slots sold × price, wallet spent, unused balance — computed from the ledger only.
- No estimation from `schools` counts; the ledger is the truth for money.

---

## Task 3.5 — Bulk operations

- CSV import: create N clients from a sheet (name, category, email, city) → dry-run report
  first, then a single confirm.
- Bulk renew, bulk invite resend.
- Every bulk action writes one audit row per client, not one aggregate row.

---

## Task 3.6 — Tiered / volume pricing (only if asked)

- Price breaks per reseller (`reseller_tiers`), e.g. 1-10 slots at ₹2000, 11+ at ₹1500.
- Applied at purchase time and snapshotted onto the slot row — a later price change must
  never rewrite an old slot.
- This is the same rule as `ClientOrder`: snapshot, don't re-derive.

---

## Task 3.7 — Support surface

- Reseller raises a ticket for a client; Super Admin sees it in one queue.
- Impersonation of a reseller (not their clients) must be audited — Tier 1 rule from the
  multi-tenancy rules.
- Never let a reseller impersonate a client to read their data without a written audit trail.

---

## Task 3.8 — Reliability

- Nightly reconciliation: last ledger balance == sum of movements; alert on mismatch.
- Ledger export (CSV) per reseller per period — resellers will need this for their own books.
- Backups verified as part of the existing `eduvault-backup` job, not a new pipeline.

---

## Open questions (decide before building any of P3)

1. Refunds — who absorbs them, us or the reseller?
2. What happens to a client's website if the reseller disappears (payment stops, no contact)?
   Proposal: 90-day grace, then tenant suspended, data retained.
3. Can a client migrate out of a reseller to a direct plan? Proposal: yes, Super Admin only.
4. Does a slot transfer between resellers — allowed or explicitly forbidden?
5. GST/invoice: does the reseller need a tax invoice with GSTIN from us?
