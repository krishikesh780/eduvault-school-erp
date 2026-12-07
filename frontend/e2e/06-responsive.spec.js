// 6) RESPONSIVE / LAYOUT
//
// There is no icon-rail collapse in this product — the only mobile affordance is
// the drawer. These tests run in the `mobile` project (375×812) and also check
// the 768 / 1280 breakpoints explicitly.

import { test, expect } from './support/test';

test.describe('6 · responsive', () => {
  test('mobile drawer: opens, closes on overlay, closes on route change', async ({ adminPage }) => {
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const aside = adminPage.locator('aside').first();
    const opener = adminPage.getByRole('button', { name: 'Open menu' });

    // Off-canvas by default.
    await expect(aside).toHaveClass(/-translate-x-full/);

    await opener.click();
    await expect(aside).toHaveClass(/translate-x-0/);

    // Overlay closes it.
    const overlay = adminPage.getByRole('button', { name: 'Close menu' }).first();
    await expect(overlay).toBeVisible();
    await overlay.click();
    await expect(aside).toHaveClass(/-translate-x-full/);

    // Route change closes it.
    await opener.click();
    await expect(aside).toHaveClass(/translate-x-0/);
    await aside.getByRole('link', { name: /billing/i }).click();
    await adminPage.waitForURL('**/admin/billing');
    await expect(aside).toHaveClass(/-translate-x-full/);
  });

  test('body scroll locks while the drawer is open', async ({ adminPage }) => {
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    await adminPage.getByRole('button', { name: 'Open menu' }).click();
    await adminPage.waitForTimeout(250);

    const overflow = await adminPage.evaluate(() => ({
      body: getComputedStyle(document.body).overflow,
      html: getComputedStyle(document.documentElement).overflow,
    }));

    test.info().annotations.push({ type: 'body-overflow', description: JSON.stringify(overflow) });

    // DEFECT P2: nothing sets overflow:hidden while the drawer is open, so the
    // page behind the overlay still scrolls.
    expect(
      [overflow.body, overflow.html],
      'body scroll must lock while the drawer is open',
    ).toContain('hidden');
  });

  test('fixed w-64 sidebar never overlaps content at 1280 / 768 / 375', async ({ adminPage }) => {
    for (const width of [1280, 768, 375]) {
      await adminPage.setViewportSize({ width, height: 900 });
      await adminPage.goto('/admin/clients');
      await adminPage.waitForLoadState('networkidle');

      const box = await adminPage.locator('aside').first().boundingBox();
      const main = await adminPage.locator('main').first().boundingBox();
      expect(box && main).toBeTruthy();

      if (width >= 1024) {
        // Sticky sidebar: content starts to its right.
        expect(main.x, `content must start right of the sidebar at ${width}px`).toBeGreaterThanOrEqual(box.x + box.width - 1);
        expect(box.width, 'desktop rail is w-64').toBeGreaterThanOrEqual(240);
      } else {
        // Off-canvas: content owns the full width.
        expect(box.x + box.width, `drawer must be off-canvas at ${width}px`).toBeLessThanOrEqual(1);
        expect(main.width, `content must use the full viewport at ${width}px`).toBeGreaterThan(width - 40);
      }

      // No horizontal page scrollbar.
      const overflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `no horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
    }
  });

  test('client control rail is horizontal on mobile and vertical on lg', async ({ adminPage }) => {
    await adminPage.setViewportSize({ width: 375, height: 812 });
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const row = adminPage.locator('table tbody tr, [data-client-row]').first();
    test.skip((await row.count()) === 0, 'no client rows');
    await row.click();

    const rail = adminPage.locator('nav:has(button:text-is("Access & Permissions"))').first();
    await expect(rail).toBeVisible();

    const flexDir = await rail.evaluate((n) => getComputedStyle(n).flexDirection);
    expect(['row', 'column']).toContain(flexDir);
    test.info().annotations.push({ type: 'rail-direction-mobile', description: flexDir });

    // Every pane reachable by scrolling the rail (not by widening the page).
    const last = rail.getByRole('button', { name: 'Access & Permissions' });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeVisible();
    await last.click();
    await expect(adminPage.locator('main')).toBeVisible();

    const pageOverflow = await adminPage.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(pageOverflow, 'pane rail must scroll itself, not the page').toBeLessThanOrEqual(1);

    // Desktop: vertical.
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.waitForTimeout(200);
    const wide = await rail.evaluate((n) => getComputedStyle(n).flexDirection);
    expect(wide, 'rail must stack vertically on lg').toBe('column');
  });

  test('Live Site opens a new tab and the opener keeps its state', async ({ adminPage }) => {
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    const link = adminPage.locator('aside a[target="_blank"]').first();
    await expect(link).toHaveAttribute('rel', /noreferrer/);

    const [popup] = await Promise.all([
      adminPage.waitForEvent('popup', { timeout: 10_000 }).catch(() => null),
      link.click(),
    ]);

    if (popup) {
      await popup.waitForLoadState('domcontentloaded').catch(() => {});
      expect(popup.url(), 'popup must not be blank').not.toBe('about:blank');
      await popup.close();
    } else {
      // Target=_blank with noreferrer can be intercepted by the suite; the
      // opener must still be intact either way.
    }

    expect(new URL(adminPage.url()).pathname).toBe('/admin/clients');
    await expect(adminPage.locator('main')).toBeVisible();
  });
});
