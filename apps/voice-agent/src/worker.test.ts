import { SPOKEN_DISCLOSURE, SPOKEN_FALLBACK, type SpokenContext } from '@dealership/ai';
import type { ToolResult } from '@dealership/types';
import { initializeLogger } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import { OrpheusTTS, ORPHEUS_SAMPLE_RATE, parseWav } from './orpheus.js';
import { spokenGuard } from './spoken-guard.js';
import { VoiceApi, VoiceApiError } from './voice-api.js';

initializeLogger({ pretty: false, level: 'silent' });

/** A WAV as Groq sends it: fmt, a LIST chunk, then data of unknown size. */
function wav(samples: number, { sampleRate = ORPHEUS_SAMPLE_RATE, streamed = true } = {}) {
  const data = new Uint8Array(samples * 2).map((_, i) => i % 256);
  const list = new Uint8Array(
    [...'LIST'].map((c) => c.charCodeAt(0)).concat([4, 0, 0, 0, 1, 2, 3, 4]),
  );
  const header = new ArrayBuffer(36);
  const view = new DataView(header);
  const ascii = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 0xffffffff, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  const dataHeader = new DataView(new ArrayBuffer(8));
  [...'data'].forEach((c, i) => dataHeader.setUint8(i, c.charCodeAt(0)));
  dataHeader.setUint32(4, streamed ? 0xffffffff : data.byteLength, true);
  return new Uint8Array([
    ...new Uint8Array(header),
    ...list,
    ...new Uint8Array(dataHeader.buffer),
    ...data,
  ]);
}

describe('parseWav', () => {
  it('finds the PCM after a LIST chunk, with a streamed size', () => {
    const pcm = parseWav(wav(100));
    expect(pcm).toMatchObject({ sampleRate: 24_000, channels: 1, bitsPerSample: 16 });
    expect(pcm.data.byteLength).toBe(200);
    expect(parseWav(wav(10, { streamed: false })).data.byteLength).toBe(20);
  });

  it('refuses what is not a PCM WAV', () => {
    expect(() => parseWav(new TextEncoder().encode('{"error":"nope"}'))).toThrow('Not a WAV');
  });
});

describe('OrpheusTTS', () => {
  it('asks Orpheus for each piece under 200 characters and streams the audio as frames', async () => {
    const fetchFn = vi.fn(async () => new Response(wav(2_400)));
    const voice = new OrpheusTTS({ apiKey: 'gsk-test', voice: 'hannah', fetch: fetchFn });
    const long = `[warmly] ${'This sentence keeps going, and going, '.repeat(7)}until it ends.`;
    const frames = [];
    for await (const audio of voice.synthesize(long)) frames.push(audio);
    expect(fetchFn.mock.calls.length).toBeGreaterThan(1);
    for (const [, init] of fetchFn.mock.calls as unknown as [string, RequestInit][]) {
      const body = JSON.parse(String(init.body)) as { input: string; response_format: string };
      expect(body.input.length).toBeLessThanOrEqual(200);
      expect(body.response_format).toBe('wav');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer gsk-test');
    }
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.at(-1)!.final).toBe(true);
    expect(frames.every((audio) => audio.frame.sampleRate === ORPHEUS_SAMPLE_RATE)).toBe(true);
  });

  it('fails on an error from Groq instead of playing silence', async () => {
    const fetchFn = vi.fn(async () => new Response('rate limited', { status: 429 }));
    const voice = new OrpheusTTS({ apiKey: 'k', voice: 'hannah', fetch: fetchFn });
    const errors: Error[] = [];
    voice.on('error', ({ error }) => errors.push(error));
    const stream = voice.synthesize('Hello there.', {
      maxRetry: 0,
      retryIntervalMs: 0,
      timeoutMs: 1000,
    });
    const frames = [];
    try {
      for await (const audio of stream) frames.push(audio);
    } catch {
      // The session hears about it through the error event.
    }
    expect(frames).toEqual([]);
    expect(errors.map((error) => error.message).join()).toMatch(/429/);
  });
});

async function guard(chunks: (string | symbol)[], context: SpokenContext) {
  const findings: unknown[] = [];
  const out: string[] = [];
  const stream = new ReadableStream<string | symbol>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  }).pipeThrough(
    spokenGuard(
      () => context,
      (finding) => findings.push(finding),
    ),
  );
  for await (const chunk of stream) if (typeof chunk === 'string') out.push(chunk);
  return { text: out.join('').trim(), findings };
}

const quote: ToolResult = {
  tool: 'calculatePayment',
  ok: true,
  data: {
    vehicle: '2026 Nissan Rogue SV',
    payment: 275.72,
    frequency: 'biweekly',
    termMonths: 84,
    apr: 6.99,
    down: 0,
    numberOfPayments: 182,
    onApprovedCredit: true,
    estimate: true,
  },
};

describe('spokenGuard', () => {
  it('lets tool numbers through as the model streams them, and adds the disclosure', async () => {
    const { text, findings } = await guard(['[cheerful] It is $27', '5.72 every two', ' weeks. '], {
      results: [quote],
      customerMessages: [],
    });
    // No tag on a sentence with a number.
    expect(text).toBe(`It is $275.72 every two weeks. ${SPOKEN_DISCLOSURE}`);
    expect(findings).toEqual([]);
  });

  it('replaces a sentence with an invented number, once per reply', async () => {
    const { text, findings } = await guard(
      ['Sure. It would be about $410 a month. ', 'Or maybe $380 a month. Want to see it?'],
      { results: [], customerMessages: [] },
    );
    expect(text).toBe(`Sure. ${SPOKEN_FALLBACK.UNBACKED_PRICE} Want to see it?`);
    expect(findings).toHaveLength(2);
  });

  it('keeps one vocal tag per reply and never on numbers', async () => {
    const { text } = await guard(['[warmly] Great. [cheerful] Love that one. [calmly] No rush.'], {
      results: [],
      customerMessages: [],
    });
    expect(text).toBe('[warmly] Great. Love that one. No rush.');
  });

  it('refuses promises of approval', async () => {
    const { text } = await guard(["You're approved, congrats!"], {
      results: [],
      customerMessages: [],
    });
    expect(text).toBe(SPOKEN_FALLBACK.PROMISED_APPROVAL);
  });
});

describe('VoiceApi', () => {
  it('calls the internal routes for its call, with the secret', async () => {
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ handedOff: false, limited: false })),
    );
    const api = new VoiceApi('http://api.test/', 'secret', 'call 1', fetchFn);
    await api.turn('USER', 'Hi');
    expect(fetchFn).toHaveBeenCalledWith(
      'http://api.test/internal/voice/calls/call%201/turns',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'USER', content: 'Hi' }),
      }),
    );
  });

  it('turns a refused request into an error', async () => {
    const api = new VoiceApi(
      'http://api.test',
      's',
      'c',
      async () => new Response('', { status: 404 }),
    );
    await expect(api.context()).rejects.toBeInstanceOf(VoiceApiError);
  });
});
