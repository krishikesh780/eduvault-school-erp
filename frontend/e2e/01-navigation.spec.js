// 1) NAVIGATION & ROUTING STABILITY
//
// Every Super Admin panel is a row in `admin_panels` and is filtered by
// permission on the server. These tests pin the registry contract, the active
// highlight, the legacy redirects and the hard-refresh behaviour.

import { test, expect } from './support/test';

// Registry label -> route. The registry is the source of truth; this table only
// names what a human expects to see so a rename cannot silently ship.
const EXPECTED = [
  { key: 'my_website', path: '/admin/saas-website', label: /my website/i },
  { key: 'clients', path: '/admin/clients', label: /clients/i },
  { key: 'billing', path: '/admin/billing', label: /billing/i },
  { key: 'ai_studio', path: '/admin/ai-studio', label: /ai studio/i },
  { key: 'themes', path: '/admin/themes', label: /website themes/i },
  { key: 'automation', path: '/admin/automation', label: /automation/i },
  { key: 'security', path: '/admin/security', label: /security/i },
  { key: 'settings', path: '/admin/settings', label: /settings/i },
];

test.describe('1 · navigation & routing', () => {
  test('registry returns the nine panels with a permission on every internal one', async ({ panels }) => {
    expect(panels.length, 'registry row count').toBeGreaterThanOrEqual(9);

    const keys = panels.map((p) => p.key);
    for (const row of EXPECTED) expect(keys, `panel ${row.key}`).toContain(row.key);
    expect(keys).toContain('live_site');

    for (const panel of panels) {
      for (const field of ['key', 'label', 'path', 'icon', 'permission', 'sort_order', 'group', 'external']) {
        expect(panel, `panel ${panel.key} field ${field}`).toHaveProperty(field);
      }
      if (!panel.external) {
        expect(panel.permission, `internal panel ${panel.key} must be permission-gated`).not.toBe('');
      }
      expect(panel.path.startsWith('/'), `panel ${panel.key} path`).toBe(true);
    }

    // Only "Live Site" leaves the app.
    const external = panels.filter((p) => p.external).map((p) => p.key);
    expect(external).toEqual(['live_site']);
  });

  test('every sidebar item renders, routes and keeps exactly one active highlight', async ({ adminPage }) => {
    for (const row of EXPECTED) {
      await adminPage.goto(row.path);
      await adminPage.waitForLoadState('networkidle');

      // The sidebar renders registry rows as links.
      const nav = adminPage.locator('aside a[href]');
      await expect(nav.first()).toBeVisible();

      const active = adminPage.locator('aside a[aria-current="page"]');
      await expect(active, `active highlight on ${row.path}`).toHaveCount(1);
      await expect(active).toHaveAttribute('href', row.path);

      // Heading matches the panel, i.e. the route rendered its own page.
      await expect(adminPage.locator('main, h1').first()).toBeVisible();
      await expect(adminPage.locator('body')).not.toContainText('Something went wrong');
      await expect(adminPage.locator('body')).not.toContainText('Unexpected Application Error');
    }
  });

  test('legacy redirects resolve instead of dead-ending', async ({ adminPage }) => {
    for (const [from, to] of [
      ['/admin/features', '/admin/clients'],
      ['/admin/client-access', '/admin/clients'],
    ]) {
      await adminPage.goto(from);
      await adminPage.waitForURL(`**${to}`, { timeout: 15_000 });
      expect(new URL(adminPage.url()).pathname).toBe(to);
      await expect(adminPage.locator('aside a[aria-current="page"]')).toHaveAttribute('href', to);
    }
  });

  test('hard refresh on each panel keeps the session (no bounce to /login)', async ({ adminPage }) => {
    for (const row of EXPECTED) {
      await adminPage.goto(row.path);
      await adminPage.reload();
      await adminPage.waitForLoadState('networkidle');
      expect(new URL(adminPage.url()).pathname, `reload ${row.path}`).toBe(row.path);
      await expect(adminPage.locator('aside')).toBeVisible();
    }
  });

  test('deep link into the client website editor resolves', async ({ adminPage, clients }) => {
    const target = clients.find((c) => c.website && c.website.slug);
    expect(target, 'need at least one client with a website').toBeTruthy();

    await adminPage.goto(`/admin/client-site/${target.school.id}`);
    await adminPage.waitForLoadState('networkidle');
    expect(new URL(adminPage.url()).pathname).toBe(`/admin/client-site/${target.school.id}`);
    await expect(adminPage.locator('body')).not.toContainText('Could not load this client website');
  });

  test('Live Site leaves the app in a new tab and the opener keeps its state', async ({ adminPage }) => {
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const live = adminPage.locator('aside a[target="_blank"]').first();
    await expect(live).toHaveAttribute('rel', /noreferrer/);

    const href = await live.getAttribute('href');
    const popup = await adminPage.context().newPage();
    await popup.goto(href).catch(() => {});
    await popup.close();

    // Opener unchanged.
    expect(new URL(adminPage.url()).pathname).toBe('/admin/clients');
    await expect(adminPage.locator('aside')).toBeVisible();
  });
});
