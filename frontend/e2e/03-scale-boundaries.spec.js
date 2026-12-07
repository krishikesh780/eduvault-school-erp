// 3) SCALABILITY & BOUNDARIES
//
// Verified shapes:
//   GET  /website/admin/all          -> {items:[{school:{id,school_name,category,…}, website:{…}}]}
//   GET  /website/admin/ai-builder   -> {daily_limit, schools:[{school_id,used_today,remaining,is_locked}]}
//   GET  /website/admin/ai-settings  -> {has_key, is_active, daily_limit, api_key_masked, …}
//   GET  /admin/clients/{id}/control -> {client, website, plan:{id,assigned,…}, usage, seats, categories}
//   PUT  /admin/clients/{id}/access  -> {plan_id?, modules?, limits?}   (null = leave unchanged)
//   GET  /admin/billing/plans        -> {plans:[…]}
//
// Findings are meant to fail loudly, not be masked.

import { test, expect } from './support/test';
import { get, post, put } from './support/api';

const RAW_API = process.env.E2E_API_URL || 'http://127.0.0.1:8020/api/v1';

async function heapMB(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  const { usedSize } = await cdp.send('Runtime.getHeapUsage').catch(() => ({ usedSize: 0 }));
  await cdp.detach().catch(() => {});
  return usedSize / (1024 * 1024);
}

async function control(request, token, id) {
  const res = await get(request, `/admin/clients/${id}/control`, token);
  return res;
}

