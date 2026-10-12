import {
  canSpeak,
  synthesize,
  transcribe,
  type AIProviderKeys,
  type SpokenPiece,
  type Transcript,
} from '@dealership/ai';
import type { Locale } from '@dealership/types';

/** Speech for voice calls (ADR-0009); tests replace it. */
export const SPEECH_ENGINE = Symbol('SPEECH_ENGINE');

export interface SpeechEngine {
  transcribe(audio: Uint8Array, mimeType: string, keys: AIProviderKeys): Promise<Transcript>;
  synthesize(text: string, locale: Locale, keys: AIProviderKeys): AsyncIterable<SpokenPiece>;
  canSpeak(locale: Locale, keys: AIProviderKeys): boolean;
}

export const DEFAULT_SPEECH_ENGINE: SpeechEngine = {
  transcribe: (audio, mimeType, keys) => transcribe(audio, mimeType, keys),
  synthesize: (text, locale, keys) => synthesize(text, locale, keys),
  canSpeak,
};

/** Calls can be answered with a speech-to-text key: Groq or OpenAI. */
export const voiceAvailable = (keys: AIProviderKeys): boolean => Boolean(keys.groq || keys.openai);
