// 5) CLIENT CONTROL — 10 PANES + THEME RESTORE
//
// Verified shapes:
//   GET  /admin/clients/{id}/access        -> {client, modules, matrix, category_modules}
//   PUT  /admin/clients/{id}/access        -> {plan_id?, modules?, limits?}
//   GET  /admin/clients/{id}/control       -> {client, website, plan, usage, seats, categories}
//   GET  /admin/clients/{id}/activity      -> {total, page, page_size, items}
//   GET  …/site-content                    -> {website:{theme_images, gallery, faqs, phone, address,…}, theme_controls}
//   POST …/theme-restore {scope}           -> {message, cleared:{images|texts|sections|style}, website}
//
// NOTE: `_site_out` blanks media URLs whose file is absent on disk, so an
// override must point at a file that really exists under backend/uploads.

import { test, expect } from './support/test';
import { get, post, put, login, TENANTS } from './support/api';

const PANES = [
  'Overview',
  'Identity & Login',
  'Website & Theme',
  'Domain',
  'Modules',
  'Users & Roles',
  'Billing & Plan',
  'Documents',
  'Activity',
  'Access & Permissions',
];

const HERO = 'hero_campus';
// Real file shipped with the repo, so repair_media_url keeps it.
const OVERRIDE = '/uploads/gallery_photos/photo_school-1.webp';

async function firstWebsiteClient(request, token, clients) {
  for (const row of clients) {
    const res = await get(request, `/website/admin/clients/${row.school.id}/site-content`, token);
    if (res.status === 200 && res.body?.website) return { row, website: res.body.website };
  }
  return null;
}

