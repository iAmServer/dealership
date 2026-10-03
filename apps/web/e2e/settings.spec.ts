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
    await expect(page.getByLabel('Model').locator('option')).toContainText([
      'GPT-4.1 mini · Balanced',
    ]);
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
