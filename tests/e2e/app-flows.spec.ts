import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { firstSiteId, login, uniqueEmail } from './helpers';

const MOBILE = { width: 360, height: 740 };

async function overflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function axe(page: Page, label: string) {
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    bad.map(
      (v) =>
        `${label}: ${v.id} ${v.nodes
          .slice(0, 2)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    ),
  ).toEqual([]);
}

for (const vp of [
  { name: 'desktop', size: { width: 1280, height: 800 }, touch: false },
  { name: '360x740', size: MOBILE, touch: true },
]) {
  test.describe(`app flows at ${vp.name}`, () => {
    test.use({ viewport: vp.size, hasTouch: vp.touch, isMobile: vp.touch });

    test('verification failure stops polling, explains why and offers a way out', async ({
      page,
    }) => {
      await login(page, uniqueEmail('new-verify'), '/sites/new');
      await page
        .getByLabel('Store domain')
        .fill(`plain-${Math.random().toString(16).slice(2, 8)}.example.com`);
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.waitForURL(/\/verify/);
      await page.goto(`${page.url().split('?')[0]}?automs=400`);
      // Auto checks run a few times, then stop and show the specific reason.
      await expect(page.getByText('Automatic checks have stopped')).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByText(/Last checked/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Switch to the meta tag' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Copy instructions' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Check now' })).toBeVisible();
      await page.getByText('What we looked for').click();
      await expect(page.getByText(/^_klyroo\.plain-/).first()).toBeVisible();
      await expect(page.getByText(/klyroo-verify=.{6}•+/)).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      // Switching method restarts the checks on the other tab.
      await page.getByRole('button', { name: 'Switch to the meta tag' }).click();
      await expect(page.getByRole('tab', { name: 'Meta tag' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    test('onboarding stepper shows progress and the scan ends with what happens next', async ({
      page,
    }) => {
      await login(page, uniqueEmail('new-wizard'), '/sites/new');
      await expect(page.getByRole('list', { name: 'Setup progress' })).toBeVisible();
      if (vp.touch) await expect(page.getByText('Step 1 of 4: Add domain')).toBeVisible();
      await page.getByLabel('Store domain').fill('wizard.verified-store.example.com');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByLabel('Where is your DNS managed?')).toBeVisible();
      await page.getByRole('button', { name: 'Check now' }).click();
      await page.waitForURL(/watchlist\/setup/);
      await page.getByRole('button', { name: 'Skip for now' }).click();
      await page.waitForURL(/\/scan$/);
      await expect(page.getByText('Checking pages')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'What happens next' })).toBeVisible({
        timeout: 30_000,
      });
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('public scan shows results, carries the domain to sign-up, and handles limits', async ({
      page,
    }) => {
      await page.goto('/scan?domain=demo-store.example');
      await expect(page.getByRole('heading', { name: /We found 5 problems/ })).toBeVisible({
        timeout: 20_000,
      });
      const cta = page.getByRole('link', { name: 'Monitor this store' });
      await expect(cta).toHaveAttribute('href', /\/signup\?domain=demo-store\.example$/);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await axe(page, 'scan result');
      await page.goto('/scan?domain=limit-shop.example');
      await expect(page.getByRole('alert').filter({ hasText: /./ })).toContainText(
        "You've used today's free scans",
        {
          timeout: 20_000,
        },
      );
      await page.goto('/scan?domain=notshopify.example');
      await expect(page.getByRole('alert').filter({ hasText: /./ })).toContainText(
        "doesn't look like a Shopify store",
        {
          timeout: 20_000,
        },
      );
    });

    test('invite a member, then pending invite can be revoked', async ({ page }) => {
      await login(page, uniqueEmail());
      await page.goto('/settings/organisation');
      await page.getByLabel('Email address').fill('teammate@example.com');
      await page.getByRole('button', { name: 'Send invitation' }).click();
      const list = page.getByRole('list', { name: 'Pending invitations' });
      await expect(list.getByText('teammate@example.com')).toBeVisible();
      await list.getByRole('button', { name: 'Revoke' }).click();
      await expect(page.getByText('No pending invitations')).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('issue triage: acknowledge keeps the row and no overflow', async ({ page }) => {
      await login(page, uniqueEmail());
      const id = await firstSiteId(page);
      await page.goto(`/sites/${id}/issues?severity=critical`);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await page
        .getByRole('button', { name: /^Acknowledge/ })
        .first()
        .click();
      await expect(page.locator('tbody tr').first().getByText('Acknowledged')).toBeVisible();
    });
  });
}

test.describe('mobile navigation (360x740)', () => {
  test.use({ viewport: MOBILE, hasTouch: true, isMobile: true });

  test('bottom tab bar, More sheet, site switcher and 44px targets', async ({ page }) => {
    await login(page);
    const id = await firstSiteId(page);
    await page.goto(`/sites/${id}/overview`);
    const bar = page.getByRole('navigation', { name: 'Main' }).last();
    await expect(bar).toBeVisible();
    for (const n of ['Overview', 'Issues', 'Watchlist', 'Resources', 'More']) {
      const el = bar.getByRole(n === 'More' ? 'button' : 'link', { name: new RegExp(`^${n}`) });
      await expect(el).toBeVisible();
      const box = await el.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
    // The bar is pinned to the bottom of the viewport.
    const b = await bar.boundingBox();
    expect(Math.round(b!.y + b!.height)).toBe(MOBILE.height);
    await bar.getByRole('link', { name: /^Issues/ }).tap();
    await expect(page).toHaveURL(/\/issues$/);
    await expect(bar.getByRole('link', { name: /^Issues/ })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await bar.getByRole('button', { name: 'More' }).tap();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('link', { name: /Notifications/ })).toBeVisible();
    await expect(sheet.getByRole('link', { name: /Billing/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    await page.getByRole('button', { name: /Site: demo-store/ }).tap();
    const sites = page.getByRole('dialog', { name: 'Switch site' });
    await expect(sites.getByRole('link', { name: /demo-store\.example/ })).toBeVisible();
    await expect(sites.getByRole('link', { name: /Add site/ })).toBeVisible();
  });

  test('issues filters open in a bottom sheet and apply through the URL', async ({ page }) => {
    await login(page);
    const id = await firstSiteId(page);
    await page.goto(`/sites/${id}/issues`);
    await page.getByRole('button', { name: /^Filters/ }).tap();
    const sheet = page.getByRole('dialog', { name: 'Filter issues' });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Kind').selectOption('SEO');
    await sheet.getByRole('button', { name: 'Show results' }).tap();
    await expect(page).toHaveURL(/kind=SEO/);
    await expect(page.getByRole('button', { name: /^Filters/ })).toContainText('1');
  });

  test('no horizontal scroll at 360px on every app screen', async ({ page }) => {
    await login(page);
    const id = await firstSiteId(page);
    const paths = [
      '/sites',
      `/sites/${id}/overview`,
      `/sites/${id}/issues`,
      `/sites/${id}/watchlist`,
      `/sites/${id}/resources`,
      `/sites/${id}/notifications?tab=preferences`,
      `/sites/${id}/settings/general`,
      `/sites/${id}/verify`,
      '/settings/billing',
      '/settings/organisation',
      '/settings/account',
      '/help',
      '/sites/new',
    ];
    for (const p of paths) {
      await page.goto(p);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      expect(await overflow(page), p).toBeLessThanOrEqual(0);
    }
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe on mobile shell and sheets, ${scheme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('kw-theme', t), scheme);
      await login(page);
      const id = await firstSiteId(page);
      await page.goto(`/sites/${id}/issues`);
      await axe(page, 'issues mobile');
      await page.getByRole('button', { name: 'More' }).tap();
      await expect(page.getByRole('dialog', { name: 'More' })).toBeVisible();
      await axe(page, 'more sheet');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^Filters/ }).tap();
      await axe(page, 'filter sheet');
    });
  }
});

test.describe('reduced motion', () => {
  test.use({ viewport: MOBILE, reducedMotion: 'reduce', hasTouch: true });
  test('sheets open without animation', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'More' }).tap();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
  });
});
