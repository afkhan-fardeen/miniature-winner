import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { firstSiteId, login } from './helpers';

/** A11Y-01: zero serious or critical axe violations on key screens, light and dark. */
async function scan(page: Page, label: string) {
  await page.waitForTimeout(400); // let colour transitions settle so axe samples final colours
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    bad.map(
      (v) =>
        `${label}: ${v.id} (${v.impact}) ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    ),
  ).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme}`, () => {
    test.beforeEach(async ({ page }) => {
      // Light is the default; dark is opt-in through the stored theme choice.
      await page.addInitScript((t) => localStorage.setItem('kw-theme', t), scheme);
    });

    test('public pages', async ({ page }) => {
      for (const path of [
        '/',
        '/pricing',
        '/bot',
        '/docs/verify-domain',
        '/login',
        '/signup',
        '/forgot-password',
      ]) {
        await page.goto(path);
        await scan(page, path);
      }
    });

    test('app screens', async ({ page }) => {
      test.setTimeout(120_000); // 17 screens, each loaded and scanned
      await login(page);
      const id = await firstSiteId(page);
      await page.goto('/sites');
      await scan(page, '/sites');
      for (const path of [
        'overview',
        'issues',
        'issues?status=all',
        'watchlist',
        'resources',
        'notifications',
        'notifications?tab=preferences',
        'settings/general',
        'verify',
        'scan',
      ]) {
        await page.goto(`/sites/${id}/${path}`);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await scan(page, path);
      }
      await page.goto('/settings/billing');
      await scan(page, '/settings/billing');
      for (const path of ['/sites/new', '/settings/account', '/settings/organisation', '/help']) {
        await page.goto(path);
        await scan(page, path);
      }
    });

    test('issue detail, dialogs and wizard verify', async ({ page }) => {
      await login(page);
      const id = await firstSiteId(page);
      await page.goto(`/sites/${id}/issues?kind=SEO&severity=warning`);
      await page.getByRole('link', { name: 'Page title changed' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Page title changed' }),
      ).toBeVisible();
      await scan(page, 'issue detail');
      await page.getByRole('button', { name: 'Ignore' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.waitForTimeout(600); // let the open transition finish so axe samples final colours
      await scan(page, 'ignore dialog');
    });
  });
}

test('loading state skeleton has no violations', async ({ page }) => {
  await page.goto('/dev/ui').catch(() => undefined);
  // The gallery is blocked in production; skip when 404.
  if (
    (await page.title()).includes('404') ||
    (await page.getByText('Component gallery').count()) === 0
  )
    test.skip(true, 'gallery blocked in production');
  await scan(page, '/dev/ui');
});
