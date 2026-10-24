import { expect, test, type WebSocketRoute } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * A voice call from the widget (ADR-0009), in a real browser: Chromium's fake
 * microphone plays a recording (silence, then "speech", then silence, looping), and
 * the voice socket is stood in for, so the test needs no speech provider. What runs
 * for real is the widget: detecting speech, recording it, sending it, playing the
 * reply, and never listening while it plays (its own voice would come back).
 */

const RATE = 16_000;

/** 16-bit mono PCM WAV of tone and silence segments: [seconds, amplitude]. */
function wav(segments: [number, number][]): Buffer {
  const samples = segments.flatMap(([seconds, amplitude]) =>
    Array.from({ length: Math.round(seconds * RATE) }, (_, i) =>
      // A voice-like mix of a few tones, wobbling in volume.
      Math.round(
        amplitude *
          32767 *
          (0.5 + 0.5 * Math.sin((2 * Math.PI * 4 * i) / RATE)) *
          (0.6 * Math.sin((2 * Math.PI * 180 * i) / RATE) +
            0.4 * Math.sin((2 * Math.PI * 420 * i) / RATE)),
      ),
    ),
  );
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, i) => data.writeInt16LE(sample, i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

// The visitor: 1.5 s of silence, 1.2 s talking, 3 s of silence, over and over.
const microphone = join(tmpdir(), 'dealership-e2e-microphone.wav');
writeFileSync(
  microphone,
  wav([
    [1.5, 0],
    [1.2, 0.5],
    [3, 0],
  ]),
);

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${microphone}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  },
});

/** The voice server: hears whatever was sent, and answers with `reply` seconds of audio. */
function fakeVoiceServer(ws: WebSocketRoute, reply: { seconds: number }) {
  const received: string[] = [];
  let turn = 0;
  ws.onMessage((message) => {
    if (typeof message !== 'string') {
      received.push(`audio:${message.length}`);
      turn++;
      const id = `msg-${turn}`;
      ws.send(
        JSON.stringify({
          event: 'heard',
          data: { id: `heard-${turn}`, role: 'USER', content: 'I need a car', createdAt: '' },
        }),
      );
      ws.send(
        JSON.stringify({
          event: 'reply',
          data: {
            message: {
              id,
              role: 'ASSISTANT',
              content: 'Happy to help. What do you drive now?',
              createdAt: '',
            },
            handedOff: false,
            speech: 'audio',
            locale: 'en',
          },
        }),
      );
      ws.send(
        JSON.stringify({
          event: 'audio',
          data: { replyId: id, index: 0, text: 'Happy to help.', mimeType: 'audio/wav' },
        }),
      );
      // Silent, so echo cancellation has nothing of it to remove from the microphone.
      ws.send(wav([[reply.seconds, 0]]));
      ws.send(JSON.stringify({ event: 'audio.end', data: { replyId: id } }));
      return;
    }
    const { event, data } = JSON.parse(message) as { event: string; data?: { mimeType?: string } };
    received.push(event === 'auth' ? `auth:${data?.mimeType?.split(';')[0]}` : event);
    if (event === 'auth')
      ws.send(JSON.stringify({ event: 'ready', data: { conversationId: 'c1', locale: 'en' } }));
  });
  return received;
}

test.describe('voice call from the widget', () => {
  test.beforeEach(async ({ page }) => {
    // The dealership offers a choice of chat or call (the e2e platform has no speech key).
    await page.route('**/chat/widget-config*', (route) =>
      route.fulfill({
        json: { dealershipName: 'Rallye Nissan', mode: 'ASK', color: '#151515', position: 'RIGHT' },
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
  });

  test('the visitor talks, the assistant answers aloud, and the call ends', async ({ page }) => {
    let received: string[] = [];
    await page.routeWebSocket(/\/chat\/voice$/, (ws) => {
      received = fakeVoiceServer(ws, { seconds: 0.5 });
    });
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Contact us' }).click();
    await page.getByRole('button', { name: 'Talk to our assistant' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    await expect(dialog.getByText('Listening… go ahead.')).toBeVisible();
    await expect(dialog.getByRole('textbox')).toBeHidden();

    // After the visitor stops talking, their words go to the server and the reply shows.
    await expect(dialog.locator('.msg.user')).toHaveText(/I need a car/, { timeout: 15_000 });
    await expect(dialog.locator('.msg.assistant .text').first()).toHaveText(
      'Happy to help. What do you drive now?',
    );
    expect(received[0]).toMatch(/^auth:audio\/(webm|ogg|mp4)$/);
    expect(received[1]).toMatch(/^audio:\d{3,}/);
    // The reply played: the visitor's turn again.
    await expect(dialog.getByText('Listening… go ahead.')).toBeVisible({ timeout: 10_000 });

    await dialog.getByRole('button', { name: 'Hang up' }).click();
    await expect(dialog.getByText('Call ended.')).toBeVisible();
    await expect(dialog.getByRole('textbox')).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Start a voice call with our assistant' }),
    ).toBeVisible();
    expect(received).toContain('hangup');
  });

  test('it never listens to itself: sound during a reply is ignored; Interrupt stops it', async ({
    page,
  }) => {
    let received: string[] = [];
    await page.routeWebSocket(/\/chat\/voice$/, (ws) => {
      // Longer than the visitor's silence: the microphone picks up sound while it plays,
      // as it would the speakers' echo.
      received = fakeVoiceServer(ws, { seconds: 8 });
    });
    await page.goto('/en/chat-demo');
    await page.getByRole('button', { name: 'Contact us' }).click();
    await page.getByRole('button', { name: 'Talk to our assistant' }).click();
    const dialog = page.getByRole('dialog', { name: 'Chat with us' });
    await expect(dialog.getByText('Speaking…')).toBeVisible({ timeout: 15_000 });
    // The loop's next "speech" plays during the reply: nothing is sent, nothing stops.
    await page.waitForTimeout(6_000);
    expect(received.filter((r) => r.startsWith('audio:'))).toHaveLength(1);
    expect(received).not.toContain('interrupt');
    await expect(dialog.getByText('Speaking…')).toBeVisible();

    await dialog.getByRole('button', { name: 'Interrupt' }).click();
    await expect(dialog.getByText('Listening… go ahead.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Interrupt' })).toBeHidden();
    expect(received).toContain('interrupt');
    // Then the visitor is heard again.
    await expect
      .poll(() => received.filter((r) => r.startsWith('audio:')).length, { timeout: 15_000 })
      .toBe(2);
    await dialog.getByRole('button', { name: 'Hang up' }).click();
  });
});
