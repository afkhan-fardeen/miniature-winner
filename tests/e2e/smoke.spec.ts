import { expect, test } from '@playwright/test';
import { firstSiteId, login, uniqueEmail } from './helpers';

test.describe('marketing and headers', () => {
  test('home renders with security headers and a header-only CSP', async ({ request, page }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    expect(res.headers()['x-frame-options']).toBe('DENY');
    expect(res.headers()['content-security-policy']).toContain("object-src 'none'");
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Know when something breaks',
    );
    await expect(page.getByRole('button', { name: 'Monitor My Store' })).toBeVisible();
  });

  test('bot page publishes the user agent', async ({ page }) => {
    await page.goto('/bot');
    await expect(page.getByText('KlyrooSentinel/1.0')).toBeVisible();
  });
});

test.describe('AUTH-02 route protection', () => {
  test('unauthenticated app route redirects to login with next', async ({ page }) => {
    await page.goto('/sites/anything/issues');
    await expect(page).toHaveURL(/\/login\?next=%2Fsites%2Fanything%2Fissues/);
  });

  test('unauthenticated API returns 401', async ({ request }) => {
    const res = await request.get('/api/whatever', { maxRedirects: 0 });
    expect(res.status()).toBe(401);
  });

  test('open redirect via next is ignored', async ({ page }) => {
    await login(page, 'owner@example.com', '//evil.example.com');
    expect(new URL(page.url()).host).toBe(
      new URL(test.info().project.use.baseURL ?? 'http://localhost:3000').host,
    );
  });
});

test.describe('app with a nonce CSP', () => {
  test('authenticated pages carry a per-request nonce and raise no CSP violations', async ({
    page,
  }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/content security policy/i.test(m.text())) violations.push(m.text());
    });
    await login(page);
    const res = await page.goto('/sites');
    const csp = res?.headers()['content-security-policy'] ?? '';
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(res?.headers()['cache-control']).toBe('no-store');
    const id = await firstSiteId(page);
    for (const path of [
      'overview',
      'issues',
      'watchlist',
      'resources',
      'notifications?tab=preferences',
      'settings/general',
    ]) {
      await page.goto(`/sites/${id}/${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    expect(violations).toEqual([]);
  });
});

test.describe('issues', () => {
  test('filters live in the URL and survive reload (UI-01)', async ({ page }) => {
    await login(page);
    const id = await firstSiteId(page);
    await page.goto(`/sites/${id}/issues?severity=critical`);
    await expect(page.getByRole('table', { name: 'Issues' })).toBeVisible();
    const rows = page.getByRole('table', { name: 'Issues' }).locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await page.reload();
    await expect(rows).toHaveCount(2);
    await page.goto(`/sites/${id}/issues?q=zzz-no-match`);
    await expect(page.getByText('No issues match these filters')).toBeVisible();
  });

  test('acknowledge from a row updates status and shows a toast with undo', async ({ page }) => {
    await login(page, uniqueEmail());
    const id = await firstSiteId(page);
    await page.goto(`/sites/${id}/issues?severity=critical`);
    const row = page.getByRole('table', { name: 'Issues' }).locator('tbody tr').first();
    await row.getByRole('button', { name: /^Acknowledge/ }).click();
    await expect(row.getByText('Acknowledged')).toBeVisible();
    await expect(page.getByText('1 updated').first()).toBeVisible();
  });

  test('issue detail shows before and after for SEO issues, other tenants get 404 (UI-04, E2E-07)', async ({
    page,
    browser,
  }) => {
    await login(page);
    const id = await firstSiteId(page);
    await page.goto(`/sites/${id}/issues?kind=SEO&severity=warning`);
    await page.getByRole('link', { name: 'Page title changed' }).click();
    await expect(page.getByText('Before', { exact: true })).toBeVisible();
    await expect(page.getByText('Linen Shirt - SALE | Example Store').first()).toBeVisible();
    const issueUrl = page.url();

    // A second user does not see the first user's data.
    const ctx = await browser.newContext();
    const other = await ctx.newPage();
    await login(other, uniqueEmail('new-user'));
    await other.goto(issueUrl);
    // Status is 200 because the loading boundary streams first; the body is the not-found page with no data.
    await expect(other.getByText("This page was removed or you don't have access")).toBeVisible();
    await expect(other.getByText('Linen Shirt')).toHaveCount(0);
    await ctx.close();
  });
});

test.describe('onboarding wizard (UI-03, E2E-04, E2E-06)', () => {
  test('add, fail verification, verify, skip watchlist, scan completes; second site is blocked', async ({
    page,
  }) => {
    await login(page, uniqueEmail('new-owner'), '/sites/new');
    await page.getByLabel('Store domain').fill('https://Shop.Verified-Store.example.com/products');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(
      page.getByRole('heading', { name: /Verify shop\.verified-store\.example\.com/ }),
    ).toBeVisible();
    await expect(page.getByLabel('Record value')).toContainText('klyroo-verify=');
    // DNS TXT stub answers for hosts containing "verified": check now succeeds.
    await page.getByRole('button', { name: 'Check now' }).click();
    await page.waitForURL(/watchlist\/setup/);
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.waitForURL(/\/scan$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Scanning your store');
    await expect(page.getByRole('link', { name: 'Go to Overview' })).toBeVisible({
      timeout: 30_000,
    });

    // Starter plan: one site only.
    await page.goto('/sites/new');
    await expect(page.getByText("You're using 1 of 1 sites.")).toBeVisible();
    await expect(page.getByRole('link', { name: 'See plans' })).toBeVisible();
  });

  test('unverified domain shows a clear failure message', async ({ page }) => {
    await login(page, uniqueEmail('new-second'), '/sites/new');
    await page.getByLabel('Store domain').fill('plain-shop.example.com');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: "We can't see the record yet" }),
    ).toBeVisible();
  });

  test('rejects an IP address as a domain', async ({ page }) => {
    await login(page, uniqueEmail('new-third'), '/sites/new');
    await page.getByLabel('Store domain').fill('192.168.0.1');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert').first()).toContainText("doesn't look like a store domain");
  });
});

test.describe('keyboard (A11Y-02)', () => {
  test('skip link, shortcuts and focus on route change', async ({ page }) => {
    await login(page);
    const id = await firstSiteId(page);
    await page.goto(`/sites/${id}/overview`);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('g');
    await page.keyboard.press('i');
    await expect(page).toHaveURL(/\/issues$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Issues' })).toBeFocused();
  });
});

test.describe('responsive (UI-06)', () => {
  for (const width of [360, 375, 768, 1280]) {
    test(`no horizontal page scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await login(page);
      const id = await firstSiteId(page);
      for (const path of ['issues', 'overview']) {
        await page.goto(`/sites/${id}/${path}`);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
      }
    });
  }
});

