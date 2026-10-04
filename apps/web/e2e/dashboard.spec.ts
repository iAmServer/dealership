import { expect, test } from '@playwright/test';
import { DEMO_PASSWORD, expectAtLeast, signIn, USERS } from './helpers';

test.describe('staff dashboard (SPEC §44 journey)', () => {
  test('an admin signs in and browses the dealership, inventory, customers, leads and appointments', async ({
    page,
  }) => {
    await signIn(page, USERS.admin);

    await expect(page.getByRole('heading', { name: /Rallye Demo Nissan/ })).toBeVisible();
    await expect(page.getByText('Demo data')).toBeVisible();
    await expect(page.getByText('Available vehicles')).toBeVisible();

    await page.getByRole('link', { name: 'Inventory' }).click();
    await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
    await expect(page.getByText('50 results')).toBeVisible();
    await page.getByLabel('Status').selectOption('SOLD');
    await expect(page).toHaveURL(/status=SOLD/);
    await expect(page.locator('tbody tr').first()).toContainText('Sold');
    await page.locator('tbody tr a').first().click();
    await expect(page.getByText('VIN', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Customers', exact: true }).click();
    // The previous list's count stays on screen until this page renders.
    await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible();
    await expectAtLeast(page, 25); // seeded customers; other tests may add more
    await page.locator('tbody tr a').first().click();
    await expect(page.getByRole('heading', { name: 'Vehicles' })).toBeVisible();

    await page.getByRole('link', { name: 'Leads', exact: true }).click();
    // The previous list's count stays on screen until this page renders.
    await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();
    await expectAtLeast(page, 20); // seeded leads; other tests may add more

    await page.getByRole('link', { name: 'Appointments', exact: true }).click();
    // The previous list's count stays on screen until this page renders.
    await expect(page.getByRole('heading', { name: 'Appointments', exact: true })).toBeVisible();
    await expectAtLeast(page, 30); // seeded appointments; other tests may add more
    await page.getByLabel('When').selectOption('upcoming');
    await expect(page).toHaveURL(/when=upcoming/);
    await page.locator('tbody tr a').first().click();
    await expect(page.getByText('Starts', { exact: true })).toBeVisible();
  });

  test('a French-speaking manager uses the dashboard in Canadian French', async ({ page }) => {
    await signIn(page, USERS.salesManagerFr, 'fr');
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await expect(page.getByText('Directeur des ventes')).toBeVisible();

    await page.getByRole('link', { name: 'Inventaire' }).click();
    await expect(page.getByRole('heading', { name: 'Inventaire' })).toBeVisible();
    // CAD in fr-CA puts the dollar sign after the amount: "33 998,00 $".
    await expect(
      page
        .locator('tbody')
        .getByText(/\d\s?\d{3},\d{2}\s\$/)
        .first(),
    ).toBeVisible();

    await page.getByLabel('Langue').selectOption('en');
    await expect(page).toHaveURL(/\/en\/vehicles/);
    await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
  });

  test('the session survives a page reload', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/leads');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible();
  });

  test('signing out returns to the sign-in page and protects the dashboard', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/en\/login/);
    await page.goto('/en/dashboard');
    await expect(page).toHaveURL(/\/en\/login/);
  });
});

test.describe('access control', () => {
  test('an unauthenticated visitor is sent to sign in, then back to the page they wanted', async ({
    page,
  }) => {
    await page.goto('/en/vehicles');
    await expect(page).toHaveURL(/\/en\/login\?next=/);
    await page.locator('input[name="email"]').fill(USERS.admin);
    await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/en\/vehicles$/);
  });

  test('a wrong password shows a translated error', async ({ page }) => {
    await page.goto('/fr/login');
    await page.locator('input[name="email"]').fill(USERS.service);
    await page.locator('input[name="password"]').fill('not the password');
    await page.locator('button[type="submit"]').click();
    await expect(
      page.getByText('Le courriel et le mot de passe ne correspondent pas.'),
    ).toBeVisible();
  });

  test('finance users do not see appointments, and the API refuses them anyway', async ({
    page,
  }) => {
    await signIn(page, USERS.finance);
    await expect(page.getByRole('link', { name: 'Leads', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Appointments', exact: true })).toHaveCount(0);
    await page.goto('/en/appointments');
    await expect(page.getByText("You don't have access to this.")).toBeVisible();
  });
});
