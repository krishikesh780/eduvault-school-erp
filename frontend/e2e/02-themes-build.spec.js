// 2) MULTI-CATEGORY THEME LIBRARY + 1-CLICK BUILD
//
// Shapes verified against the live backend:
//   GET /public/catalog            -> {items:[{key,label,…}]}
//   GET /website/admin/themes      -> {themes:[…], layouts, total, counts}
//   GET /website/admin/all         -> {items:[{school:{id,school_name,…}, website:{…}}]}
//   POST …/theme-restore           -> {message, cleared:{images,texts,…}, website}
//   GET  …/ai-settings             -> {api_key_masked, has_key, daily_limit, …}

import { test, expect } from './support/test';
import { get, post, put, del } from './support/api';

const RAW_API = process.env.E2E_API_URL || 'http://127.0.0.1:8020/api/v1';

const CATEGORY_MATCHERS = {
  school: (c) => (c.school.category || 'school') === 'school',
  gym: (c) => /gym|fitness/i.test(`${c.school.category} ${c.school.school_name}`),
  clinic: (c) => /health|clinic|pathology|hospital/i.test(`${c.school.category} ${c.school.school_name}`),
  tax: (c) => /tax|account|ledger|finance/i.test(`${c.school.category} ${c.school.school_name}`),
};

const briefFor = (row) => ({
  school_name: row.school.school_name,
  board: row.school.board || '',
  city: row.school.city || '',
  address: row.website?.address || '',
  classes: row.website?.classes_offered || '',
  subjects: '',
  facilities: '',
  logo_url: row.website?.logo_url || '',
  theme: row.website?.theme_color || '',
});

