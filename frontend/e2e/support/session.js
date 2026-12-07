// Session bootstrap + request watchers.
//
// The SPA keeps its bearer token in localStorage (`eduvault_token`), so a test
// can start authenticated without driving the login form every time.

import { expect } from '@playwright/test';
import { API, login, ADMIN, TENANTS } from './api';

export const TOKEN_KEY = 'eduvault_token';
export const REFRESH_KEY = 'eduvault_refresh';

/** localStorage entries Playwright writes before the first navigation. */
export function storageWith(session) {
  const origin = new URL(process.env.E2E_BASE_URL || 'http://localhost:5176').origin;
  return {
    cookies: [],
    origins: [
      {
        origin,
        localStorage: [
          { name: TOKEN_KEY, value: session.access_token },
          { name: REFRESH_KEY, value: session.refresh_token || '' },
        ],
      },
    ],
  };
}

/** Log in via the API and return a reusable storageState object. */
export async function sessionFor(request, who = 'admin') {
  const creds = who === 'admin' ? ADMIN : TENANTS[who];
  const tokens = await login(request, creds);
  return { tokens, state: storageWith(tokens) };
}

/**
 * Collects page-level failures for a whole test.
 *
 *   const watch = watchPage(page);
 *   ... interactions ...
 *   watch.assertClean();          // no console errors, no uncaught exceptions
 *   watch.assertNoServerErrors(); // no unexpected 5xx
 *
 * Optional endpoints are declared so intentional 4xx responses (the pending
 * approvals badge is 403 for non-manage_schools roles) do not fail the run.
 */
export function watchPage(page, { ignoreApi = [], allow4xx = [] } = {}) {
  const consoleErrors = [];
  const pageErrors = [];
  const serverErrors = [];
  const failed = [];

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Vite/HMR noise and aborted navigations are not product defects.
    if (/Download the React DevTools|favicon|net::ERR_ABORTED/i.test(text)) return;
    consoleErrors.push(text);
  });

  page.on('pageerror', (err) => pageErrors.push(String(err && err.message ? err.message : err)));

  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/api/v1')) return;
    if (ignoreApi.some((frag) => url.includes(frag))) return;
    const status = res.status();
    if (status >= 500) serverErrors.push(`${status} ${url}`);
    if (status === 404) failed.push(`404 ${url}`);
  });

  page.on('requestfailed', (req) => {
    const url = req.url();
    if (!url.includes('/api/v1')) return;
    if (ignoreApi.some((frag) => url.includes(frag))) return;
    failed.push(`${req.failure()?.errorText || 'failed'} ${url}`);
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    failed,
    assertClean() {
      expect(pageErrors, `uncaught exceptions: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    },
    assertNoServerErrors() {
      expect(serverErrors, `unexpected 5xx: ${serverErrors.join(' | ')}`).toEqual([]);
    },
    assertNoHardFailures() {
      expect(failed, `blocked API calls: ${failed.join(' | ')}`).toEqual([]);
    },
  };
}

/** True when a GET to `path` with this token returns 200. */
export async function tokenCan(request, path, token) {
  const res = await request.fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    failOnStatusCode: false,
  });
  return res.status() === 200;
}
