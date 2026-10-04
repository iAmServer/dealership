import { expect, test } from '@playwright/test';

/**
 * The embeddable widget on the demo page (Stage 4.3). Without AI keys the
 * assistant answers with a fixed message and hands off; with keys it answers
 * for real, so these checks don't depend on the exact reply text.
 */
test.describe('web-chat widget', () => {
  test('a visitor chats in English and gets an answer', async ({ page }) => {
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Chat with us' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    await dialog
      .getByRole('textbox', { name: 'Type your message…' })
      .fill('What time do you close on Saturday?');
    await dialog.getByRole('button', { name: 'Send' }).click();

    await expect(dialog.locator('.msg.user')).toHaveText(/What time do you close on Saturday\?/);
    await expect(dialog.locator('.msg.assistant .text')).not.toHaveText('', { timeout: 20_000 });
    await expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  test('the conversation survives a page reload', async ({ page }) => {
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Chat with us' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('Do you offer loaner cars?');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.locator('.msg.assistant .text')).not.toHaveText('', { timeout: 20_000 });

    await page.reload();
    await page.getByRole('button', { name: 'Chat with us' }).click();
    await expect(page.getByRole('dialog').locator('.msg.user')).toHaveText(
      /Do you offer loaner cars\?/,
    );
  });

  test('the widget starts in French on a French page and can switch language', async ({ page }) => {
    await page.goto('/fr/chat-demo');
    await page.getByRole('button', { name: 'Clavardez avec nous' }).click();
    const dialog = page.getByRole('dialog', { name: 'Clavardez avec nous' });
    await expect(dialog.getByRole('button', { name: 'Envoyer' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Switch to English' }).click();
    await expect(page.getByRole('dialog', { name: 'Chat with us' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Passer au français' }).click();

    await dialog
      .getByRole('textbox', { name: 'Écrivez votre message…' })
      .fill('Bonjour, êtes-vous ouverts samedi?');
    await dialog.getByRole('button', { name: 'Envoyer' }).click();
    await expect(dialog.locator('.msg.user .who')).toHaveText('Vous');
    await expect(dialog.locator('.msg.assistant .text')).not.toHaveText('', { timeout: 20_000 });
  });
});
