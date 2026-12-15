# QA fixtures — run 12091104 (production)

Created 2026-12-09 on `https://smartweb.selectionaim.com`. Every row is throwaway and
gets deleted in the sign-off step. Real logins and passwords are kept in the team
password manager, never in this repository.

## API base

```
https://smartweb.selectionaim.com/api/v1
```

## 1. Growth tenant (main QA sandbox)

| Field | Value |
|---|---|
| Tenant | `QA_ Free School 12091104` (school_id **75**; started free, bumped to Growth so seats exist) |
| Owner login | `<qa-owner-email>` / `<qa-owner-password>` |
| Plan | `growth` (10 seats, 8 modules) |
| Modules | overview, website, admissions, fees, students, attendance, notices, inquiries |
| Seats used | 3 (owner + 2 staff) |

## 2. Staff seats on the growth tenant

| Role | Role id | Login | Password | Codes | Staff id |
|---|---|---|---|---|---|
| Coordinator | 21 | `<qa-coordinator-email>` | `<qa-staff-password>` | 14 | 45 |
| Viewer | 11 | `<qa-viewer-email>` | `<qa-staff-password>` | 9 | 46 |

## 3. Free-plan tenant (plan gating)

| Field | Value |
|---|---|
| Tenant | `QA_ Free Plan School 12091104` (school_id **76**) |
| Owner login | `<qa-free-owner-email>` / `<qa-owner-password>` |
| Plan | `free` (1 seat, 3 modules) |
| Modules | overview, website, notices |

## 4. Platform viewer (Super Admin console, read-only)

| Field | Value |
|---|---|
| Login | `<qa-platform-viewer-email>` / `<qa-viewer-password>` |
| Team member id | 42 |
| Codes | `platform.tenants.manage` (1) |
| Panels | clients, website_requests, plugins, live_site (4 of 11) |
| Verified 403 | `GET /admin/billing/plans`, `GET /admin/billing/settings` |

## 5. Demo tenants (read-only reference, do not mutate)

| Tenant | Login | Notes |
|---|---|---|
| Delhi Public International Academy | `<demo-owner-1>` | starter, 1 seat — **staff creation returns 402 here by design** |
| St. Xavier's Global School | `<demo-owner-2>` | |
| Greenwood International Academy | `<demo-owner-3>` | |
| Platform | `<platform-admin-login>` | super_admin |

## 6. Cleanup commands (sign-off)

```
DELETE /api/v1/website/admin/clients/75      # removes QA growth tenant
DELETE /api/v1/website/admin/clients/76      # removes QA free tenant
DELETE /api/v1/website/admin/team/42         # removes platform viewer
```

Staff rows 45/46 disappear with their tenant.

## Verification already recorded

- Super admin `/auth/login` + `/auth/me`: `permission_codes` (13), **no** `permissions` key; 11 panels, all `platform.*`.
- Demo owner `/auth/login`: `permission_codes` (37), no legacy map; 8 modules; roles `coordinator=14`.
- Production smoke: 13/13 passed; logo upload + public serve OK.
