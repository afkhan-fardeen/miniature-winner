import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { uniqueEmail } from './helpers';

/** Company landing, Sentinel marketing site and auth pages: smoke, mobile overflow, axe, host routing. */
const MARKETING = [
  '/',
  '/pricing',
  '/how-monitoring-works',
  '/security',
  '/bot',
  '/scan',
  '/docs/verify-domain',
  '/legal/privacy',
  '/legal/terms',
];
const COMPANY = ['/_company'];
const AUTH = [
  '/login',
  '/signup',
  '/forgot-password',
  '/check-email?kind=magic',
  '/verify-email?status=expired',
];
const ALL = [...MARKETING, ...COMPANY, ...AUTH];

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('page smoke', () => {
  for (const path of ALL) {
    test(`${path} renders with one h1 and a title`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect((await page.title()).length).toBeGreaterThan(5);
    });
  }
  test('metadata: canonical, OG image and JSON-LD', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/pricing$/);
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute(
      'content',
      /og\/pricing\.png/,
    );
    await page.goto('/');
    expect(
      await page.locator('script[type="application/ld+json"]').first().textContent(),
    ).toContain('SoftwareApplication');
    await page.goto('/_company');
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute(
      'content',
      /og\/company\.png/,
    );
    expect(
      await page.locator('script[type="application/ld+json"]').first().textContent(),
    ).toContain('"Organization"');
  });
});

test.describe('mobile 360x740: no horizontal overflow', () => {
  test.use({ viewport: { width: 360, height: 740 } });
  for (const path of ALL) {
    test(path, async ({ page }) => {
      await page.goto(path);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }
  test('narrow header menu opens and lists the pages', async ({ page }) => {
    await page.goto('/');
    await page.getByText('Menu', { exact: true }).click();
    await expect(page.getByRole('link', { name: 'How it works' }).last()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Security' }).last()).toBeVisible();
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`axe, ${scheme}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('kw-theme', t), scheme);
    });
    for (const path of ALL) {
      test(path, async ({ page }) => {
        await page.goto(path);
        await page.waitForTimeout(400);
        const r = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(
          bad.map(
            (v) =>
              `${v.id}: ${v.nodes
                .slice(0, 3)
                .map((n) => n.target.join(' '))
                .join(' | ')}`,
          ),
        ).toEqual([]);
      });
    }
  });
}

test.describe('host routing (Host header)', () => {
  const host = (h: string) => ({ headers: { host: h }, maxRedirects: 0 });
  test('apex serves the company landing, other paths redirect', async ({ request }) => {
    const home = await request.get('/', host('useklyroo.com'));
    expect(home.status()).toBe(200);
    expect(await home.text()).toContain('Quiet software for people who');
    const pricing = await request.get('/pricing', host('useklyroo.com'));
    expect(pricing.status()).toBe(308);
    expect(pricing.headers().location).toBe('https://watch.useklyroo.com/pricing');
    const company = await request.get('/_company', host('useklyroo.com'));
    expect(company.status()).toBe(308);
  });
  test('marketing host serves Sentinel and sends app paths to the app host', async ({
    request,
  }) => {
    const home = await request.get('/', host('watch.useklyroo.com'));
    expect(await home.text()).toContain('Know when your Shopify store breaks');
    const sites = await request.get('/sites', host('watch.useklyroo.com'));
    expect(sites.status()).toBe(308);
    expect(sites.headers().location).toBe('https://app.watch.useklyroo.com/sites');
  });
  test('app host does not serve marketing pages', async ({ request }) => {
    const r = await request.get('/pricing', host('app.watch.useklyroo.com'));
    expect(r.status()).toBe(308);
    expect(r.headers().location).toBe('https://watch.useklyroo.com/pricing');
  });
  test('robots.txt and sitemap.xml differ per host', async ({ request }) => {
    const co = await (await request.get('/robots.txt', host('useklyroo.com'))).text();
    expect(co).toContain('Sitemap: https://useklyroo.com/sitemap.xml');
    const mk = await (await request.get('/sitemap.xml', host('watch.useklyroo.com'))).text();
    expect(mk).toContain('https://watch.useklyroo.com/pricing');
    expect(mk).not.toContain('app.watch');
    const app = await (await request.get('/robots.txt', host('app.watch.useklyroo.com'))).text();
    expect(app).toContain('Disallow: /');
    const preview = await (await request.get('/robots.txt', host('x-abc.vercel.app'))).text();
    expect(preview).toContain('Disallow: /');
  });
  test('previews and unknown hosts show the marketing site, /_company previews the company page', async ({
    request,
  }) => {
    const home = await request.get('/', host('x-abc.vercel.app'));
    expect(await home.text()).toContain('Know when your Shopify store breaks');
    const co = await request.get('/_company', host('x-abc.vercel.app'));
    expect(co.status()).toBe(200);
  });
});

test.describe('scan entry and auth UX', () => {
  test('hero domain box links into /scan?domain=', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Your store domain').fill('shop.example.com');
    await page.getByRole('button', { name: 'Monitor my store' }).first().click();
    await expect(page).toHaveURL(/\/scan\?domain=shop\.example\.com/);
  });

  test('password show/hide and inline validation', async ({ page }) => {
    await page.goto('/signup');
    const pw = page.getByLabel('Password');
    await expect(pw).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(pw).toHaveAttribute('type', 'text');
    await page.getByLabel('Email').fill('not-an-email');
    await pw.fill('short');
    await page.getByLabel('Email').focus();
    await expect(page.getByText('Enter an email like name@example.com.')).toBeVisible();
    await expect(page.getByText(/Use at least 10 characters/)).toBeVisible();
  });

  test('a new user lands in onboarding after sign-in', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(uniqueEmail('new-user'));
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/\/sites\/new/);
  });

  test('an existing account with a site lands on the overview', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill('owner@example.com');
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/\/sites\/[^/]+\/(overview|verify|watchlist)/);
  });

  test('failed email links explain what to do', async ({ page }) => {
    await page.goto('/verify-email?status=expired');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link has expired');
    await expect(page.getByRole('link', { name: 'Request a new sign-in link' })).toBeVisible();
  });
});
