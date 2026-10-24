import { expect, test, type Page } from '@playwright/test';

/**
 * The widget's Call button (Stage 12.2, ADR-0011). The call itself runs over LiveKit
 * with the voice agent, which e2e can't reach: these tests cover what the widget
 * decides on its own (when calls are offered, the microphone, refusals). A real call
 * is a manual check against `livekit-server --dev` (docs/voice-testing.md).
 */

/** The dealership offers a choice of chat or call (the e2e platform has no LiveKit). */
async function offerCalls(page: Page) {
  await page.route('**/chat/widget-config*', (route) =>
    route.fulfill({
      json: { dealershipName: 'Rallye Nissan', mode: 'ASK', color: '#b4142d', position: 'RIGHT' },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
}

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});

test.describe('voice calls from the widget', () => {
  test('calls are offered in English and hidden in French', async ({ page }) => {
    await offerCalls(page);
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Contact us' }).click();
    await expect(page.getByRole('button', { name: 'Talk to our assistant' })).toBeVisible();
    await page.getByRole('button', { name: 'Chat with us' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    await expect(
      dialog.getByRole('button', { name: 'Start a voice call with our assistant' }),
    ).toBeVisible();

    await dialog.getByRole('button', { name: 'Passer au français' }).click();
    await expect(
      dialog.getByRole('button', { name: 'Commencer un appel vocal avec notre assistant' }),
    ).toBeHidden();
  });

  test('a call the platform refuses goes back to chat, with a reason', async ({ page }) => {
    await offerCalls(page);
    let asked = 0;
    await page.route('**/chat/call', (route) => {
      asked++;
      return route.fulfill({
        status: 503,
        json: { code: 'VOICE_UNAVAILABLE', message: 'Voice calls are not available' },
        headers: { 'access-control-allow-origin': '*' },
      });
    });
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Contact us' }).click();
    await page.getByRole('button', { name: 'Talk to our assistant' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    await expect(
      dialog.getByText('Calls aren’t available right now. You can chat instead.'),
    ).toBeVisible();
    expect(asked).toBe(1);
    await expect(dialog.getByRole('textbox')).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Voice call' })).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'End call' })).toBeHidden();
  });

  test('a call shows the voice stage until End call, then the chat comes back', async ({
    page,
  }) => {
    await offerCalls(page);
    // The call stays connecting: the platform hasn't answered yet.
    let release: () => void = () => undefined;
    await page.route('**/chat/call', (route) => {
      release = () => void route.abort().catch(() => undefined);
    });
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Contact us' }).click();
    await page.getByRole('button', { name: 'Talk to our assistant' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    const stage = dialog.getByRole('group', { name: 'Voice call' });
    await expect(stage).toBeVisible();
    await expect(stage.getByText('Connecting…')).toBeVisible();
    await expect(stage.getByRole('button', { name: 'Mute' })).toBeVisible();
    await expect(dialog.getByRole('log')).toBeHidden();
    await expect(dialog.getByRole('textbox')).toBeHidden();

    await stage.getByRole('button', { name: 'End call' }).click();
    await expect(stage).toBeHidden();
    await expect(dialog.getByText('Call ended.')).toBeVisible();
    await expect(dialog.getByRole('log')).toBeVisible();
    await expect(dialog.getByRole('textbox')).toBeVisible();
    release();
  });
});

test.describe('voice calls without the microphone', () => {
  test('a refused microphone never starts a call', async ({ page }) => {
    await offerCalls(page);
    let asked = 0;
    await page.route('**/chat/call', (route) => {
      asked++;
      return route.abort();
    });
    // The browser refuses the microphone.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    });
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Contact us' }).click();
    await page.getByRole('button', { name: 'Talk to our assistant' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    await expect(
      dialog.getByText('We couldn’t use your microphone. Allow it in your browser to call.'),
    ).toBeVisible();
    expect(asked).toBe(0);
  });
});
