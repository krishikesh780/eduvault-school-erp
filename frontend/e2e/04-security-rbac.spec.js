// 4) SECURITY & RBAC
//
// Secrets must never leave the server in clear text; a role without a
// permission must lose both the sidebar entry *and* the API. UI hiding alone is
// a failure.

import { test, expect } from './support/test';
import { get, post, put, del, login, ADMIN, TENANTS } from './support/api';
import { storageWith } from './support/session';

const RAW_API = process.env.E2E_API_URL || 'http://127.0.0.1:8020/api/v1';
const DESTRUCTIVE = process.env.E2E_DESTRUCTIVE === '1';

const MASK = /^.{4}•{8}.{4}$/u;

test.describe('4 · security & RBAC', () => {
  test('AI settings expose only the masked key', async ({ request, adminToken, adminPage }) => {
    const res = await get(request, '/website/admin/ai-settings', adminToken);
    expect(res.status).toBe(200);

    const payload = res.body || {};
    expect(payload, 'api_key_masked must be the only key projection').toHaveProperty('api_key_masked');
    expect(payload).not.toHaveProperty('api_key');

    const masked = String(payload.api_key_masked || '');
    if (masked.length > 0) expect(masked, `mask shape: ${masked}`).toMatch(MASK);

    // The raw key must never appear anywhere in the response body.
    if (masked) {
      expect(res.text.includes(masked.replace(/•/g, '')), 'masked text must not be reversible').toBe(false);
    }
    expect(/\b(sk|api)[-_][A-Za-z0-9]{16,}\b/.test(res.text), 'no key-shaped token in the body').toBe(false);

    // Browser-side: capture every /api/v1 payload on the Security page and grep.
    const bodies = [];
    adminPage.on('response', async (r) => {
      if (!r.url().includes('/api/v1')) return;
      if (!/ai-settings|security\/overview/.test(r.url())) return;
      bodies.push(await r.text().catch(() => ''));
    });

    await adminPage.goto('/admin/security');
    await adminPage.waitForLoadState('networkidle');

    for (const body of bodies) {
      expect(/\b(sk|api)[-_][A-Za-z0-9]{16,}\b/.test(body), 'network payload leaked a key').toBe(false);
    }
  });

  test('security overview masks the database URL', async ({ request, adminToken }) => {
    const res = await get(request, '/admin/security/overview', adminToken);
    expect(res.status).toBe(200);
    const db = res.body.database || {};
    expect(db, 'masked_url must be present').toHaveProperty('masked_url');
    expect(db).not.toHaveProperty('url');

    if (db.engine === 'postgresql') {
      expect(db.masked_url, 'credentials must be masked').toMatch(/•|[*]{3,}/);
      expect(db.masked_url).not.toMatch(/:\/\/[^:]+:[^@•*]{3,}@/);
    }
    expect(Array.isArray(res.body.keys)).toBe(true);
    for (const key of res.body.keys) {
      expect(key).toHaveProperty('key_id');
      expect(key).not.toHaveProperty('secret');
      expect(key).not.toHaveProperty('material');
    }
  });

  test('key rotation requires the operator password and writes an audit row', async ({ request, adminToken }) => {
    const wrong = await post(request, '/admin/security/keys/rotate', adminToken, {
      password: 'definitely-not-my-password',
      grace_hours: 1,
    });
    expect(wrong.status, 'rotation without the correct password must be refused').toBe(400);

    const before = await get(request, '/admin/security/overview', adminToken);
    const auditBefore = (before.body.activity || []).length;

    // A long grace window keeps this run non-destructive: existing tokens keep working.
    const ok = await post(request, '/admin/security/keys/rotate', adminToken, {
      password: ADMIN.password,
      grace_hours: 9999,
      note: 'E2E rotation probe',
    });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.body.ok).toBe(true);
    expect(ok.body.key_id).toBeTruthy();

    const after = await get(request, '/admin/security/overview', adminToken);
    const rotated = (after.body.activity || []).some((a) => /signing key rotated/i.test(a.action || ''));
    expect(rotated, 'rotation must be audited').toBe(true);
    expect((after.body.activity || []).length).toBeGreaterThanOrEqual(auditBefore);
  });

  test('rotation invalidates tokens after a zero-hour grace window', async ({ request, adminToken }) => {
    test.skip(!DESTRUCTIVE, 'set E2E_DESTRUCTIVE=1 — this signs out every existing session');

    const before = await get(request, '/admin/security/overview', adminToken);
    expect(before.status).toBe(200);

    const rotated = await post(request, '/admin/security/keys/rotate', adminToken, {
      password: ADMIN.password,
      grace_hours: 0,
      note: 'E2E invalidation probe',
    });
    expect(rotated.status).toBe(200);

    const stale = await get(request, '/auth/me', adminToken);
    expect([401, 403], `a post-rotation token must be rejected, got ${stale.status}`).toContain(stale.status);

    // Self-heal: the suite continues under a fresh session.
    const fresh = await login(request, ADMIN);
    const ok = await get(request, '/auth/me', fresh.access_token);
    expect(ok.status).toBe(200);
  });

  test('a role without manage_billing / manage_security loses the panel AND the API', async ({
    request,
    adminToken,
    browser,
  }) => {
    const email = 'e2e.limited@e2e-scale.test';
    const password = 'e2e-limited-123';

    // 1. A custom role that deliberately omits the two platform permissions.
    const role = await post(request, '/admin/roles', adminToken, {
      slug: 'e2e_limited',
      name: 'E2E Limited Operator',
      school_id: null,
      permissions: ['platform.tenants.view'],
    });
    expect([200, 409], `role create: ${role.status} ${role.text.slice(0, 120)}`).toContain(role.status);

    // 2. A team member on the `support` preset (no billing, no security).
    await del(request, `/website/admin/team/0`, adminToken); // harmless no-op for idempotency
    const member = await post(request, '/website/admin/team', adminToken, {
      name: 'E2E Limited',
      email,
      password,
      role_label: 'support',
      permissions: {
        manage_saas_website: false,
        manage_schools: true,
        manage_domains: false,
        manage_leads: true,
        manage_team: false,
        manage_db: false,
        manage_automation: false,
        manage_billing: false,
        manage_themes: false,
        manage_ai_studio: false,
        manage_security: false,
      },
    });
    expect([200, 201, 409], `team member create: ${member.status} ${member.text.slice(0, 120)}`).toContain(member.status);

    const limited = await login(request, { email, password });
    const token = limited.access_token;
    expect(token, 'limited operator must be able to sign in').toBeTruthy();

    // 3. Registry hides the forbidden panels for this token.
    const panels = await get(request, '/admin/panels', token);
    expect(panels.status).toBe(200);
    const keys = (panels.body.items || []).map((p) => p.key);
    expect(keys, 'billing panel must be hidden').not.toContain('billing');
    expect(keys, 'security panel must be hidden').not.toContain('security');
    expect(keys, 'clients panel must remain visible').toContain('clients');

    // 4. The API is the real boundary.
    const billing = await get(request, '/admin/billing/plans', token);
    expect(billing.status, 'billing API must be 403, not 200').toBe(403);

    const security = await get(request, '/admin/security/overview', token);
    expect(security.status, 'security API must be 403, not 200').toBe(403);

    // 5. In the browser the nav entry must be absent, not merely disabled.
    const context = await browser.newContext({ storageState: storageWith(limited) });
    const page = await context.newPage();
    await page.goto('/admin/billing');
    await page.waitForLoadState('networkidle');
    expect(await page.locator('aside a[href="/admin/billing"]').count(), 'Billing nav must not render').toBe(0);
    await context.close();
  });

  test('tenant tokens cannot reach any /admin surface', async ({ request }) => {
    const tenant = await login(request, TENANTS.a);
    const token = tenant.access_token;

    for (const path of ['/admin/panels', '/admin/billing/plans', '/admin/security/overview', '/website/admin/all']) {
      const res = await get(request, path, token);
      expect([401, 403], `${path} with a tenant token must be 403, got ${res.status}`).toContain(res.status);
    }
  });

  test('id tampering: tenant A cannot read tenant B through any client endpoint', async ({
    request,
    adminToken,
    clients,
  }) => {
    const a = clients.find((c) => c.school.email === TENANTS.a.email);
    const b = clients.find((c) => c.school.email === TENANTS.b.email);
    test.skip(!a || !b, 'need both demo tenants');

    const tenantB = await login(request, TENANTS.b);
    const tokenB = tenantB.access_token;

    const probes = [
      `/admin/clients/${a.school.id}/access`,
      `/admin/clients/${a.school.id}/control`,
      `/admin/clients/${a.school.id}/activity`,
      `/website/admin/clients/${a.school.id}/ai-builder`,
      `/website/admin/clients/${a.school.id}/site-content`,
      `/website/admin/clients/${a.school.id}/theme-controls`,
    ];

    for (const path of probes) {
      const res = await get(request, path, tokenB);
      expect([401, 403, 404], `${path} must not expose tenant A, got ${res.status}`).toContain(res.status);
      if (res.status === 200) {
        expect(JSON.stringify(res.body), `${path} leaked tenant A data`).not.toContain(a.school.name);
      }
    }

    // Super Admin (platform tier) is allowed to read cross-tenant, by design.
    for (const path of probes) {
      const res = await get(request, path, adminToken);
      expect([200, 404], `super admin ${path}`).toContain(res.status);
    }
  });
});
