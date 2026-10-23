import type { AIModelOption, AIModelSettings } from '@dealership/types';

/**
 * Groq models the platform may run (the only chat provider): a fixed list, so the
 * environment can't name an arbitrary model. All of them support tool calling.
 * Groq's catalog changes often: review this list when it retires or adds models.
 * The first entry is the default.
 */
export const AI_MODEL_CATALOG: readonly AIModelOption[] = [
  // Groq's production models with tool use (Llama 3.3 70B was retired in 2026).
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', reasoning: true },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', reasoning: true },
];

export const AI_MODEL_IDS = AI_MODEL_CATALOG.map((option) => option.id) as [string, ...string[]];

export const DEFAULT_AI_SETTINGS: AIModelSettings = {
  model: AI_MODEL_CATALOG[0]!.id,
  temperature: 0.2,
  maxOutputTokens: 800,
};

export const findAIModel = (id: string): AIModelOption | undefined =>
  AI_MODEL_CATALOG.find((option) => option.id === id);

/**
 * Agents that can have their own model (Stage 8.4): the router (and handoff
 * summaries), each specialist, and the follow-up agent (Phase 9).
 */
export const MODEL_AGENTS = ['ORCHESTRATOR', 'SALES', 'SERVICE', 'RECEPTION', 'FOLLOW_UP'] as const;
