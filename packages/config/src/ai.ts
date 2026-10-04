import type { AIModelOption, AIModelSettings, AIProvider } from '@dealership/types';

/**
 * `main` providers are the recommended ones, listed first in settings: OpenAI,
 * Anthropic and Groq. The others stay available.
 */
export const AI_PROVIDERS: readonly { id: AIProvider; label: string; main: boolean }[] = [
  { id: 'openai', label: 'OpenAI', main: true },
  { id: 'anthropic', label: 'Anthropic (Claude)', main: true },
  { id: 'groq', label: 'Groq', main: true },
  { id: 'google', label: 'Google (Gemini)', main: false },
  { id: 'mistral', label: 'Mistral', main: false },
];

const model = (
  provider: AIProvider,
  id: string,
  label: string,
  tier: AIModelOption['tier'],
  capabilities: Partial<
    Pick<AIModelOption, 'supportsTemperature' | 'supportsForcedToolChoice' | 'reasoning'>
  > = {},
): AIModelOption => ({
  id,
  provider,
  label,
  tier,
  supportsTemperature: capabilities.supportsTemperature ?? true,
  supportsForcedToolChoice: capabilities.supportsForcedToolChoice ?? true,
  reasoning: capabilities.reasoning ?? false,
});

/** Claude models with always-on adaptive thinking: no sampling parameters, no forced tool choice. */
const ADAPTIVE_CLAUDE = { supportsTemperature: false, supportsForcedToolChoice: false };

/** Models whose reasoning tokens count against the output limit (GPT-OSS). */
const REASONING = { reasoning: true };

/**
 * Models a dealership may pick: a fixed list, so settings can't name an arbitrary
 * or costly model. All of them support tool calling. Provider catalogs change
 * often: review this list when a provider retires or adds models. The first
 * entry of each provider is its default.
 */
export const AI_MODEL_CATALOG: readonly AIModelOption[] = [
  model('openai', 'gpt-4.1-mini', 'GPT-4.1 mini', 'balanced'),
  model('openai', 'gpt-4.1', 'GPT-4.1', 'best'),
  model('openai', 'gpt-4o-mini', 'GPT-4o mini', 'fast'),
  model('openai', 'gpt-4o', 'GPT-4o', 'balanced'),
  model('anthropic', 'claude-opus-5-5', 'Claude Opus 5.5', 'best', ADAPTIVE_CLAUDE),
  model('anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 'balanced', ADAPTIVE_CLAUDE),
  model('anthropic', 'claude-haiku-4-5', 'Claude Haiku 4.5', 'fast'),
  // Groq's production models with tool use (Llama 3.3 70B was retired in 2026).
  model('groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B', 'best', REASONING),
  model('groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B', 'fast', REASONING),
  model('google', 'gemini-2.5-flash', 'Gemini 2.5 Flash', 'balanced'),
  model('google', 'gemini-2.5-pro', 'Gemini 2.5 Pro', 'best'),
  model('mistral', 'mistral-large-latest', 'Mistral Large', 'best'),
  model('mistral', 'mistral-small-latest', 'Mistral Small', 'fast'),
];

export const DEFAULT_AI_SETTINGS: AIModelSettings = {
  provider: 'openai',
  model: 'gpt-4.1-mini',
  temperature: 0.2,
  maxOutputTokens: 800,
};

export const isAIProvider = (value: string): value is AIProvider =>
  AI_PROVIDERS.some((provider) => provider.id === value);

export const findAIModel = (provider: string, id: string): AIModelOption | undefined =>
  AI_MODEL_CATALOG.find((option) => option.provider === provider && option.id === id);

/** The first catalog model of a provider. */
export const defaultModelFor = (provider: AIProvider): AIModelOption =>
  AI_MODEL_CATALOG.find((option) => option.provider === provider)!;

/**
 * Agents that can have their own model (Stage 8.4): the router (and handoff
 * summaries), each specialist, and the follow-up agent (Phase 9).
 */
export const MODEL_AGENTS = ['ORCHESTRATOR', 'SALES', 'SERVICE', 'RECEPTION', 'FOLLOW_UP'] as const;
