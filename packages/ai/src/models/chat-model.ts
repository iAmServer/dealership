import { ChatAnthropic } from '@langchain/anthropic';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatGroq } from '@langchain/groq';
import { ChatMistralAI } from '@langchain/mistralai';
import { ChatOpenAI } from '@langchain/openai';
import {
  DEFAULT_AI_SETTINGS,
  defaultModelFor,
  findAIModel,
  isAIProvider,
} from '@dealership/config';
import type { AIModelOption, AIModelSettings, AIProvider } from '@dealership/types';

export class AINotConfiguredError extends Error {
  constructor(readonly provider: AIProvider) {
    super(`No API key is configured for ${provider}; AI replies are unavailable`);
    this.name = 'AINotConfiguredError';
  }
}

/** Platform API keys per provider (env); a provider without a key can't be used. */
export type AIProviderKeys = Partial<Record<AIProvider, string>>;

const TIMEOUT_MS = 30_000;
/**
 * Claude models that think adaptively count thinking against `max_tokens`, so the
 * cap must leave room beyond the reply itself; reply length is steered by the prompt.
 */
const THINKING_MAX_TOKENS = 16_000;

/**
 * A dealership's stored settings merged over the defaults. An unknown provider or
 * a model that isn't in that provider's catalog falls back, and numbers are
 * clamped, so stored values can never break a run.
 */
export function resolveModelSettings(stored?: Partial<AIModelSettings> | null): AIModelSettings {
  const provider =
    stored?.provider && isAIProvider(stored.provider)
      ? stored.provider
      : DEFAULT_AI_SETTINGS.provider;
  const model =
    stored?.model && findAIModel(provider, stored.model)
      ? stored.model
      : provider === DEFAULT_AI_SETTINGS.provider
        ? DEFAULT_AI_SETTINGS.model
        : defaultModelFor(provider).id;
  const temperature = Math.min(
    Math.max(stored?.temperature ?? DEFAULT_AI_SETTINGS.temperature, 0),
    1,
  );
  const maxOutputTokens = Math.min(
    Math.max(Math.round(stored?.maxOutputTokens ?? DEFAULT_AI_SETTINGS.maxOutputTokens), 50),
    4000,
  );
  return { provider, model, temperature, maxOutputTokens };
}

function anthropicModel(option: AIModelOption, settings: AIModelSettings, apiKey: string) {
  if (option.supportsTemperature)
    return new ChatAnthropic({
      apiKey,
      model: option.id,
      temperature: settings.temperature,
      maxTokens: settings.maxOutputTokens,
      maxRetries: 1,
    });
  // Adaptive-thinking models: no sampling parameters. Server-side fallback re-runs a
  // policy-declined request on a suitable model inside the same call.
  return new ChatAnthropic({
    apiKey,
    model: option.id,
    maxTokens: THINKING_MAX_TOKENS,
    maxRetries: 1,
    betas: ['server-side-fallback-2026-07-01'],
    invocationKwargs: { fallbacks: 'default' },
  });
}

/** The chat model for a dealership's settings. Tests pass a scripted model instead. */
export function createChatModel(settings: AIModelSettings, keys: AIProviderKeys): BaseChatModel {
  const option =
    findAIModel(settings.provider, settings.model) ?? defaultModelFor(settings.provider);
  const apiKey = keys[settings.provider];
  if (!apiKey) throw new AINotConfiguredError(settings.provider);
  const common = { apiKey, model: option.id, temperature: settings.temperature };
  switch (settings.provider) {
    case 'openai':
      return new ChatOpenAI({
        ...common,
        maxTokens: settings.maxOutputTokens,
        maxRetries: 1,
        timeout: TIMEOUT_MS,
      });
    case 'anthropic':
      return anthropicModel(option, settings, apiKey);
    case 'groq':
      return new ChatGroq({ ...common, maxTokens: settings.maxOutputTokens, timeout: TIMEOUT_MS });
    case 'google':
      return new ChatGoogleGenerativeAI({
        ...common,
        maxOutputTokens: settings.maxOutputTokens,
        maxRetries: 1,
      });
    case 'mistral':
      return new ChatMistralAI({ ...common, maxTokens: settings.maxOutputTokens, maxRetries: 1 });
  }
}
