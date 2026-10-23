import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatGroq } from '@langchain/groq';
import { DEFAULT_AI_SETTINGS, findAIModel } from '@dealership/config';
import type { AIModelSettings } from '@dealership/types';

export class AINotConfiguredError extends Error {
  constructor() {
    super('GROQ_API_KEY is not set; AI replies are unavailable');
    this.name = 'AINotConfiguredError';
  }
}

const TIMEOUT_MS = 30_000;

/**
 * Room for a reasoning model's (GPT-OSS) reasoning on top of the reply: without it,
 * the reasoning can use the whole limit and leave an empty or cut-off answer.
 */
const REASONING_HEADROOM_TOKENS = 4_000;

/** `provider:model`, as runs and fallback events record it. */
export const modelRef = (settings: Pick<AIModelSettings, 'model'>) => `groq:${settings.model}`;

/** A Groq chat model for these settings (from the environment). Tests pass a scripted model instead. */
export function createChatModel(settings: AIModelSettings, apiKey?: string): BaseChatModel {
  if (!apiKey) throw new AINotConfiguredError();
  const option = findAIModel(settings.model) ?? findAIModel(DEFAULT_AI_SETTINGS.model)!;
  return new ChatGroq({
    apiKey,
    model: option.id,
    temperature: settings.temperature,
    timeout: TIMEOUT_MS,
    ...(option.reasoning
      ? {
          // Low effort: a chat turn needs quick tool calls, not long deliberation.
          reasoningEffort: 'low' as const,
          maxTokens: settings.maxOutputTokens + REASONING_HEADROOM_TOKENS,
        }
      : { maxTokens: settings.maxOutputTokens }),
  });
}
