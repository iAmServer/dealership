import {
  canSpeak,
  synthesize,
  transcribe,
  type SpokenPiece,
  type Transcript,
} from '@dealership/ai';
import type { Locale } from '@dealership/types';

/** Speech for voice calls (ADR-0009); tests replace it. */
export const SPEECH_ENGINE = Symbol('SPEECH_ENGINE');

export interface SpeechEngine {
  transcribe(audio: Uint8Array, mimeType: string, apiKey?: string): Promise<Transcript>;
  synthesize(text: string, locale: Locale, apiKey?: string): AsyncIterable<SpokenPiece>;
  canSpeak(locale: Locale, apiKey?: string): boolean;
}

export const DEFAULT_SPEECH_ENGINE: SpeechEngine = {
  transcribe: (audio, mimeType, apiKey) => transcribe(audio, mimeType, apiKey),
  synthesize: (text, locale, apiKey) => synthesize(text, locale, apiKey),
  canSpeak,
};

/** Calls can be answered with the platform's Groq key (speech-to-text). */
export const voiceAvailable = (apiKey?: string): boolean => Boolean(apiKey);
