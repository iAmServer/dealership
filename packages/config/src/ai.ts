import type { AIModelSettings } from '@dealership/types';

/** Models a dealership may pick. A fixed list, so settings can't name an arbitrary or costly model. */
export const AI_MODELS = ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'] as const;

export type AIModelName = (typeof AI_MODELS)[number];

export const DEFAULT_AI_SETTINGS: AIModelSettings = {
  model: 'gpt-4.1-mini',
  temperature: 0.2,
  maxOutputTokens: 800,
};

export const isAIModel = (value: string): value is AIModelName =>
  (AI_MODELS as readonly string[]).includes(value);
