import { expect, test } from '@playwright/test';
import { signIn, USERS } from './helpers';

test.describe('Settings', () => {
  test('has no AI provider, model or key settings: the platform sets them', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    await page.getByRole('tab', { name: 'Chat widget' }).click();
    await expect(page.getByRole('region', { name: 'Chat widget' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'AI assistant' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'API keys' })).toHaveCount(0);
    await page.getByRole('link', { name: 'AI activity', exact: true }).click();
    await expect(page.getByText('Answers from the backup model')).toBeVisible();
  });

  test('an admin turns on appointment reminders and sees the recent messages', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    await page.getByRole('tab', { name: 'Escalation & follow-ups' }).click();
    const rule = page
      .getByRole('region', { name: 'Follow-ups' })
      .getByRole('form', { name: 'Appointment reminder' });
    await rule.getByLabel('On', { exact: true }).check();
    await rule.getByLabel('Send before the appointment (minutes)').fill('1440');
    await rule.getByText('Wording', { exact: true }).click();
    await expect(rule.getByText('{firstName}', { exact: false }).first()).toBeVisible();
    await rule.getByRole('button', { name: 'Save' }).click();
    await expect(rule.getByRole('status')).toHaveText('Saved.');
    await page.reload();
    await expect(
      page.getByRole('form', { name: 'Appointment reminder' }).getByLabel('On', { exact: true }),
    ).toBeChecked();
    await expect(page.getByRole('heading', { name: 'Recent messages' })).toBeVisible();
  });

  test('an admin sets up the close: credit application link, delivery and a protection product', async ({
    page,
  }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    await page.getByRole('tab', { name: 'Closing the deal' }).click();
    const closing = page.getByRole('region', { name: 'Closing the deal' });
    const settings = closing.getByRole('form', { name: 'Closing the deal' });
    await settings.getByLabel('Credit application link').fill('https://apply.example/e2e');
    await settings.getByLabel('Offer delivery').check();
    await settings.getByLabel('Delivery fee').fill('299');
    await settings.getByLabel('Delivery area').fill('Within 100 km of Moncton');
    await settings.getByRole('button', { name: 'Save' }).click();
    await expect(settings.getByRole('status')).toHaveText('Saved.');

    const name = `Diamond Kote ${Date.now()}`;
    const add = closing.getByRole('form', { name: 'Add product' });
    await add.getByLabel('Name').fill(name);
    await add.getByLabel('Price').fill('899');
    await add.getByRole('button', { name: 'Add product' }).click();
    await expect(closing.getByRole('cell', { name, exact: true })).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('form', { name: 'Closing the deal' }).getByLabel('Credit application link'),
    ).toHaveValue('https://apply.example/e2e');
    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name, exact: true }) });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(0);
  });

  test('the page is in French for a French-speaking admin', async ({ page }) => {
    await signIn(page, USERS.admin, 'fr');
    await page.goto('/fr/settings');
    await expect(page.getByRole('heading', { name: 'Paramètres', level: 1 })).toBeVisible();
    await page.getByRole('tab', { name: 'Escalade et suivis' }).click();
    await expect(page.getByRole('region', { name: 'Suivis' })).toBeVisible();
  });

  test('settings are grouped in tabs that can be linked to and used with the keyboard', async ({
    page,
  }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    const tabs = page.getByRole('tablist', { name: 'Settings' }).getByRole('tab');
    await expect(tabs).toHaveText([
      'Team',
      'Escalation & follow-ups',
      'Closing the deal',
      'Chat widget',
      'Integrations',
    ]);
    await expect(page.getByRole('tab', { name: 'Team' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Chat widget' })).toBeHidden();

    await page.getByRole('tab', { name: 'Team' }).press('End');
    await expect(page.getByRole('tab', { name: 'Integrations' })).toBeFocused();
    await expect(page).toHaveURL(/tab=integrations/);
    await expect(page.getByRole('region', { name: 'Integrations' })).toBeVisible();

    await page.goto('/en/settings?tab=chat-widget');
    await expect(page.getByRole('region', { name: 'Chat widget' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Users' })).toBeHidden();
  });

  test('roles without dealership:manage have no Settings link', async ({ page }) => {
    await signIn(page, USERS.salesManagerFr, 'fr');
    await expect(page.getByRole('link', { name: 'Paramètres' })).toHaveCount(0);
  });
});
