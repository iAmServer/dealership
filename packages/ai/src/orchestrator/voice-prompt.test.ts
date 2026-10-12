import { describe, expect, it } from 'vitest';
import type { DealershipAgentStateType } from '../agent/state.js';
import { getPrompt } from '../prompts/library.js';
import { systemPrompt, type OrchestratorRuntime } from './runtime.js';

const runtime = { dealershipName: 'Rallye Nissan', staffLocale: 'en' } as OrchestratorRuntime;
const state = (spoken: boolean) =>
  ({ locale: 'en', spoken, personRequested: false }) as DealershipAgentStateType;

describe('voice calls', () => {
  it('tells the agent a spoken turn is read aloud, and only on spoken turns', () => {
    const voice = getPrompt('channel.voice').text;
    expect(systemPrompt(state(true), runtime, 'RECEPTION')).toContain(voice);
    expect(systemPrompt(state(false), runtime, 'RECEPTION')).not.toContain(voice);
    expect(voice).toMatch(/No markdown, lists, tables/);
  });
});
