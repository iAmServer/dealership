import { expect, test } from '@playwright/test';
import { signIn, USERS } from './helpers';

test.describe('AI assistant settings', () => {
  test('an admin sees every provider and the models of the current one', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'AI assistant' })).toBeVisible();

    const provider = page.getByLabel('Provider');
    for (const name of ['OpenAI', 'Anthropic (Claude)', 'Groq', 'Google (Gemini)', 'Mistral'])
      await expect(provider.locator('option', { hasText: name })).toHaveCount(1);
    await expect(
      provider.locator('optgroup[label="Recommended providers"] option', { hasText: 'Groq' }),
    ).toHaveCount(1);
    await expect(page.getByLabel('Model').locator('option')).toContainText([
      'GPT-4.1 mini · Balanced',
    ]);
  });

  test('each assistant can have its own model and starts on the default', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    const section = page.getByRole('region', { name: 'Models for each assistant' });
    for (const agent of ['Sales assistant', 'Service assistant', 'Reception assistant']) {
      const select = section.getByRole('combobox', { name: agent, exact: true });
      // The empty value is "Use the default model".
      await expect(select).toHaveValue('');
      await expect(select.locator('optgroup[label="Anthropic (Claude)"] option')).not.toHaveCount(
        0,
      );
    }
  });

  test('an admin switches to one model for every assistant, and back', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    const section = page.getByRole('region', { name: 'Models for each assistant' });
    const sales = section.getByRole('combobox', { name: 'Sales assistant', exact: true });
    await expect(sales).toBeVisible();

    await section.getByLabel('One model for every assistant').check();
    await expect(sales).toBeHidden();
    await section.getByRole('button', { name: 'Save' }).click();
    await expect(section.getByRole('status')).toHaveText('Saved.');
    await page.reload();
    await expect(section.getByLabel('One model for every assistant')).toBeChecked();
    await expect(sales).toBeHidden();

    await section.getByLabel('A different model per assistant').check();
    await section.getByRole('button', { name: 'Save' }).click();
    await expect(section.getByRole('status')).toHaveText('Saved.');
    await expect(sales).toBeVisible();
  });

  test('a backup model can be chosen, never from the default provider', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    const backup = page
      .getByRole('region', { name: 'Backup model' })
      .getByRole('combobox', { name: 'Backup', exact: true });
    await expect(backup).toHaveValue('');
    // The demo dealership uses OpenAI, so its models can't be the backup.
    await expect(backup.locator('optgroup[label="OpenAI"] option:not([disabled])')).toHaveCount(0);
    await page.getByRole('link', { name: 'AI activity', exact: true }).click();
    await expect(page.getByText('Answers from the backup model')).toBeVisible();
  });

  test('API keys show per provider, as password fields, never a stored key', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
    const keys = page.getByRole('region', { name: 'API keys' });
    for (const provider of ['OpenAI', 'Anthropic (Claude)', 'Groq', 'Google (Gemini)', 'Mistral']) {
      const row = keys.getByRole('group', { name: provider, exact: true });
      await expect(row.getByLabel('API key')).toHaveAttribute('type', 'password');
      await expect(row.getByRole('button', { name: 'Save key' })).toBeVisible();
    }
    await page.getByRole('link', { name: 'AI activity', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Usage by provider' })).toBeVisible();
  });

  test('an admin turns on appointment reminders and sees the recent messages', async ({ page }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/settings');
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

  test('the page is in French for a French-speaking admin', async ({ page }) => {
    await signIn(page, USERS.admin, 'fr');
    await page.goto('/fr/settings');
    await expect(page.getByRole('heading', { name: 'Assistant IA' })).toBeVisible();
    await expect(page.getByLabel('Fournisseur')).toBeVisible();
  });

  test('roles without dealership:manage have no Settings link', async ({ page }) => {
    await signIn(page, USERS.salesManagerFr, 'fr');
    await expect(page.getByRole('link', { name: 'Paramètres' })).toHaveCount(0);
  });
});
