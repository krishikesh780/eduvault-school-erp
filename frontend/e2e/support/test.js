// Shared fixtures: every spec starts from an authenticated page + a live token.

import { test as base, expect } from '@playwright/test';
import { sessionFor, watchPage } from './session';
import { adminClients, get } from './api';

export const test = base.extend({
  /** Super Admin bearer token (API side). */
  adminToken: async ({ request }, use) => {
    const { tokens } = await sessionFor(request, 'admin');
    await use(tokens.access_token);
  },

  /** A page already authenticated as Super Admin, plus its error watcher. */
  adminPage: async ({ browser, request }, use) => {
    const { state } = await sessionFor(request, 'admin');
    const context = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const watch = watchPage(page, {
      // Pending-approvals badge is intentionally 403 for roles without
      // manage_schools; the sidebar tolerates it.
      allow4xx: ['/features/admin/pending-schools'],
    });
    await use(page);
    await context.close();
    watch.assertNoServerErrors();
  },

  /** All client rows (school + website) for selector-driven tests. */
  clients: async ({ request, adminToken }, use) => {
    await use(await adminClients(request, adminToken));
  },

  /** Registry contract: the 9 Super Admin panels, resolved server-side. */
  panels: async ({ request, adminToken }, use) => {
    const res = await get(request, '/admin/panels', adminToken);
    expect(res.status, 'GET /admin/panels').toBe(200);
    await use(res.body.items || []);
  },
});

export { expect };
