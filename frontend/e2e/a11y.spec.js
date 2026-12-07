// Accessibility gate: axe-core on every Super Admin panel.
// Serious/critical violations fail the run; the rest are reported.

import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './support/test';

const PANELS = [
  '/admin/saas-website',
  '/admin/clients',
  '/admin/billing',
  '/admin/ai-studio',
  '/admin/themes',
  '/admin/automation',
  '/admin/security',
  '/admin/settings',
];

for (const route of PANELS) {
  test(`axe: ${route}`, async ({ adminPage }) => {
    await adminPage.goto(route);
    await adminPage.waitForLoadState('networkidle');
    // Panels lazy-render sections; give them a beat to mount.
    await adminPage.waitForTimeout(500);

    const results = await new AxeBuilder({ page: adminPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const blocking = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact));

    if (results.violations.length) {
      test.info().attach('axe-violations.json', {
        body: JSON.stringify(
          results.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
          })),
          null,
          2,
        ),
        contentType: 'application/json',
      });
    }

    expect(
      blocking.map((v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
      `${route} has serious/critical axe violations`,
    ).toEqual([]);
  });
}
