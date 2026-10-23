import type { Locale } from '@dealership/types';
import { AINotConfiguredError } from '../models/chat-model.js';

/**
 * Speech for voice calls (ADR-0009): speech-to-text (Whisper) and text-to-speech
 * (Orpheus) through Groq's OpenAI-compatible audio API, with the platform's key.
 * Orpheus speaks English only: in French the browser reads the reply itself.
 */

const BASE_URL = 'https://api.groq.com/openai/v1';
const TIMEOUT_MS = 20_000;
/** Orpheus takes at most 200 characters per request; shorter pieces also start playing sooner. */
export const MAX_SPEECH_CHARS = 200;
/** Whisper marks a segment as probably silence or noise above this. */
const NO_SPEECH = 0.6;

const TRANSCRIBE_MODEL = 'whisper-large-v3-turbo';

/** The voice of each language Groq speaks. */
const VOICES: Partial<Record<Locale, Record<string, string>>> = {
  en: { model: 'canopylabs/orpheus-v1-english', voice: 'hannah' },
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
  /** WAV audio. */
  audio: Uint8Array;
  mimeType: string;
}

interface WhisperResponse {
  text?: string;
  language?: string;
  segments?: { text: string; no_speech_prob?: number }[];
}

const LOCALE_OF: Record<string, Locale> = { english: 'en', en: 'en', french: 'fr-CA', fr: 'fr-CA' };

async function call(apiKey: string, path: string, init: RequestInit, fetcher: FetchLike) {
  const response = await fetcher(`${BASE_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${apiKey}`, ...init.headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`groq ${path} failed with HTTP ${response.status}`);
  return response;
}

/**
 * What the customer said. Segments Whisper itself marks as probably not speech
 * are dropped, so a cough or a silence doesn't become "Thank you." to the agent.
 */
export async function transcribe(
  audio: Uint8Array,
  mimeType: string,
  apiKey: string | undefined,
  fetcher: FetchLike = fetch,
): Promise<Transcript> {
  if (!apiKey) throw new AINotConfiguredError();
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), `speech.${extensionOf(mimeType)}`);
  form.append('model', TRANSCRIBE_MODEL);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  const response = await call(
    apiKey,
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

/** Whether a voice speaks this language; without one the browser reads the reply. */
export function canSpeak(locale: Locale, apiKey: string | undefined): boolean {
  return !!apiKey && !!VOICES[locale];
}

/**
 * The reply as audio, one piece per sentence (at most 200 characters), in order,
 * so the first sentence plays while the next is made.
 */
export async function* synthesize(
  text: string,
  locale: Locale,
  apiKey: string | undefined,
  fetcher: FetchLike = fetch,
): AsyncGenerator<SpokenPiece> {
  const voice = VOICES[locale];
  if (!apiKey || !voice) throw new AINotConfiguredError();
  for (const piece of speechPieces(text)) {
    const response = await call(
      apiKey,
      '/audio/speech',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...voice, input: piece, response_format: 'wav' }),
      },
      fetcher,
    );
    yield {
      text: piece,
      audio: new Uint8Array(await response.arrayBuffer()),
      mimeType: 'audio/wav',
    };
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
