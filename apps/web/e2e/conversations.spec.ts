import { expect, test, type Page } from '@playwright/test';
import { signIn, USERS } from './helpers';

const DEMO_WIDGET_KEY = 'wk_demo_rallye_nissan';

/** A visitor chats on the demo page; returns their conversation id. */
async function visitorAsksForHelp(page: Page, text: string): Promise<string> {
  await page.goto('/en/chat-demo');
  await page.getByRole('button', { name: 'Chat with us' }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat with us' });
  await dialog.getByRole('textbox').fill(text);
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.locator('.msg.assistant .text')).not.toHaveText('', { timeout: 20_000 });
  return page.evaluate(
    (key) =>
      (
        JSON.parse(sessionStorage.getItem(`dealership-chat:${key}`) ?? '{}') as {
          conversationId: string;
        }
      ).conversationId,
    DEMO_WIDGET_KEY,
  );
}

/**
 * The handoff inbox (Stage 8.1). Works without AI keys: the assistant then hands
 * every chat to staff, which is exactly what the inbox is for.
 */
test.describe('conversations inbox', () => {
  test('staff take over a chat, reply live to the visitor, hand it back and close it', async ({
    browser,
  }) => {
    const visitor = await browser.newPage();
    const text = `I need help with my order ${Date.now()}`;
    const id = await visitorAsksForHelp(visitor, text);

    const staff = await browser.newPage();
    await signIn(staff, USERS.admin);
    await staff.goto(`/en/conversations/${id}`);
    await expect(staff.getByRole('region', { name: 'Transcript' })).toContainText(text);
    await expect(staff.getByRole('status').filter({ hasText: 'Live' })).toBeVisible();

    await staff.getByRole('button', { name: 'Take over' }).click();
    await expect(staff.getByText('A team member is handling this conversation.')).toBeVisible();

    await staff.getByLabel('Your message').fill('Hi! Julie from the sales team here.');
    await staff.getByRole('button', { name: 'Send' }).click();
    // The visitor sees it live, labelled as a team member.
    await expect(visitor.locator('.msg.staff .text')).toHaveText(
      'Hi! Julie from the sales team here.',
    );

    // The visitor's answer appears in the dashboard without a reload.
    const dialog = visitor.getByRole('dialog');
    await dialog.getByRole('textbox').fill('Thanks Julie!');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(staff.getByRole('region', { name: 'Transcript' })).toContainText('Thanks Julie!');

    await staff.getByRole('button', { name: 'Hand back to the assistant' }).click();
    await expect(staff.getByText('The assistant is answering this conversation.')).toBeVisible();
    await staff.getByRole('button', { name: 'Close conversation' }).click();
    await expect(staff.getByText('This conversation is closed.')).toBeVisible();
    await expect(staff.getByLabel('Your message')).toHaveCount(0);
  });

  test('staff rate an assistant reply, with a reason, and see their rating after a reload', async ({
    browser,
  }) => {
    const visitor = await browser.newPage();
    const id = await visitorAsksForHelp(visitor, `Do you have winter tires? ${Date.now()}`);
    const staff = await browser.newPage();
    await signIn(staff, USERS.admin);
    await staff.goto(`/en/conversations/${id}`);
    const reply = staff.locator('article[data-role="ASSISTANT"]').first();
    await reply.getByRole('button', { name: 'Not helpful' }).click();
    await reply.getByLabel('Missing or wrong information from our documents').check();
    await reply.getByLabel('Comment (optional, no customer details)').fill('No tire info.');
    await reply.getByRole('button', { name: 'Save feedback' }).click();
    await expect(reply.getByRole('button', { name: 'Not helpful' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await staff.reload();
    await expect(
      staff
        .locator('article[data-role="ASSISTANT"]')
        .first()
        .getByRole('button', { name: 'Not helpful' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('the inbox lists chats waiting for a person, in French', async ({ browser }) => {
    const visitor = await browser.newPage();
    await visitorAsksForHelp(visitor, 'Bonjour, j’ai une question');
    const staff = await browser.newPage();
    await signIn(staff, USERS.salesManagerFr, 'fr');
    await staff.goto('/fr/conversations?status=AWAITING_HUMAN');
    await expect(staff.getByRole('heading', { name: 'Conversations' })).toBeVisible();
    await expect(
      staff.getByRole('cell', { name: 'En attente d’une personne' }).first(),
    ).toBeVisible();
    await staff.getByRole('link', { name: 'Visiteur du site Web' }).first().click();
    await expect(staff.getByRole('button', { name: 'Prendre en charge' })).toBeVisible();
    await expect(staff.getByRole('heading', { name: 'Résumé du transfert' })).toBeVisible();
  });
});
