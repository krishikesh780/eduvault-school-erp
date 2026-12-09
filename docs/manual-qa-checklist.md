# Manual QA checklist — production, 2026-12-09

Run against `https://smartweb.selectionaim.com` (API prefix `/api/v1`).
Mark each row **PASS** or **FAIL**. On FAIL, write the exact URL + the last click; the
agent will fix, redeploy and retest that row only.

Fixtures (logins, ids, cleanup) live in `docs/qa-fixtures-12091104.md`.

Seeded state verified before you start:

- super admin payload: `permission_codes` ×13, **no** `permissions` key, 11 panels (`platform.*`)
- `dpia` payload: `permission_codes` ×37, roles `coordinator=14`
- prod smoke 13/13, logo upload + public serve OK

Legend — **T** = tenant (school) user, **P** = platform (super admin) user.

---

## 1. Public site + auth

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|1.1|`/`|Load root while logged out|Executive landing renders, 4-theme live preview switches colors, pricing cards show plan quotas| |
|1.2|`/site`|Open the marketing site|Landing page renders, no console errors| |
|1.3|`/login`|Bad password on `dpia@eduvault.in`|Inline error, no token stored| |
|1.4|`/login`|Correct password|Lands on `/dashboard`; sidebar shows 8 modules + Staff & Roles| |
|1.5|`/reset-password`|Open link|Page renders; submitting an unknown email gives a neutral message (no account disclosure)| |
|1.6|`/dashboard` → logout → reload|Logout then hit `/dashboard` directly|Redirected to `/login`| |

## 2. Tenant overview

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|2.1|`/dashboard`|Load as `<qa-owner>@selectionaim.com` (Growth)|KPI cards, attendance donut, fee collection, admissions funnel all populate| |
|2.2|`/dashboard`|Theme picker in the header|Switching royal/emerald/crimson/indigo repaints the whole shell| |
|2.3|Sidebar|Click every nav item|Every item is gated by a real permission code; no dead link, no 403 page| |
|2.4|`/dashboard`|Quick Tour button|Spotlight walkthrough steps through the real nav| |

## 3. Admissions

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|3.1|`/admissions`|Create a walk-in inquiry (`QA_` name, valid phone)|Row appears in the pipeline with status `inquiry`| |
|3.2|`/admissions`|Move the row through stages|Stage persists after reload| |
|3.3|`/admissions`|1-click **Enroll** on a stage-3 row|Creates a student; row leaves the pipeline; student appears in `/students`| |
|3.4|`/admissions`|Submit with a duplicate email|Clear validation error, no 500| |
|3.5|`/admissions`|Empty required field|Field-level error, request not sent| |

## 4. Students + notices

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|4.1|`/students`|Search, then paginate|Server-side filter + paging work; row count matches| |
|4.2|`/students`|Export CSV|Downloads a file whose header row matches the table columns| |
|4.3|`/students`|Edit a student's class/section|Saves and survives reload| |
|4.4|`/notices`|Publish a notice (`QA_` prefix)|Appears in the list immediately| |
|4.5|Public site of the same school|Check the notices band|The same notice is live on the public site (sync works)| |
|4.6|`/notices`|Delete the QA notice|Gone from list **and** from the public site| |

## 5. Attendance

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|5.1|`/attendance`|Load today|Roster for the default class loads| |
|5.2|`/attendance`|Mark a mix of present/absent + save|Bulk save returns 200; reload keeps the marks| |
|5.3|`/attendance`|Switch class then date|Roster refreshes, no stale rows| |
|5.4|`/dashboard`|After saving|Attendance donut reflects the new percentages| |

## 6. Fee register

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|6.1|`/fees`|Load register|Existing fee rows render with due/paid chips| |
|6.2|`/fees`|Create a fee for a QA student|Row appears with status `pending`| |
|6.3|`/fees`|Collect part payment|Status `partial`; receipt opens with the paid amount| |
|6.4|`/fees`|Collect the balance|Status `paid`; overpaying is rejected| |
|6.5|`/fees`|Print/download the receipt|Receipt shows school name, logo, amount, date| |

## 7. Inquiries

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|7.1|`/inquiries`|Load as Growth tenant|Public-form enquiries are listed| |
|7.2|Public site → enquiry form|Submit as a visitor|Row appears in `/inquiries`; badge count increments| |
|7.3|`/inquiries`|Mark contacted / delete|State changes and survives reload| |

## 8. Staff & roles — the RBAC core

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|8.1|`/staff`|Load as owner|Three tabs (Staff / Roles / Vocabulary); system roles show a lock| |
|8.2|`/staff`|Roles tab|`coordinator` is listed with **14** permissions; `principal` 21; `teacher` 9; `viewer` 9| |
|8.3|`/staff`|Create a custom role with 2 codes|Role saves as non-system, editable, deletable| |
|8.4|`/staff`|Try to edit/delete a system role|Blocked with an explanatory message (not a 500)| |
|8.5|`/staff`|Staff tab → add member with the custom role|Row created; permission chips match the role exactly| |
|8.6|`/staff`|Deactivate that member|Login for that user stops working; seat count drops| |
|8.7|`/staff`|Vocabulary tab|Every card's codes exist in the catalogue; toggling a card updates the derived role view| |
|8.8|Login as `<qa-coordinator>@…`|Load `/dashboard`|Only coordinator surfaces appear (14 codes); `/fees` collect is **not** offered| |
|8.9|…as coordinator|Force `GET /api/v1/fees` collect or POST a fee via devtools|Server answers 403 — UI hiding alone is not the boundary| |
|8.10|Login as `<qa-viewer>@…`|Browse the sidebar|Read-only: staff/roles and money actions are hidden **and** 403 on the API| |
|8.11|`/staff` as owner|Create a staff login then try to exceed the seat limit|402 with an upgrade message, never a generic 403| |

