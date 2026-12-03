import { expect, type Page } from '@playwright/test';

/** Fixture-mode sign in. Emails whose local part contains "new" start with no sites on the Starter plan. */
export async function login(page: Page, email = 'owner@example.com', next = '/sites') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email', { exact: true }).first().fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

export async function firstSiteId(page: Page): Promise<string> {
  await page.goto('/sites');
  const href = await page
    .getByRole('link', { name: 'demo-store.example' })
    .first()
    .getAttribute('href');
  expect(href).toBeTruthy();
  return href!.split('/')[2]!;
}

/** Fresh fixture user per test so state in a long-running server never leaks between runs. */
export const uniqueEmail = (prefix = 'owner') =>
  `${prefix}-${Math.random().toString(16).slice(2, 8)}@example.com`;
