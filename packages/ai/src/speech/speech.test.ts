import { describe, expect, it } from 'vitest';
import { AINotConfiguredError } from '../models/chat-model.js';
import { canSpeak, isEcho, speakableText, speechPieces, synthesize, transcribe } from './speech.js';

interface Sent {
  url: string;
  auth: string;
  body: unknown;
}

/** A fake provider: records each request and answers from `respond`. */
function fakeFetch(respond: (url: string, body: unknown) => Response) {
  const sent: Sent[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    sent.push({ url, auth: (init.headers as Record<string, string>).Authorization!, body });
    return respond(url, body);
  }) as unknown as typeof fetch;
  return { sent, fetcher };
}

const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
const audio = (bytes: number[]) => new Response(new Uint8Array(bytes), { status: 200 });

describe('speech to text', () => {
  it('uses Groq Whisper with the dealership key, and drops what Whisper marks as noise', async () => {
    const { sent, fetcher } = fakeFetch(() =>
      json({
        language: 'french',
        segments: [
          { text: ' Je cherche un VUS', no_speech_prob: 0.01 },
          { text: ' pas cher.', no_speech_prob: 0.05 },
          { text: ' Merci.', no_speech_prob: 0.9 },
        ],
      }),
    );
    const result = await transcribe(new Uint8Array([1, 2]), 'audio/webm', { groq: 'gk' }, fetcher);
    expect(result).toEqual({ text: 'Je cherche un VUS pas cher.', locale: 'fr-CA' });
    expect(sent[0]!.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect(sent[0]!.auth).toBe('Bearer gk');
    const form = sent[0]!.body as FormData;
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
    expect((form.get('file') as File).name).toBe('speech.webm');
  });

  it('falls back to OpenAI, and needs one of the two keys', async () => {
    const { sent, fetcher } = fakeFetch(() => json({ text: ' Hello ', language: 'english' }));
    expect(await transcribe(new Uint8Array([1]), 'audio/ogg', { openai: 'ok' }, fetcher)).toEqual({
      text: 'Hello',
      locale: 'en',
    });
    expect(sent[0]!.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    await expect(
      transcribe(new Uint8Array([1]), 'audio/webm', { anthropic: 'x' }, fetcher),
    ).rejects.toBeInstanceOf(AINotConfiguredError);
  });

  it('fails on an HTTP error, without the key in the message', async () => {
    const { fetcher } = fakeFetch(() => new Response('nope', { status: 401 }));
    await expect(
      transcribe(new Uint8Array([1]), 'audio/webm', { groq: 'secret-key' }, fetcher),
    ).rejects.toThrow(/^groq \/audio\/transcriptions failed with HTTP 401$/);
  });
});

describe('text to speech', () => {
  it('reads markdown as speech: no marks, bullets or table rules', () => {
    expect(
      speakableText(
        [
          'Here are **two** options:',
          '- 2026 Kicks SV, $151 biweekly',
          '| Model | Payment |',
          '| --- | --- |',
          '| Sentra S | $160 |',
          'See [our hours](https://x.test).',
        ].join('\n'),
      ),
    ).toBe(
      'Here are two options: 2026 Kicks SV, $151 biweekly. Model, Payment. Sentra S, $160. See our hours.',
    );
  });

  it('cuts sentences of at most 200 characters, keeping amounts and rates whole', () => {
    expect(speechPieces('It is $275.72 biweekly at 9.99% APR. Want to book? Sure!')).toEqual([
      'It is $275.72 biweekly at 9.99% APR.',
      'Want to book?',
      'Sure!',
    ]);
    const long = `${'word '.repeat(30)}then, ${'more '.repeat(30)}end.`;
    const pieces = speechPieces(long);
    expect(pieces.every((piece) => piece.length <= 200)).toBe(true);
    expect(pieces.join(' ').replace(/\s+/g, ' ')).toBe(long.replace(/\s+/g, ' ').trim());
  });

  it('speaks English with Groq Orpheus, one WAV per sentence', async () => {
    const { sent, fetcher } = fakeFetch(() => audio([1, 2, 3]));
    const pieces = [];
    for await (const piece of synthesize(
      'Hi there. How can I help?',
      'en',
      { groq: 'gk' },
      fetcher,
    ))
      pieces.push(piece);
    expect(pieces.map((p) => [p.text, p.mimeType, [...p.audio]])).toEqual([
      ['Hi there.', 'audio/wav', [1, 2, 3]],
      ['How can I help?', 'audio/wav', [1, 2, 3]],
    ]);
    expect(sent[0]).toMatchObject({
      url: 'https://api.groq.com/openai/v1/audio/speech',
      body: { model: 'canopylabs/orpheus-v1-english', input: 'Hi there.', response_format: 'wav' },
    });
  });

  it('switches to OpenAI when Groq fails, and stays on it', async () => {
    const { sent, fetcher } = fakeFetch((url) =>
      url.includes('groq') ? new Response('terms not accepted', { status: 400 }) : audio([9]),
    );
    const pieces = [];
    for await (const piece of synthesize('One. Two.', 'en', { groq: 'gk', openai: 'ok' }, fetcher))
      pieces.push(piece);
    expect(pieces.map((p) => p.mimeType)).toEqual(['audio/mpeg', 'audio/mpeg']);
    expect(sent.map((s) => new URL(s.url).host)).toEqual([
      'api.groq.com',
      'api.openai.com',
      'api.openai.com',
    ]);
  });

  it('speaks French only with OpenAI: with Groq alone, the browser reads it', async () => {
    expect(canSpeak('fr-CA', { groq: 'gk' })).toBe(false);
    expect(canSpeak('fr-CA', { openai: 'ok' })).toBe(true);
    expect(canSpeak('en', { groq: 'gk' })).toBe(true);
    const { sent, fetcher } = fakeFetch(() => audio([5]));
    for await (const piece of synthesize('Bonjour.', 'fr-CA', { openai: 'ok' }, fetcher))
      expect(piece.mimeType).toBe('audio/mpeg');
    expect(sent[0]!.body).toMatchObject({ model: 'gpt-4o-mini-tts', input: 'Bonjour.' });
    await expect(
      synthesize('Bonjour.', 'fr-CA', { groq: 'gk' }, fetcher).next(),
    ).rejects.toBeInstanceOf(AINotConfiguredError);
  });
});

describe('echo of the assistant', () => {
  const spoken = [
    'Happy to help! The 2026 Kicks SV is $151 biweekly. Would you like to book a test drive?',
  ];

  it('recognizes the reply coming back through the microphone, even partly or misheard', () => {
    expect(isEcho('The 2026 Kicks SV is $151 biweekly. Would you like to book', spoken)).toBe(true);
    expect(isEcho('would you like to book a test drive', spoken)).toBe(true);
    expect(isEcho('Happy to help, the 2026 kicks SV is 151 biweekly', spoken)).toBe(true);
  });

  it("doesn't take the customer's own words for an echo", () => {
    expect(isEcho('Yes, book a test drive for Saturday morning please', spoken)).toBe(false);
    expect(isEcho('the 2026 Kicks?', spoken)).toBe(false);
    expect(isEcho('Is that the lowest price you can do on it?', spoken)).toBe(false);
    expect(isEcho('Yes please', spoken)).toBe(false);
    expect(isEcho('I would like to book a test drive', spoken)).toBe(false);
    // An answer that borrows the question's words.
    expect(
      isEcho('Je veux réserver un essai routier.', ['Voulez-vous réserver un essai routier?']),
    ).toBe(false);
    expect(isEcho('would you like to book a test drive', [])).toBe(false);
  });
});
