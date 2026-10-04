import { expect, type Page } from '@playwright/test';

/** Seeded development password (see README "Demo data"). */
export const DEMO_PASSWORD = 'DemoPassword!2026';

export const USERS = {
  admin: 'admin@rallye-demo.example.com',
  salesManagerFr: 'sales.manager@rallye-demo.example.com',
  finance: 'finance@rallye-demo.example.com',
  service: 'service@rallye-demo.example.com',
};

export async function signIn(page: Page, email: string, locale: 'en' | 'fr' = 'en'): Promise<void> {
  await page.goto(`/${locale}/login`);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/dashboard`));
}

/** The list's "N results" count is at least `minimum` (e2e tests add records to the demo data). */
export async function expectAtLeast(page: Page, minimum: number): Promise<void> {
  const label = page.getByText(/^\d+ results?$/);
  await expect(label).toBeVisible();
  expect(Number((await label.textContent())?.match(/\d+/)?.[0])).toBeGreaterThanOrEqual(minimum);
}
