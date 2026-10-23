import { describe, expect, it } from 'vitest';
import { AI_MODEL_CATALOG, DEFAULT_AI_SETTINGS, findAIModel } from './ai.js';

describe('AI model catalog', () => {
  it('lists each model once', () => {
    const ids = AI_MODEL_CATALOG.map((model) => model.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("defaults to Groq's most capable tool-use model", () => {
    expect(DEFAULT_AI_SETTINGS.model).toBe('openai/gpt-oss-120b');
    expect(findAIModel(DEFAULT_AI_SETTINGS.model)?.reasoning).toBe(true);
  });
});
