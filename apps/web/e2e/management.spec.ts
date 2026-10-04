import { expect, test } from '@playwright/test';
import { signIn, USERS } from './helpers';

/** A Tuesday at least a week ahead (both departments are open on weekdays). */
function upcomingTuesday(): string {
  const day = new Date(Date.now() + 8 * 24 * 3600_000);
  while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/**
 * Management screens (Stage 8.2): customers, leads with history and assignment,
 * appointments and service requests, all from the customer's page.
 */
test.describe('management screens', () => {
  test('create a customer, then manage their lead, appointment and service request', async ({
    page,
  }) => {
    const lastName = `Tremblay${Date.now()}`;
    await signIn(page, USERS.admin);

    // Customer
    await page.goto('/en/customers');
    await page.getByText('New customer').click();
    await page.getByLabel('First name').fill('Élise');
    await page.getByLabel('Last name').fill(lastName);
    await page.getByLabel('Email').fill(`${lastName.toLowerCase()}@example.com`);
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page.getByRole('heading', { name: `Élise ${lastName}` })).toBeVisible();
    await page.getByText('Edit contact details').click();
    await page
      .getByRole('textbox', { name: 'Phone' })
      .fill(`506-555-${String(Date.now()).slice(-4)}`);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();

    // Consent (CASL): none until recorded, then staff record it and an opt-out.
    const sms = page
      .getByRole('region', { name: 'Contact consent' })
      .getByRole('listitem', { name: 'Text messages' });
    await expect(sms).toContainText('No consent');
    await sms.getByRole('button', { name: 'Record consent' }).click();
    await expect(sms).toContainText('Consented');
    await sms.getByRole('button', { name: 'Record opt-out' }).click();
    await expect(sms).toContainText('Opted out');

    // Service request
    await page.getByText('New service request').click();
    await page.getByLabel('Description').fill('Squeaky brakes when stopping');
    await page.getByRole('button', { name: 'Create request' }).click();
    await page.getByRole('link', { name: 'Squeaky brakes when stopping' }).click();
    await page.getByLabel('Move to').selectOption({ label: 'In progress' });
    await expect(page.getByText('In progress').first()).toBeVisible();
    await page.goBack();

    // Appointment
    await page.getByText('Book an appointment').click();
    await page.getByLabel('Date').fill(upcomingTuesday());
    const slot = page.getByLabel('Available time');
    await expect(slot.locator('option')).not.toHaveCount(1);
    await slot.selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Book' }).click();
    await expect(page).toHaveURL(/\/en\/appointments\//);
    await page.getByRole('button', { name: 'Mark confirmed' }).click();
    await expect(page.getByText('Confirmed').first()).toBeVisible();
    await page.getByRole('button', { name: 'Cancel appointment' }).click();
    await expect(page.getByText('This appointment is closed.')).toBeVisible();

    // Lead with history
    await page.getByRole('link', { name: `Élise ${lastName}` }).click();
    await page.getByText('New lead').click();
    await page.getByRole('button', { name: 'Create lead' }).click();
    await expect(page).toHaveURL(/\/en\/leads\//);
    await page.getByLabel('Move to').selectOption({ label: 'Contacted' });
    await expect(page.getByText('New → Contacted')).toBeVisible();
    await page.getByLabel('Add a note').fill('Called, prefers French and evenings.');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Called, prefers French and evenings.')).toBeVisible();
  });

  test('service requests in French', async ({ page }) => {
    await signIn(page, USERS.service, 'fr');
    await page.goto('/fr/service');
    await expect(page.getByRole('heading', { name: 'Demandes de service' })).toBeVisible();
    await page.getByLabel('Statut').selectOption({ label: 'Ouverte' });
    await expect(page).toHaveURL(/status=OPEN/);
  });
});
