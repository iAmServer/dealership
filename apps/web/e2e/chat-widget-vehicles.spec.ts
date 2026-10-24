import { expect, test, type Page } from '@playwright/test';

/** A reply naming a seeded vehicle, as the API sends it: the card and its photos. */
const VEHICLE = {
  id: 'seed-rallye-vehicle-001',
  year: 2026,
  make: 'Nissan',
  model: 'Rogue',
  trim: 'SV',
  condition: 'NEW',
  price: 37998,
  mileage: 12,
  images: [
    '/media/vehicles/suv-pearl-white-side.svg',
    '/media/vehicles/suv-pearl-white-front.svg',
    '/media/vehicles/suv-pearl-white-rear.svg',
  ],
};

/**
 * The chat socket, faked: the visitor's message is accepted and answered with a vehicle,
 * so the cards don't depend on an AI key. Starting the session still goes to the API.
 */
async function fakeChatServer(page: Page) {
  await page.routeWebSocket(/\/chat\/ws$/, (ws) => {
    ws.onMessage((raw) => {
      const { event, data } = JSON.parse(String(raw)) as {
        event: string;
        data: { content?: string };
      };
      if (event === 'auth') ws.send(JSON.stringify({ event: 'ready', data: { messages: [] } }));
      if (event !== 'message') return;
      ws.send(JSON.stringify({ event: 'accepted', data: { id: 'u1', content: data.content } }));
      ws.send(
        JSON.stringify({
          event: 'reply',
          data: {
            handedOff: false,
            message: {
              id: 'a1',
              role: 'ASSISTANT',
              content: 'The **2026 Rogue SV** is in stock at $37,998.',
              createdAt: new Date().toISOString(),
              vehicles: [VEHICLE],
            },
          },
        }),
      );
    });
  });
}

async function askForARogue(page: Page) {
  await page.goto('/en/chat-demo');
  await page.getByRole('button', { name: 'Chat with us' }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat with us' });
  await dialog.getByRole('textbox').fill('Do you have a Rogue?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  return dialog;
}

test.describe('vehicles in the web chat', () => {
  test.beforeEach(async ({ page }) => {
    // Chat only, whatever the local demo widget is set to.
    await page.route('**/chat/widget-config*', (route) =>
      route.fulfill({
        json: {
          dealershipName: 'Rallye Nissan',
          mode: 'CHAT',
          color: '#151515',
          position: 'RIGHT',
        },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    await fakeChatServer(page);
  });

  test('a suggested vehicle shows with its photos, which open larger and zoom', async ({
    page,
  }) => {
    const dialog = await askForARogue(page);
    const card = dialog.getByRole('article', { name: '2026 Nissan Rogue SV' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('New · 12 km');
    await expect(card).toContainText('$37,998');
    await expect(card.locator('img').first()).toHaveJSProperty('naturalWidth', 800);

    // The carousel: arrows move between photos.
    await expect(card.getByRole('button', { name: 'Previous photo' })).toBeDisabled();
    await card.getByRole('button', { name: 'Next photo' }).click();
    await expect(card.getByText('2 / 3')).toBeVisible();

    await card.getByRole('button', { name: 'Enlarge: 2026 Nissan Rogue SV, Photo 1 of 3' }).click();
    const photos = page.getByRole('dialog', { name: 'Photos' });
    await expect(
      photos.getByRole('img', { name: '2026 Nissan Rogue SV, Photo 1 of 3' }),
    ).toBeVisible();
    await expect(photos.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
    await photos.getByRole('button', { name: 'Zoom in' }).click();
    await expect(photos.getByRole('button', { name: 'Zoom out' })).toBeEnabled();
    await expect(photos.getByRole('img')).toHaveCSS('transform', /matrix\(1\.5, 0, 0, 1\.5/);
    await page.keyboard.press('ArrowRight');
    await expect(photos.getByText('2 / 3')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(photos).toBeHidden();
    await expect(dialog).toBeVisible();
  });

  test('on a phone the chat fills the screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    const dialog = await askForARogue(page);
    await expect(dialog.getByRole('article', { name: '2026 Nissan Rogue SV' })).toBeVisible();
    expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 740 });
    // The page behind doesn't scroll while the chat is open.
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    await dialog.getByRole('button', { name: 'Close chat' }).click();
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  });
});
