import { expect, test, type Page } from '@playwright/test';
import { signIn, USERS } from './helpers';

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

  test('an admin offers chat or call; visitors choose, and the chat has a call button', async ({
    page,
  }) => {
    await signIn(page, USERS.admin);
    await saveWidget(page, 'Choose: chat or call', 'LEFT');
    await expect(
      page.getByRole('region', { name: 'Chat widget' }).getByLabel('Embed code'),
    ).toContainText('data-widget-key="wk_demo_rallye_nissan"');
    try {
      await page.goto('/en/chat-demo');
      await page.getByRole('button', { name: 'Contact us' }).click();
      // The demo dealership's own phone, since the widget has no number of its own.
      await expect(page.getByRole('link', { name: 'Call (506) 555-0100' })).toHaveAttribute(
        'href',
        'tel:+15065550100',
      );
      await page.getByRole('button', { name: 'Chat with us' }).click();
      const dialog = page.getByRole('dialog', { name: 'Chat with us' });
      await expect(dialog.getByRole('link', { name: 'Call (506) 555-0100' })).toHaveText('Call us');
    } finally {
      await saveWidget(page, 'Chat (with a call button in the chat)', 'RIGHT');
    }
  });
});

async function saveWidget(page: Page, mode: string, position: 'LEFT' | 'RIGHT') {
  await page.goto('/en/settings');
  const widget = page.getByRole('region', { name: 'Chat widget' });
  await widget.getByLabel(mode).check();
  await widget.getByLabel('Position').selectOption(position);
  await widget.getByRole('button', { name: 'Save' }).click();
  await expect(widget.getByRole('status')).toHaveText('Saved.');
}
