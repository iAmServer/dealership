import type { Locale } from '@dealership/types';
import { AINotConfiguredError, type AIProviderKeys } from '../models/chat-model.js';

/**
 * Speech for voice calls (ADR-0009): speech-to-text and text-to-speech through
 * the providers' OpenAI-compatible audio APIs, with the dealership's keys. Groq
 * first (Whisper; Orpheus voices, English only), else OpenAI. A language no
 * configured voice speaks returns nothing, and the browser reads the reply itself.
 */

const TIMEOUT_MS = 20_000;
/** Orpheus takes at most 200 characters per request; shorter pieces also start playing sooner. */
export const MAX_SPEECH_CHARS = 200;
/** Whisper marks a segment as probably silence or noise above this. */
const NO_SPEECH = 0.6;

interface SpeechEndpoint {
  provider: 'groq' | 'openai';
  baseUrl: string;
}
const GROQ: SpeechEndpoint = { provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1' };
const OPENAI: SpeechEndpoint = { provider: 'openai', baseUrl: 'https://api.openai.com/v1' };

const TRANSCRIBE_MODEL = { groq: 'whisper-large-v3-turbo', openai: 'whisper-1' } as const;

/** One voice per language and provider. Groq's voices are English only. */
const VOICES: Record<Locale, { endpoint: SpeechEndpoint; body: Record<string, string> }[]> = {
  en: [
    { endpoint: GROQ, body: { model: 'canopylabs/orpheus-v1-english', voice: 'hannah' } },
    { endpoint: OPENAI, body: { model: 'gpt-4o-mini-tts', voice: 'coral' } },
  ],
  'fr-CA': [
    {
      endpoint: OPENAI,
      body: {
        model: 'gpt-4o-mini-tts',
        voice: 'coral',
        instructions: 'Speak Canadian French with a natural Québec accent, warmly and clearly.',
      },
    },
  ],
};

export type FetchLike = typeof fetch;

export interface Transcript {
  text: string;
  /** The language Whisper heard, when it is one the platform speaks. */
  locale?: Locale;
}

export interface SpokenPiece {
  /** What this piece says. */
  text: string;
  /** WAV (Groq) or MP3 (OpenAI) audio. */
  audio: Uint8Array;
  mimeType: string;
}

interface WhisperResponse {
  text?: string;
  language?: string;
  segments?: { text: string; no_speech_prob?: number }[];
}

const LOCALE_OF: Record<string, Locale> = { english: 'en', en: 'en', french: 'fr-CA', fr: 'fr-CA' };

async function call(
  endpoint: SpeechEndpoint,
  key: string,
  path: string,
  init: RequestInit,
  fetcher: FetchLike,
) {
  const response = await fetcher(`${endpoint.baseUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok)
    throw new Error(`${endpoint.provider} ${path} failed with HTTP ${response.status}`);
  return response;
}

/**
 * What the customer said. Segments Whisper itself marks as probably not speech
 * are dropped, so a cough or a silence doesn't become "Thank you." to the agent.
 */
export async function transcribe(
  audio: Uint8Array,
  mimeType: string,
  keys: AIProviderKeys,
  fetcher: FetchLike = fetch,
): Promise<Transcript> {
  const endpoint = keys.groq ? GROQ : keys.openai ? OPENAI : undefined;
  if (!endpoint) throw new AINotConfiguredError('groq');
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), `speech.${extensionOf(mimeType)}`);
  form.append('model', TRANSCRIBE_MODEL[endpoint.provider]);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  const response = await call(
    endpoint,
    keys[endpoint.provider]!,
    '/audio/transcriptions',
    { method: 'POST', body: form },
    fetcher,
  );
  const result = (await response.json()) as WhisperResponse;
  const text = result.segments
    ? result.segments
        .filter((segment) => (segment.no_speech_prob ?? 0) < NO_SPEECH)
        .map((segment) => segment.text)
        .join('')
    : (result.text ?? '');
  return { text: text.trim(), locale: LOCALE_OF[result.language?.toLowerCase() ?? ''] };
}

function extensionOf(mimeType: string): string {
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  if (mimeType.includes('wav')) return 'wav';
  return 'webm';
}

/** Whether a configured voice speaks this language; without one the browser reads the reply. */
export function canSpeak(locale: Locale, keys: AIProviderKeys): boolean {
  return VOICES[locale].some((voice) => keys[voice.endpoint.provider]);
}

/**
 * The reply as audio, one piece per sentence (at most 200 characters), in order,
 * so the first sentence plays while the next is made. A voice that fails is
 * skipped for the next one in the list; with none left, it throws.
 */
export async function* synthesize(
  text: string,
  locale: Locale,
  keys: AIProviderKeys,
  fetcher: FetchLike = fetch,
): AsyncGenerator<SpokenPiece> {
  const voices = VOICES[locale].filter((voice) => keys[voice.endpoint.provider]);
  if (!voices.length) throw new AINotConfiguredError(locale === 'en' ? 'groq' : 'openai');
  let current = 0;
  for (const piece of speechPieces(text)) {
    for (;;) {
      const voice = voices[current];
      if (!voice) throw new Error('No voice could speak the reply');
      try {
        const format = voice.endpoint.provider === 'groq' ? 'wav' : 'mp3';
        const response = await call(
          voice.endpoint,
          keys[voice.endpoint.provider]!,
          '/audio/speech',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...voice.body, input: piece, response_format: format }),
          },
          fetcher,
        );
        yield {
          text: piece,
          audio: new Uint8Array(await response.arrayBuffer()),
          mimeType: format === 'wav' ? 'audio/wav' : 'audio/mpeg',
        };
        break;
      } catch (error) {
        current++;
        if (!voices[current]) throw error;
      }
    }
  }
}

/**
 * The reply as it is said: markdown marks, bullets and table rules removed, a
 * table row read as a sentence.
 */
export function speakableText(markdown: string): string {
  return markdown
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line))
    .map((line) =>
      line
        .replace(
          /^\s*\|(.*)\|\s*$/,
          (_, cells: string) =>
            `${cells
              .split('|')
              .map((c) => c.trim())
              .filter(Boolean)
              .join(', ')}.`,
        )
        .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim(),
    )
    .filter(Boolean)
    .map((line) => (/[.!?:;…]$/.test(line) ? line : `${line}.`))
    .join(' ');
}

/** Sentences of at most 200 characters; a longer sentence is cut at a comma, else a space. */
export function speechPieces(text: string, max = MAX_SPEECH_CHARS): string[] {
  // A sentence ends at punctuation followed by a space: "$275.72" and "9.99%" stay whole.
  const sentences = speakableText(text).split(/(?<=[.!?…]["”»)]?)\s+/);
  const pieces: string[] = [];
  for (const sentence of sentences.map((s) => s.trim()).filter(Boolean)) {
    let rest = sentence;
    while (rest.length > max) {
      const window = rest.slice(0, max);
      const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '));
      const at =
        cut > max / 3 ? cut + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : max;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) pieces.push(rest);
  }
  return pieces;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .match(/[a-z0-9]+/g) ?? [];
const trigrams = (list: string[]) =>
  list.slice(0, -2).map((word, i) => `${word} ${list[i + 1]} ${list[i + 2]}`);

/**
 * Whether what was heard is mostly the assistant's own recent words, picked up by
 * the microphone from the speakers: nearly all its three-word runs come from a reply
 * just spoken. A customer repeating a few words back ("the 2026 Kicks?") isn't.
 */
export function isEcho(heard: string, spoken: readonly string[]): boolean {
  const said = trigrams(words(heard));
  if (said.length < 2) return false;
  const replies = new Set(spoken.flatMap((reply) => trigrams(words(reply))));
  // Speech recognition of a synthetic voice is near word for word: a customer answer
  // borrowing the question's words ("I would like to book a test drive") stays below.
  return said.filter((gram) => replies.has(gram)).length / said.length >= 0.8;
}