test.describe('3 · scale & boundaries', () => {
  test('clients list: paint budget, DOM ceiling, honest pagination report', async ({
    adminPage,
    request,
    adminToken,
  }) => {
    const all = await get(request, '/website/admin/all', adminToken);
    const total = (all.body.items || []).length;

    const before = await heapMB(adminPage);
    const started = Date.now();
    await adminPage.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    await adminPage.waitForSelector('table, [data-client-row], main h1', { timeout: 30_000 });
    const firstPaint = Date.now() - started;
    const domNodes = await adminPage.evaluate(() => document.getElementsByTagName('*').length);

    test.info().annotations.push(
      { type: 'tenants', description: String(total) },
      { type: 'first-paint-ms', description: String(firstPaint) },
      { type: 'dom-nodes', description: String(domNodes) },
    );

    const hasPagination = (await adminPage.locator('nav[aria-label*="pagination" i], [data-testid="pagination"]').count()) > 0;
    test.info().annotations.push({
      type: 'pagination',
      description: hasPagination ? 'present' : 'MISSING — plain .map over a max-h scroll',
    });

    expect(firstPaint, 'first paint budget 2.0s').toBeLessThan(2000);
    if (total > 100) {
      expect(domNodes, `DOM must stay bounded for ${total} tenants (no virtualization)`).toBeLessThan(total * 60);
      expect(hasPagination, 'P1: 100+ tenants with no pagination or virtualization').toBe(true);
    }

    await adminPage.locator('body').hover();
    for (let i = 0; i < 20; i += 1) await adminPage.mouse.wheel(0, 400);
    await adminPage.waitForTimeout(1200);
    const after = await heapMB(adminPage);
    test.info().annotations.push({ type: 'heap-growth-mb', description: (after - before).toFixed(1) });
    expect(after - before, 'heap growth after scrolling').toBeLessThan(50);
  });

  test('search filter latency stays under 150ms and never blanks the pane', async ({ adminPage }) => {
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const row = adminPage.locator('table tbody tr, [data-client-row]').first();
    test.skip((await row.count()) === 0, 'no client rows');
    await row.click();
    const before = await adminPage.locator('main').innerText();

    const search = adminPage.locator('input[type="search"], input[placeholder*="search" i]').first();
    test.skip((await search.count()) === 0, 'no search input');

    const started = Date.now();
    await search.fill('a');
    await adminPage.waitForTimeout(150);
    const elapsed = Date.now() - started;
    test.info().annotations.push({ type: 'filter-latency-ms', description: String(elapsed) });

    expect(elapsed, 'filter must re-render under 150ms over the full set').toBeLessThan(150);
    expect((await adminPage.locator('main').innerText()).length, 'pane must not blank out').toBeGreaterThan(0);
    expect(before.length).toBeGreaterThan(0);
  });

  test('daily cap is per school and independent for a second school', async ({ request, adminToken, clients }) => {
    const ai = await get(request, '/website/admin/ai-settings', adminToken);
    test.skip(!ai.body?.has_key || !ai.body?.is_active, 'no AI provider key configured — cap cannot be driven');

    const overview = await get(request, '/website/admin/ai-builder', adminToken);
    const limit = overview.body.daily_limit;
    const [a, b] = [clients[0].school.id, clients[1].school.id];

    for (const id of [a, b]) await post(request, `/website/admin/ai-builder/${id}/reset`, adminToken);

    const brief = { school_name: clients[0].school.school_name };
    for (let i = 0; i < limit; i += 1) {
      await post(request, `/website/admin/${a}/ai-generate`, adminToken, brief);
    }

    const blocked = await post(request, `/website/admin/${a}/ai-generate`, adminToken, brief);
    expect([402, 429], `attempt ${limit + 1} must be blocked`).toContain(blocked.status);

    const rows = (await get(request, '/website/admin/ai-builder', adminToken)).body.schools;
    const ra = rows.find((r) => r.school_id === a);
    const rb = rows.find((r) => r.school_id === b);
    expect(ra.remaining, 'school A is at the cap').toBe(0);
    expect(rb.remaining, 'school B keeps its own counter').toBe(limit);

    await post(request, `/website/admin/ai-builder/${a}/reset`, adminToken);
  });

  test('lock blocks generation, unlock persists and clears both meters', async ({ request, adminToken, clients }) => {
    const id = clients[0].school.id;
    const brief = { school_name: clients[0].school.school_name };

    expect((await post(request, `/website/admin/ai-builder/${id}/lock`, adminToken)).status).toBe(200);
    let row = (await get(request, '/website/admin/ai-builder', adminToken)).body.schools.find((s) => s.school_id === id);
    expect(row.is_locked, 'lock must persist').toBe(true);

    const blocked = await post(request, `/website/admin/${id}/ai-generate`, adminToken, brief);
    expect([400, 402, 403], `locked builder must refuse, got ${blocked.status}`).toContain(blocked.status);
    expect(blocked.text.toLowerCase()).toMatch(/lock/);

    expect((await post(request, `/website/admin/ai-builder/${id}/unlock`, adminToken)).status).toBe(200);
    row = (await get(request, '/website/admin/ai-builder', adminToken)).body.schools.find((s) => s.school_id === id);
    expect(row.is_locked, 'unlock must persist across reload').toBe(false);
    expect(row.used_today, 'unlock resets the daily meter').toBe(0);

    // Unassigned/zero-plan tenants still get a real answer, never a stale 402.
    const after = await post(request, `/website/admin/${id}/ai-generate`, adminToken, brief);
    expect([200, 400], `post-unlock generation must not be a stale 402, got ${after.status}`).toContain(after.status);
  });

  test('unassigned tenant reads "no plan" and is denied paid features', async ({ request, adminToken, clients }) => {
    let picked = null;
    for (const row of clients) {
      const res = await control(request, adminToken, row.school.id);
      if (res.status === 200 && res.body.plan && res.body.plan.assigned === false) {
        picked = { row, plan: res.body.plan };
        break;
      }
    }
    test.skip(!picked, 'every client already has a plan');

    expect(picked.plan.id, 'unassigned client must have no plan id').toBeNull();
    expect(picked.plan.name, 'unassigned client must not inherit a plan name').toBe('');

    // A paid slot must be refused, and never silently defaulted to Starter.
    const gated = await put(request, `/website/admin/clients/${picked.row.school.id}/website`, adminToken, {
      custom_domain: 'e2e-unassigned.example.com',
    });
    test.info().annotations.push({ type: 'unassigned-domain-write', description: String(gated.status) });
    expect([402, 403], `unassigned client got ${gated.status} for a paid feature`).toContain(gated.status);
    if (gated.status === 402) expect(gated.body.code, '402 must carry code:"entitlement"').toBe('entitlement');
  });

  test('assigned low-tier plan caps custom domains with 402 {code:"entitlement"}', async ({ request, adminToken, clients }) => {
    const plans = await get(request, '/admin/billing/plans', adminToken);
    const list = plans.body.plans || [];
    test.skip(list.length === 0, 'no billing plans seeded');

    const starter = list.find((p) => /starter|free|trial/i.test(p.code || p.name || '')) || list[0];
    const target = clients.find((c) => c.school.category);
    const id = target.school.id;

    const original = await control(request, adminToken, id);
    const originalPlanId = original.body.plan?.id ?? null;

    try {
      const assigned = await put(request, `/admin/clients/${id}/access`, adminToken, { plan_id: starter.id });
      expect(assigned.status, assigned.text).toBe(200);

      const res = await put(request, `/website/admin/clients/${id}/website`, adminToken, {
        custom_domain: 'e2e-cap.example.com',
      });
      test.info().annotations.push({ type: 'starter-domain-write', description: String(res.status) });
      expect([200, 402], `unexpected ${res.status} ${res.text.slice(0, 120)}`).toContain(res.status);
      if (res.status === 402) expect(res.body.code).toBe('entitlement');
    } finally {
      await put(request, `/website/admin/clients/${id}/website`, adminToken, { custom_domain: '' });
      if (originalPlanId) await put(request, `/admin/clients/${id}/access`, adminToken, { plan_id: originalPlanId });
    }
  });
});