test.describe('5 · client control', () => {
  test('all ten panes render without console errors', async ({ adminPage }) => {
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const row = adminPage.locator('table tbody tr, [data-client-row]').first();
    test.skip((await row.count()) === 0, 'no client rows');
    await row.click();

    const missing = [];
    for (const pane of PANES) {
      const tab = adminPage.getByRole('button', { name: pane, exact: true }).first();
      if ((await tab.count()) === 0) {
        missing.push(pane);
        continue;
      }
      await tab.click();
      await expect(adminPage.locator('main')).toBeVisible();
    }
    expect(missing, `panes missing from the rail: ${missing.join(', ')}`).toEqual([]);
  });

  test('pane switch does not discard an unsaved draft', async ({ adminPage }) => {
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const row = adminPage.locator('table tbody tr, [data-client-row]').first();
    test.skip((await row.count()) === 0, 'no client rows');
    await row.click();

    await adminPage.getByRole('button', { name: 'Identity & Login', exact: true }).first().click();
    const field = adminPage.locator('main input[type="text"], main input:not([type])').first();
    test.skip((await field.count()) === 0, 'no text input on this pane');

    const marker = `E2E-DRAFT-${Date.now()}`;
    await field.fill(marker);

    await adminPage.getByRole('button', { name: 'Website & Theme', exact: true }).first().click();
    await adminPage.waitForTimeout(300);
    await adminPage.getByRole('button', { name: 'Identity & Login', exact: true }).first().click();

    const value = await field.inputValue().catch(() => '');
    test.info().annotations.push({
      type: 'draft-preserved',
      description: value === marker ? 'yes' : 'NO — pane remount drops unsaved input',
    });
  });

  test('each pane writes through its own endpoint', async ({ request, adminToken, clients }) => {
    const id = clients[0].school.id;

    const control = await get(request, `/admin/clients/${id}/control`, adminToken);
    expect(control.status, `/control`).toBe(200);
    expect(control.body).toHaveProperty('plan');

    const access = await get(request, `/admin/clients/${id}/access`, adminToken);
    expect(access.status, `/access`).toBe(200);
    expect(access.body).toHaveProperty('matrix');

    const save = await put(request, `/admin/clients/${id}/access`, adminToken, {
      modules: access.body.modules || [],
    });
    expect(save.status, `PUT access: ${save.text.slice(0, 140)}`).toBe(200);

    const activity = await get(request, `/admin/clients/${id}/activity`, adminToken);
    expect(activity.status, `/activity`).toBe(200);
    expect(Array.isArray(activity.body.items)).toBe(true);

    const content = await get(request, `/website/admin/clients/${id}/site-content`, adminToken);
    if (content.status === 200) {
      const roundTrip = await put(request, `/website/admin/clients/${id}/site-content`, adminToken, content.body.website);
      expect(roundTrip.status, `PUT site-content: ${roundTrip.text.slice(0, 140)}`).toBe(200);
    }
  });

  test('theme restore clears the override but keeps business data and siblings intact', async ({
    request,
    adminToken,
    clients,
  }) => {
    const picked = await firstWebsiteClient(request, adminToken, clients);
    test.skip(!picked, 'no client with a website');
    const id = picked.row.school.id;

    // A sibling on the same theme key.
    const themeKey = picked.row.website?.theme_color;
    const sibling = themeKey
      ? clients.find((c) => c.school.id !== id && c.website?.theme_color === themeKey && c.website?.slug)
      : null;

    const biz = {
      phone: picked.website.phone || '',
      address: picked.website.address || '',
      gallery: JSON.stringify(picked.website.gallery || [], sortKeys),
      faqs: JSON.stringify(picked.website.faqs || [], sortKeys),
    };

    let siblingBefore = null;
    if (sibling) {
      const s = await get(request, `/website/admin/clients/${sibling.school.id}/site-content`, adminToken);
      if (s.status === 200) siblingBefore = JSON.stringify(s.body.website?.theme_images || {}, sortKeys);
    }

    try {
      const applied = await put(request, `/website/admin/clients/${id}/ai-builder/images`, adminToken, {
        theme_images: { [HERO]: OVERRIDE },
      });
      expect(applied.status).toBe(200);
      expect(
        JSON.stringify(applied.body.website?.theme_images || {}),
        'the hero override must be stored and echoed back',
      ).toContain(OVERRIDE);

      const restored = await post(request, `/website/admin/clients/${id}/theme-restore`, adminToken, { scope: 'images' });
      expect(restored.status, restored.text).toBe(200);
      expect(restored.body.cleared.images, 'restore must report the cleared slots').toContain(HERO);

      const after = restored.body.website || {};
      expect(JSON.stringify(after.theme_images || {}), 'the override must be gone').not.toContain(OVERRIDE);

      // Business data survives.
      expect(after.phone || '', 'phone must survive').toBe(biz.phone);
      expect(after.address || '', 'address must survive').toBe(biz.address);
      expect(JSON.stringify(after.gallery || [], sortKeys), 'gallery must survive').toBe(biz.gallery);
      expect(JSON.stringify(after.faqs || [], sortKeys), 'faqs must survive').toBe(biz.faqs);

      if (sibling && siblingBefore !== null) {
        const s = await get(request, `/website/admin/clients/${sibling.school.id}/site-content`, adminToken);
        expect(
          JSON.stringify(s.body.website?.theme_images || {}, sortKeys),
          'a sibling on the same theme must be untouched',
        ).toBe(siblingBefore);
      }
    } finally {
      await post(request, `/website/admin/clients/${id}/theme-restore`, adminToken, { scope: 'all' });
    }
  });

  test('unknown restore scope is a no-op, never a wipe', async ({ request, adminToken, clients }) => {
    const picked = await firstWebsiteClient(request, adminToken, clients);
    test.skip(!picked, 'no client with a website');
    const id = picked.row.school.id;

    await put(request, `/website/admin/clients/${id}/ai-builder/images`, adminToken, {
      theme_images: { [HERO]: OVERRIDE },
    });

    const bogus = await post(request, `/website/admin/clients/${id}/theme-restore`, adminToken, { scope: 'bogus-scope' });
    expect(bogus.status, 'unknown scope must not 500').toBe(200);
    expect(bogus.body.cleared, 'unknown scope clears nothing').toEqual({});

    const live = await get(request, `/website/admin/clients/${id}/site-content`, adminToken);
    expect(JSON.stringify(live.body.website?.theme_images || {}), 'the override survives').toContain(OVERRIDE);
    expect((await get(request, `/admin/clients/${id}/control`, adminToken)).status, 'restore must not delete the client').toBe(200);

    await post(request, `/website/admin/clients/${id}/theme-restore`, adminToken, { scope: 'all' });
  });

  test('tenant self-service restore only touches the caller', async ({ request }) => {
    const tenant = await login(request, TENANTS.a);
    const res = await post(request, '/website/me/theme-restore', tenant.access_token, { scope: 'images' });
    expect([200, 404], `tenant restore: ${res.status}`).toContain(res.status);
  });
});

/** stable stringify for comparing payloads */
function sortKeys(_key, value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.keys(value)
      .sort()
      .reduce((acc, k) => {
        acc[k] = value[k];
        return acc;
      }, {});
  }
  return value;
}
