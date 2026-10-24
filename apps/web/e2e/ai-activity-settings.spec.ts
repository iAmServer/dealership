import { expect, test } from '@playwright/test';
import { signIn, USERS } from './helpers';

/** AI Activity, dashboard metrics and Settings (Stage 8.3). */
test.describe('AI activity and settings', () => {
  test('the dashboard shows handoffs waiting and AI Activity shows the period totals', async ({
    page,
  }) => {
    await signIn(page, USERS.admin);
    await expect(page.getByText('Waiting for a person')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Last 7 days' })).toBeVisible();

    await page.getByRole('link', { name: 'AI activity', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'AI activity' })).toBeVisible();
    await expect(page.getByText('Assistant runs').first()).toBeVisible();
    await expect(page.getByText('Day by day')).toBeVisible();
    await page.getByLabel('Period').selectOption({ label: 'Last 30 days' });
    await expect(page).toHaveURL(/days=30/);
  });

  test('an admin adds a user, changes the role, deactivates them and sets escalation', async ({
    page,
  }) => {
    const unique = Date.now();
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');

    await page.getByText('Add a user').click();
    const form = page.locator('form').filter({ has: page.getByLabel('First password') });
    await form.getByLabel('First name').fill('Zoé');
    await form.getByLabel('Last name').fill(`Test${unique}`);
    await form.getByLabel('Email').fill(`zoe.${unique}@example.com`);
    await form.getByLabel('Role').selectOption({ label: 'Service advisor' });
    await form.getByLabel('First password').fill('a-long-first-password');
    await page.getByRole('button', { name: 'Add user' }).click();

    const row = page.getByRole('row').filter({ hasText: `zoe.${unique}@example.com` });
    await expect(row).toBeVisible();
    await row.getByRole('combobox').selectOption({ label: 'Service manager' });
    await expect(row.getByRole('combobox')).toHaveValue('SERVICE_MANAGER');
    await row.getByRole('button', { name: 'Deactivate' }).click();
    await expect(row.getByRole('button', { name: 'Reactivate' })).toBeVisible();

    await page.getByRole('tab', { name: 'Escalation & follow-ups' }).click();
    const sales = page.getByRole('combobox', { name: 'Sales', exact: true });
    await sales.selectOption({ index: 1 });
    await expect(sales).not.toHaveValue('');
    await sales.selectOption({ label: 'Nobody (unassigned)' });
    await expect(sales).toHaveValue('');

    // Integrations: the demo data on every side; Merlin (inventory) and Serti (DMS) are
    // offered as simulated, each on its own side only.
    await page.getByRole('tab', { name: 'Integrations' }).click();
    const integrations = page.getByRole('region', { name: 'Integrations' });
    const crm = integrations.getByRole('form', { name: 'CRM: customers and leads' });
    await expect(crm.getByLabel('System')).toHaveValue('MOCK');
    await expect(crm.getByRole('option')).toHaveText(['Demo data (built in)', 'HubSpot']);
    const inventory = integrations.getByRole('form', {
      name: 'Inventory: vehicles for sale (read live)',
    });
    await inventory.getByLabel('System').selectOption('MERLIN');
    await expect(inventory.getByText(/Simulated with test data/)).toBeVisible();
    await expect(
      integrations
        .getByRole('form', { name: 'DMS: appointments and service history' })
        .getByRole('option', { name: 'Serti (simulated test data)' }),
    ).toHaveCount(1);
    await crm.getByRole('button', { name: 'Test connection' }).click();
    await expect(crm.getByText('Connected')).toBeVisible();

    // A hosted CRM asks for its token and offers a field mapping (not saved here: the demo stays on the mock).
    await crm.getByLabel('System').selectOption('HUBSPOT');
    await expect(crm.getByLabel('Private app access token')).toHaveAttribute('type', 'password');
    await crm.getByText('Field mapping (advanced)').click();
    await expect(crm.getByText(/"vehicleField": "vehicle_of_interest"/)).toBeVisible();
    await crm.getByLabel('System').selectOption('MOCK');

    // ADF/XML lead delivery: set the CRM's address, then turn it off again.
    const delivery = page.getByRole('form', { name: 'Lead delivery (ADF/XML)' });
    await delivery.getByLabel('CRM lead address').fill('leads@crm.example.com');
    await delivery.getByRole('button', { name: 'Save' }).click();
    await expect(delivery.getByRole('status')).toHaveText('Saved.');
    await delivery.getByLabel('CRM lead address').fill('');
    await delivery.getByRole('button', { name: 'Save' }).click();
    await expect(delivery.getByRole('status')).toHaveText('Saved.');
  });

  test('AI Activity in French', async ({ page }) => {
    await signIn(page, USERS.admin, 'fr');
    await page.goto('/fr/ai-activity');
    await expect(page.getByRole('heading', { name: 'Activité de l’IA' })).toBeVisible();
    await expect(page.getByText('Exécutions de l’assistant').first()).toBeVisible();
  });
});