test.describe('brand assets (BRAND-01)', () => {
  test('favicons, manifest and share images are served and wired into the head', async ({
    request,
    page,
  }) => {
    for (const path of [
      '/icon.svg',
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/icon-192.png',
      '/icon-512.png',
      '/site.webmanifest',
      '/og/default.png',
      '/og/home.png',
      '/og/pricing.png',
    ]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(200);
    }
    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/site.webmanifest');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute(
      'content',
      /og\/home\.png/,
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
  });

  test('home has a product preview, five check kinds and the D7 plans', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('list', { name: 'Example issue feed' })).toBeVisible();
    for (const t of [
      'Broken URLs',
      'Missing images',
      'Unpublished or missing products',
      'Redirect problems',
      'SEO changes',
    ]) {
      await expect(page.getByRole('heading', { name: t })).toBeVisible();
    }
    for (const p of ['Starter', 'Growth', 'Scale']) {
      await expect(page.getByRole('heading', { name: p, exact: true })).toBeVisible();
    }
  });
});

test.describe('theme (default light, runtime toggle)', () => {
  test.use({ colorScheme: 'dark' });
  test('light by default regardless of OS, toggle persists without a flash', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveAttribute('data-kw-theme', /dark|system/);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(234, 234, 234)',
    );
    // Retry the click: it may land before hydration attaches the handler.
    await expect(async () => {
      await page.getByRole('radio', { name: 'Dark' }).last().click();
      await expect(page.locator('html')).toHaveAttribute('data-kw-theme', 'dark', { timeout: 500 });
    }).toPass();
    await page.reload();
    // The pre-paint script applies the stored choice before hydration.
    await expect(page.locator('html')).toHaveAttribute('data-kw-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Dark' }).last()).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('radio', { name: 'System' }).last().click();
    await expect(page.locator('html')).toHaveAttribute('data-kw-theme', 'system');
  });
});

test('marketing pages do not scroll horizontally at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ['/', '/pricing', '/docs/verify-domain', '/login']) {
    await page.goto(path);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over, path).toBeLessThanOrEqual(0);
  }
});
