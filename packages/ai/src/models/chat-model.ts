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
  MODEL_AGENTS,
} from '@dealership/config';
import type {
  AgentModelOverride,
  AgentModelOverrides,
  AgentName,
  AIModelOption,
  AIModelSettings,
  AIProvider,
} from '@dealership/types';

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
 * Room for a reasoning model's (GPT-OSS) reasoning on top of the reply: without it,
 * the reasoning can use the whole limit and leave an empty or cut-off answer.
 */
const REASONING_HEADROOM_TOKENS = 4_000;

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

/** The per-agent overrides in effect: none when the dealership uses one model for everything. */
export const activeAgentOverrides = (
  row: { singleModel: boolean; agentModels: unknown } | null,
): unknown => (row?.singleModel ? undefined : row?.agentModels);

/**
 * Each agent's settings: its own provider and model when it has a valid override
 * whose provider is `available` (has a key), otherwise the dealership default.
 * Creativity and reply length always follow the default. Stored JSON is untrusted.
 */
export function resolveAgentModels(
  defaults: AIModelSettings,
  stored: unknown,
  available: (provider: AIProvider) => boolean,
): Record<AgentName, AIModelSettings> {
  const overrides = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  return Object.fromEntries(
    MODEL_AGENTS.map((agent) => {
      const override = overrides[agent] as Partial<AgentModelOverride> | undefined;
      const valid =
        override?.provider &&
        isAIProvider(override.provider) &&
        available(override.provider) &&
        override.model &&
        findAIModel(override.provider, override.model);
      return [
        agent,
        valid ? { ...defaults, provider: override.provider!, model: override.model! } : defaults,
      ];
    }),
  ) as Record<AgentName, AIModelSettings>;
}

/** Valid stored overrides only, for showing in settings. */
export function storedAgentOverrides(stored: unknown): AgentModelOverrides {
  const overrides = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  return Object.fromEntries(
    MODEL_AGENTS.flatMap((agent) => {
      const o = overrides[agent] as Partial<AgentModelOverride> | undefined;
      return o?.provider && isAIProvider(o.provider) && o.model && findAIModel(o.provider, o.model)
        ? [[agent, { provider: o.provider, model: o.model }]]
        : [];
    }),
  );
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
      return new ChatGroq({
        ...common,
        timeout: TIMEOUT_MS,
        ...(option.reasoning
          ? {
              // Low effort: a chat turn needs quick tool calls, not long deliberation.
              reasoningEffort: 'low' as const,
              maxTokens: settings.maxOutputTokens + REASONING_HEADROOM_TOKENS,
            }
          : { maxTokens: settings.maxOutputTokens }),
      });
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
