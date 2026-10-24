import { expect, test } from '@playwright/test';
import { signIn, USERS } from './helpers';

/** The per-vehicle floor price (Stage 12.2): inventory managers only. */
test.describe('vehicle floor price', () => {
  test('an admin sets and removes a floor price; a finance user never sees it', async ({
    page,
  }) => {
    await signIn(page, USERS.admin);
    await page.goto('/en/vehicles');
    await page.getByRole('row').nth(1).getByRole('link').first().click();
    const card = page.getByRole('region', { name: 'Floor price' });
    await expect(card).toBeVisible();
    if (await card.getByRole('button', { name: 'Remove floor price' }).isVisible())
      await card.getByRole('button', { name: 'Remove floor price' }).click();
    await expect(card.getByText('No floor price set')).toBeVisible();

    await card.getByLabel('New floor price').fill('12345');
    await card.getByRole('button', { name: 'Save floor price' }).click();
    await expect(card.getByText(/^Floor price: .*12,345\.00$/)).toBeVisible();
    const vehicleUrl = page.url();

    await card.getByRole('button', { name: 'Remove floor price' }).click();
    await expect(card.getByText('No floor price set')).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, USERS.finance);
    await page.goto(vehicleUrl);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Floor price' })).toHaveCount(0);
  });
});