## 9. Plan gating (free tenant)

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|9.1|Login as `<qa-free-owner>@…`|`/dashboard`|Only 3 modules: overview, website, notices| |
|9.2|…free tenant|Open `/admissions` by URL|Feature-guard screen with an upgrade CTA, not a crash| |
|9.3|…free tenant|`/fees`, `/students`, `/attendance`, `/inquiries`|Same guard, consistent copy| |
|9.4|…free tenant|Try to add a second staff seat|402 `entitlement` with `limit:1`| |
|9.5|…free tenant|`/website-themes`|Locked per plan flags; upgrade CTA shown| |

## 10. Website builder

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|10.1|`/website-setup`|Manage tab|Pages list, logo upload, save all work| |
|10.2|`/website-setup`|Upload a PNG logo|Returns `{"url": "/uploads/..."}` and the image renders| |
|10.3|`/website-setup?tab=ai`|AI tab|Prompt → preview builds; quota decrements (Growth has builds left)| |
|10.4|`/website-setup`|Exhaust nothing, just reload|Saved pages persist| |
|10.5|`/website/edit`|Open the editor|Edits save; the public site reflects the change| |

## 11. Themes

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|11.1|`/website-themes`|Load|Gallery with search, category chips (own industry first), density 6/12/24| |
|11.2|`/website-themes`|`View` a theme|Preview page renders that theme's sections| |
|11.3|`/website-themes`|`Edit` a theme|Editor opens and saves; theme-edit quota decrements| |
|11.4|`/website-themes`|`Choose` a theme|Tenant theme switches and the dashboard brand colors follow| |
|11.5|`/theme-preview/:key`|Direct URL|Renders standalone, no auth needed| |
|11.6|`/website-themes`|Free tenant|Theme editor locked per plan| |

## 12. Public school website

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|12.1|`/school/<slug>`|Open a demo school's site|Hero, sections, notices render; theme matches the tenant's choice| |
|12.2|`/school/<slug>/<section>`|Deep link a section|Section opens, nav highlights it| |
|12.3|`/school/<slug>`|Submit the admission form|Success state; row lands in that tenant's admissions pipeline| |
|12.4|`/school/<slug>`|Submit the enquiry form|Row lands in `/inquiries` for that tenant only| |
|12.5|`/school/<slug>`|Check "login" link|Goes to `/login`, no cross-tenant leak| |
|12.6|Unknown slug|Open `/school/does-not-exist`|Clean 404-style page, no stack trace| |

## 13. Super admin — clients & website requests

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|13.1|`/admin/clients` as `admin@eduvault.in`|Load|All tenants listed with plan + status; search works| |
|13.2|`/admin/clients`|Open a QA tenant|Detail drawer shows plan, seats, modules, staff| |
|13.3|`/admin/clients`|Impersonate a tenant|Enters the tenant shell; the impersonation is audit-logged| |
|13.4|`/admin/website-requests`|Load|Pending design requests from tenants are listed| |
|13.5|`/admin/website-requests`|Approve + send link|Status flips, tenant sees the update| |
|13.6|`/admin/client-site/:schoolId`|Edit a client's site|Saves and shows in that client's public site| |

## 14. Super admin — consoles + platform role gating

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|14.1|`/admin/billing`|Load|Plans, subscriptions, documents, POS all render| |
|14.2|`/admin/billing`|Edit a plan's limits|Saved; a client on that plan sees the new quota| |
|14.3|`/admin/billing`|Assign Growth to the QA tenant, then revert|Tenant module set changes accordingly| |
|14.4|`/admin/themes`|Load|Theme catalogue CRUD works| |
|14.5|`/admin/plugins`|Load + open a module detail|Module matrix renders; toggling a module changes client nav| |
|14.6|`/admin/ai-studio`, `/admin/automation`|Load each|Pages render with real data, no console errors| |
|14.7|`/admin/security`|Load|Audit rows visible (login, impersonation, billing)| |
|14.8|`/admin/settings`|Load team + settings|Team CRUD works; role preset `viewer` maps to `platform_viewer`| |
|14.9|Login as `<qa-viewer>@…`|Sidebar|Exactly 4 panels: clients, website_requests, plugins, live_site| |
|14.10|…as platform viewer|Open `/admin/billing` by URL|Blocked (403 API, no data on screen)| |
|14.11|…as platform viewer|Open `/admin/themes`, `/admin/security`, `/admin/settings`|All blocked, consistent message| |

## 15. Non-education vertical (pharmacy)

| # | Route | Do this | Expected | Result |
|---|---|---|---|---|
|15.1|`/pharmacy/inventory`|Load (Growth tenant after enabling the pharmacy modules)|Inventory list renders; stock in/out works| |
|15.2|`/pharmacy/purchases`|Create a purchase|Stock increases; purchase row saved| |
|15.3|`/pharmacy/imports/:jobId`|Upload a CSV|Review screen shows parsed rows before commit| |
|15.4|`/pharmacy/sales`|Make a sale|Stock decreases; bill total is correct| |
|15.5|`/pharmacy/catalog`|Load|Catalogue CRUD works; public catalog URL renders| |
|15.6|`/module/:moduleKey`|Open an unlicensed module|Feature-guard screen, not a blank page| |

---

## Sign-off

- [ ] All 15 sections PASS
- [ ] Any FAIL has a linked fix commit + retest note
- [ ] QA fixtures deleted (`docs/qa-fixtures-12091104.md` §6)
- [ ] Demo tenants (DPIA / Xavier's / Greenwood) unchanged apart from QA rows removed
