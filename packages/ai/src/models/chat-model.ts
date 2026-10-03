import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatOpenAI } from '@langchain/openai';
import { DEFAULT_AI_SETTINGS, isAIModel } from '@dealership/config';
import type { AIModelSettings } from '@dealership/types';

export class AINotConfiguredError extends Error {
  constructor() {
    super('No OpenAI API key is configured; AI replies are unavailable');
    this.name = 'AINotConfiguredError';
  }
}

/**
 * A dealership's settings merged over the defaults. Unknown models fall back to
 * the default and temperature is clamped, so stored values can't break a run.
 */
export function resolveModelSettings(stored?: Partial<AIModelSettings> | null): AIModelSettings {
  const model = stored?.model && isAIModel(stored.model) ? stored.model : DEFAULT_AI_SETTINGS.model;
  const temperature = Math.min(
    Math.max(stored?.temperature ?? DEFAULT_AI_SETTINGS.temperature, 0),
    1,
  );
  const maxOutputTokens = Math.min(
    Math.max(Math.round(stored?.maxOutputTokens ?? DEFAULT_AI_SETTINGS.maxOutputTokens), 50),
    4000,
  );
  return { model, temperature, maxOutputTokens };
}

/** The chat model for a dealership. Tests pass a fake model instead of calling this. */
export function createChatModel(
  settings: AIModelSettings,
  apiKey: string | undefined,
): BaseChatModel {
  if (!apiKey) throw new AINotConfiguredError();
  return new ChatOpenAI({
    apiKey,
    model: settings.model,
    temperature: settings.temperature,
    maxTokens: settings.maxOutputTokens,
    // Retries are the job queue's; a stuck call shouldn't hold a conversation.
    maxRetries: 1,
    timeout: 30_000,
  });
}
