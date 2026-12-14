# Reseller — Backlog

Unprioritised ideas. Move an item into P1/P2/P3 only when it has a decision and an owner.
Nothing here is a commitment.

---

## Panel / UX

- [ ] Reseller dashboard: "3 clients expiring in 7 days" card with a one-click renew-all
- [ ] Quick-start presets per category (school / gym / clinic) so a client site is 1 click
- [ ] "Copy invite link" button, not only email — resellers often share on WhatsApp
- [ ] WhatsApp share of the client's live URL after publishing
- [ ] Reseller can create a draft site with no slot, pay later (needs a decision on abuse)
- [ ] Client-facing onboarding checklist (logo, phone, 3 photos) with a progress ring
- [ ] Mobile-friendly reseller panel (most resellers will work from a phone)
- [ ] Hindi / Gujarati UI toggle for resellers

## Money

- [ ] Auto top-up when balance falls below a threshold
- [ ] Slot expiry reminder email 30/7/1 days before
- [ ] Pro-rated refund on early cancellation
- [ ] Referral commission for resellers who bring other resellers
- [ ] Credit notes downloadable as PDF

## Domain

- [ ] Reseller buys the domain on the client's behalf and pays from the wallet
- [ ] Domain renewal reminder surfaced in the reseller panel
- [ ] One-click transfer of a domain between two of the reseller's own clients
- [ ] DNS health badge per client (all four rows green / which one is wrong)

## Growth

- [ ] Public reseller signup page with plan selection → Super Admin approval
- [ ] Reseller marketplace: reseller's own pricing page for their clients
- [ ] Lead handoff: client enquiries forwarded to the reseller's email
- [ ] White-label email templates for client-facing notifications

## Operations

- [ ] Reseller-level audit log view (their own actions only)
- [ ] Impersonate reseller for support (fully audited)
- [ ] Bulk export of all client sites as a zip for offboarding
- [ ] Usage report: which reseller's clients actually log in / publish

## Things we decided NOT to do

- A reseller inside the `schools` table — breaks 46 existing `School.role` filters
- Reseller setting the client's password directly — invite link only
- Storing the reseller's own selling price — it is their business, not ours
- Hardcoded per-slot price — every reseller has their own `price_per_slot_minor`