test.describe('2 · theme library & build', () => {
  test('category options on the Themes page come from the DB catalog', async ({ adminPage, request, adminToken }) => {
    const catalog = await get(request, '/public/catalog', adminToken);
    expect(catalog.status, 'GET /public/catalog').toBe(200);
    const cats = catalog.body.items || [];
    expect(cats.length, 'catalog must have rows').toBeGreaterThan(0);

    await adminPage.goto('/admin/themes');
    await adminPage.waitForLoadState('networkidle');

    const select = adminPage.locator('select[title="Filter themes by industry"]');
    await expect(select).toBeVisible();

    const optionValues = await select
      .locator('option')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('value')).filter((v) => v && v !== 'all'));
    expect(optionValues.length, 'industry filter must offer categories').toBeGreaterThan(0);

    // Every option must be a DB catalog key (legacy 'saas' aside) — a static JS
    // array would drift and show keys the catalog does not know.
    const known = new Set(cats.map((c) => c.key));
    known.add('saas');
    const unknown = optionValues.filter((v) => !known.has(v));
    expect(unknown, `filter options absent from /public/catalog: ${unknown.join(', ')}`).toEqual([]);

    // Labels rendered = DB labels.
    const pageText = await adminPage.locator('body').innerText();
    const withLabel = cats.filter((c) => c.label && pageText.includes(c.label));
    expect(withLabel.length, 'at least the seeded categories must render their DB label').toBeGreaterThan(0);

    await adminPage.getByRole('button', { name: /categories/i }).click();
    await expect(adminPage.getByText(/business categories/i)).toBeVisible();
  });

  test('theme registry never references a category the catalog does not know', async ({ request, adminToken }) => {
    const [catalog, themes] = await Promise.all([
      get(request, '/public/catalog', adminToken),
      get(request, '/website/admin/themes', adminToken),
    ]);
    expect(themes.status).toBe(200);

    const themes_ = themes.body.themes || [];
    expect(themes_.length, 'theme registry must not be empty').toBeGreaterThan(0);

    const known = new Set((catalog.body.items || []).map((c) => c.key));
    known.add('saas');
    const orphans = [...new Set(themes_.map((t) => t.category).filter(Boolean))].filter((c) => !known.has(c));
    expect(orphans, `themes on retired/unknown categories: ${orphans.join(', ')}`).toEqual([]);
  });

  test('catalog CRUD: create, conflict, rename, soft retire, revive', async ({ request, adminToken }) => {
    const key = 'e2e_vertical_tmp';
    await del(request, `/admin/catalog/categories/${key}`, adminToken);

    const created = await post(request, '/admin/catalog/categories', adminToken, {
      key,
      label: 'E2E Vertical',
      module_keys: ['menu', 'orders'],
      sort_order: 950,
    });
    expect(created.status, created.text).toBe(200);
    expect(created.body.key).toBe(key);
    expect(created.body.module_keys).toEqual(['menu', 'orders']);

    const dupe = await post(request, '/admin/catalog/categories', adminToken, { key, label: 'E2E Vertical' });
    expect(dupe.status, 'active duplicate must 409').toBe(409);

    const renamed = await put(request, `/admin/catalog/categories/${key}`, adminToken, { label: 'E2E Vertical 2' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.label).toBe('E2E Vertical 2');

    expect((await del(request, `/admin/catalog/categories/${key}`, adminToken)).status).toBe(200);

    const after = await get(request, '/admin/catalog/categories', adminToken);
    const retired = (after.body.items || []).find((c) => c.key === key);
    expect(retired, 'a retired category must still exist for its existing clients').toBeTruthy();
    expect(retired.is_active, 'retire is a soft delete').toBe(false);

    const revived = await post(request, '/admin/catalog/categories', adminToken, { key, label: 'E2E Vertical 3' });
    expect(revived.status, revived.text).toBe(200);
    expect(revived.body.is_active).toBe(true);

    await del(request, `/admin/catalog/categories/${key}`, adminToken);
  });

  test('1-click build across categories: counter moves by exactly 1, or not at all', async ({
    request,
    adminToken,
    clients,
  }) => {
    const overview = await get(request, '/website/admin/ai-builder', adminToken);
    expect(overview.status).toBe(200);
    expect(typeof overview.body.daily_limit).toBe('number');
    const dailyLimit = overview.body.daily_limit;

    const samples = Object.entries(CATEGORY_MATCHERS)
      .map(([category, match]) => ({ category, row: clients.find(match) }))
      .filter((s) => Boolean(s.row));
    expect(samples.length, 'need clients across at least two categories').toBeGreaterThanOrEqual(2);

    for (const { category, row } of samples) {
      const id = row.school.id;
      const before = (await get(request, '/website/admin/ai-builder', adminToken)).body.schools.find(
        (s) => s.school_id === id,
      );
      if (!before) continue;

      const res = await post(request, `/website/admin/${id}/ai-generate`, adminToken, briefFor(row));
      const after = (await get(request, '/website/admin/ai-builder', adminToken)).body.schools.find(
        (s) => s.school_id === id,
      );

      if (res.status === 200) {
        expect(after.used_today, `${category}: a successful build consumes exactly one slot`).toBe(
          Math.min(dailyLimit, before.used_today + 1),
        );
      } else {
        expect([400, 402, 403, 429], `${category}: unexpected status ${res.status} ${res.text.slice(0, 140)}`).toContain(
          res.status,
        );
        expect(after.used_today, `${category}: a failed build must not consume a slot`).toBe(before.used_today);
      }
    }
  });

  test('AI Studio: one POST per click, page stays responsive', async ({ adminPage }) => {
    await adminPage.goto('/admin/ai-studio');
    await adminPage.waitForLoadState('networkidle');

    const generates = [];
    adminPage.on('request', (req) => {
      if (req.method() === 'POST' && /\/ai-generate$/.test(new URL(req.url()).pathname)) generates.push(req.url());
    });

    const rows = adminPage.locator('table tbody tr');
    test.skip((await rows.count()) === 0, 'no client rows');

    const action = rows.first().getByRole('button').filter({ hasText: /build|generate|create/i }).first();
    test.skip((await action.count()) === 0, 'row has no build action');
    await action.click();

    const confirm = adminPage.getByRole('button', { name: /generate|build/i }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click({ clickCount: 1 });

    await expect(adminPage.locator('aside a[href="/admin/clients"]')).toBeEnabled({ timeout: 45_000 });
    expect(generates.length, 'a single click must not fan out into duplicate POSTs').toBeLessThanOrEqual(1);
  });

  test('published 200 / unpublished 404 / preview token opens either', async ({ request, adminToken, clients }) => {
    const published = clients.find((c) => c.website?.is_published && c.website?.slug);
    const draft = clients.find((c) => c.website?.slug && !c.website?.is_published);
    expect(published, 'need at least one published site').toBeTruthy();

    const live = await request.fetch(`${RAW_API}/public/school/${published.website.slug}`, { failOnStatusCode: false });
    expect(live.status(), 'published slug serves 200').toBe(200);

    if (draft) {
      const hidden = await request.fetch(`${RAW_API}/public/school/${draft.website.slug}`, { failOnStatusCode: false });
      expect(hidden.status(), 'unpublished slug is 404').toBe(404);
    }

    for (const row of [published, draft].filter(Boolean)) {
      const tok = await get(request, `/website/admin/clients/${row.school.id}/ai-builder/preview-token`, adminToken);
      if (tok.status !== 200 || !tok.body?.preview_url) continue;
      const url = `${RAW_API}${tok.body.preview_url}`;
      const ok = await request.fetch(url, { failOnStatusCode: false });
      expect(ok.status(), `preview token must open ${row.school.school_name}`).toBe(200);

      const tampered = await request.fetch(`${url}&preview_token=tampered`, { failOnStatusCode: false });
      expect([403, 404], 'a tampered token must be rejected').toContain(tampered.status());
    }
  });
});
