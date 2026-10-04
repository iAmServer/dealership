import { describe, expect, it } from 'vitest';
import { AI_MODEL_CATALOG, AI_PROVIDERS, defaultModelFor } from './ai.js';

describe('AI model catalog', () => {
  it('lists each model once per provider', () => {
    const refs = AI_MODEL_CATALOG.map((model) => `${model.provider}:${model.id}`);
    expect(new Set(refs).size).toBe(refs.length);
  });

  it('gives every provider at least one model', () => {
    for (const { id } of AI_PROVIDERS) expect(defaultModelFor(id)).toBeDefined();
  });

  it('makes OpenAI, Anthropic and Groq the main providers, listed first', () => {
    expect(AI_PROVIDERS.filter((p) => p.main).map((p) => p.id)).toEqual([
      'openai',
      'anthropic',
      'groq',
    ]);
    expect(AI_PROVIDERS.findIndex((p) => !p.main)).toBe(3);
  });

  it('defaults Groq to its most capable tool-use model', () => {
    expect(defaultModelFor('groq').id).toBe('openai/gpt-oss-120b');
  });
});
