import { END, START, StateGraph } from '@langchain/langgraph';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AINotConfiguredError,
  createChatModel,
  resolveAgentModels,
  resolveModelSettings,
  storedAgentOverrides,
} from '../models/chat-model.js';
import { getPrompt, PROMPTS, UnknownPromptError } from '../prompts/library.js';
import {
  languageInstruction,
  promptRef,
  PromptVariableError,
  renderPrompt,
} from '../prompts/prompt.js';
import { detectMessageLanguage, resolveConversationLocale } from './language.js';
import { DealershipAgentState, ScopeViolationError, threadIdFor } from './state.js';

const start = {
  dealershipId: 'dealer-a',
  conversationId: 'conv-1',
  channel: 'WEB_CHAT' as const,
  locale: 'fr-CA' as const,
  messages: [{ role: 'user' as const, content: 'Bonjour', createdAt: '2026-10-03T12:00:00Z' }],
};

describe('DealershipAgentState', () => {
  it('appends messages and tool results, merges collected information, and stays JSON-serializable', async () => {
    const graph = new StateGraph(DealershipAgentState)
      .addNode('collect', () => ({
        collectedInformation: { firstName: 'Marie' },
        toolResults: [{ tool: 'searchInventory', ok: true, data: { count: 3 } }],
      }))
      .addNode('reply', () => ({
        collectedInformation: { phone: '+15065550100' },
        messages: [
          {
            role: 'assistant' as const,
            content: 'Bonjour Marie!',
            createdAt: '2026-10-03T12:00:01Z',
          },
        ],
        response: 'Bonjour Marie!',
      }))
      .addEdge(START, 'collect')
      .addEdge('collect', 'reply')
      .addEdge('reply', END)
      .compile();

    const state = await graph.invoke(start);
    expect(state.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(state.collectedInformation).toEqual({ firstName: 'Marie', phone: '+15065550100' });
    expect(state).toMatchObject({
      dealershipId: 'dealer-a',
      requiresHuman: false,
      locale: 'fr-CA',
    });
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });

  it('refuses a node that tries to change the dealership or conversation', async () => {
    const graph = new StateGraph(DealershipAgentState)
      .addNode('hijack', () => ({ dealershipId: 'dealer-b' }))
      .addEdge(START, 'hijack')
      .addEdge('hijack', END)
      .compile();
    await expect(graph.invoke(start)).rejects.toBeInstanceOf(ScopeViolationError);
  });

  it('prefixes thread ids with the dealership', () => {
    expect(threadIdFor('dealer-a', 'conv-1')).toBe('dealer-a:conv-1');
  });
});

describe('conversation language', () => {
  it('detects short chat messages in either language', () => {
    expect(detectMessageLanguage('Bonjour')).toBe('fr-CA');
    expect(detectMessageLanguage('Avez-vous un Rogue en stock?')).toBe('fr-CA');
    expect(detectMessageLanguage('Hi there')).toBe('en');
    expect(detectMessageLanguage('How much is the Kicks?')).toBe('en');
    expect(detectMessageLanguage('ok')).toBeUndefined();
    expect(detectMessageLanguage('1N4BL4BV5LC123456')).toBeUndefined();
  });

  it('starts in the detected language, follows a switch, and keeps it for ambiguous messages', () => {
    let locale = resolveConversationLocale({ message: 'Bonjour!', fallback: 'en' });
    expect(locale).toBe('fr-CA');
    locale = resolveConversationLocale({ current: locale, message: '👍', fallback: 'en' });
    expect(locale).toBe('fr-CA');
    locale = resolveConversationLocale({
      current: locale,
      message: 'Actually, can we continue in English please?',
      fallback: 'en',
    });
    expect(locale).toBe('en');
  });

  it('uses the page language when the first message gives no clue', () => {
    expect(resolveConversationLocale({ message: 'Rogue SV 2024', fallback: 'fr-CA' })).toBe(
      'fr-CA',
    );
  });
});

describe('prompts', () => {
  /**
   * Published prompt versions are immutable: changing one's text must fail here.
   * Add a new version instead (and its hash below).
   */
  const PUBLISHED: Record<string, string> = {
    'assistant.base@v1': 'ebdf7bd0cd49fd5c',
    'orchestrator.router@v1': '7ab81bb583a627ff',
    'orchestrator.router@v2': '56ccda7711652437',
    'reception.triage@v1': 'c8c1042a69cb12a4',
    'agent.sales@v1': 'd90f1d897a78515f',
    'agent.sales@v2': '7e8b9927e3b509b0',
    'agent.sales@v3': '0af84f2ef70d68ac',
    'agent.sales@v4': '1c6761e141b7a612',
    'agent.sales@v5': '8c7b0f78b6558744',
    'handoff.person@v1': '2ffce1775a93cace',
    'channel.voice@v1': '7e3f3dcc6abf8f36',
    'sales.requirements@v1': 'df282ddabc14f858',
    'agent.service@v1': 'b2114e3f895d81d6',
    'agent.service@v2': '171ad275aec14b20',
    'agent.service@v3': 'bca4113b362341ba',
    'service.intake@v1': '1f12caf6922e52ed',
    'agent.reception@v1': '941915b1e681e36e',
    'agent.reception@v2': '675dc654e8d30526',
    'handoff.summary@v1': '3ee57c26b4c69ca2',
    'follow-up.draft@v1': '44f11471e3d43371',
  };

  it('never changes a published version', () => {
    const hashes = Object.fromEntries(
      PROMPTS.map((p) => [
        promptRef(p),
        createHash('sha256').update(p.text).digest('hex').slice(0, 16),
      ]),
    );
    expect(hashes).toEqual(PUBLISHED);
  });

  it('has one entry per id and version', () => {
    const refs = PROMPTS.map(promptRef);
    expect(new Set(refs).size).toBe(refs.length);
  });

  it('renders with every variable, and refuses a missing one', () => {
    const prompt = getPrompt('assistant.base');
    const text = renderPrompt(prompt, {
      dealershipName: 'Rallye Nissan',
      languageInstruction: languageInstruction('fr-CA'),
    });
    expect(text).toContain('Rallye Nissan');
    expect(text).toContain('Canadian French');
    expect(text).not.toMatch(/\{\w+\}/);
    expect(() => renderPrompt(prompt, { dealershipName: 'X' })).toThrow(PromptVariableError);
  });

  it('returns the latest or a requested version', () => {
    expect(getPrompt('orchestrator.router').version).toBe(2);
    expect(getPrompt('orchestrator.router', 1).version).toBe(1);
    expect(() => getPrompt('orchestrator.router', 99)).toThrow(UnknownPromptError);
    expect(() => getPrompt('nope')).toThrow(UnknownPromptError);
  });
});

describe('model settings', () => {
  it('merges stored settings over defaults and falls back for unknown providers or models', () => {
    expect(resolveModelSettings(null)).toEqual({
      provider: 'openai',
      model: 'gpt-4.1-mini',
      temperature: 0.2,
      maxOutputTokens: 800,
    });
    expect(
      resolveModelSettings({
        provider: 'openai',
        model: 'gpt-4o',
        temperature: 7,
        maxOutputTokens: 1,
      }),
    ).toEqual({ provider: 'openai', model: 'gpt-4o', temperature: 1, maxOutputTokens: 50 });
    expect(resolveModelSettings({ model: 'some-expensive-model' }).model).toBe('gpt-4.1-mini');
    // A model from another provider isn't accepted: the provider's default is used.
    expect(resolveModelSettings({ provider: 'anthropic', model: 'gpt-4o' }).model).toBe(
      'claude-opus-5-5',
    );
    expect(resolveModelSettings({ provider: 'nope' as never }).provider).toBe('openai');
  });

  it('gives each agent its own usable model and the default otherwise', () => {
    const defaults = resolveModelSettings({ temperature: 0.5 });
    const stored = {
      SALES: { provider: 'anthropic', model: 'claude-haiku-4-5' },
      // No key for Groq, a model of another provider, an unknown agent, junk.
      SERVICE: { provider: 'groq', model: 'openai/gpt-oss-20b' },
      RECEPTION: { provider: 'openai', model: 'claude-opus-5-5' },
      BILLING: { provider: 'openai', model: 'gpt-4o' },
      FOLLOW_UP: 'gpt-4o',
    };
    const agents = resolveAgentModels(defaults, stored, (p) => p !== 'groq');
    expect(agents.SALES).toEqual({ ...defaults, provider: 'anthropic', model: 'claude-haiku-4-5' });
    expect(agents.SERVICE).toEqual(defaults);
    expect(agents.RECEPTION).toEqual(defaults);
    expect(agents.ORCHESTRATOR).toEqual(defaults);
    expect(agents.FOLLOW_UP).toEqual(defaults);
    expect(Object.keys(agents)).not.toContain('BILLING');
    expect(resolveAgentModels(defaults, null, () => true).SALES).toEqual(defaults);
    // Settings show valid overrides, whether or not their provider has a key today.
    expect(storedAgentOverrides(stored)).toEqual({
      SALES: { provider: 'anthropic', model: 'claude-haiku-4-5' },
      SERVICE: { provider: 'groq', model: 'openai/gpt-oss-20b' },
    });
  });

  it("needs the provider's API key to build a model", () => {
    const settings = resolveModelSettings({ provider: 'groq' });
    expect(() => createChatModel(settings, { openai: 'sk-test' })).toThrow(AINotConfiguredError);
  });

  it("builds each provider's chat model with the dealership's settings", () => {
    const keys = { openai: 'k', anthropic: 'k', groq: 'k', google: 'k', mistral: 'k' };
    const cases = [
      ['openai', 'gpt-4.1', 'ChatOpenAI'],
      ['anthropic', 'claude-haiku-4-5', 'ChatAnthropic'],
      ['groq', 'openai/gpt-oss-120b', 'ChatGroq'],
      ['google', 'gemini-2.5-flash', 'ChatGoogleGenerativeAI'],
      ['mistral', 'mistral-small-latest', 'ChatMistralAI'],
    ] as const;
    for (const [provider, model, className] of cases) {
      const chat = createChatModel(
        resolveModelSettings({ provider, model, temperature: 0.3 }),
        keys,
      );
      expect(chat.constructor.name, provider).toBe(className);
      expect(chat, provider).toMatchObject({ model, temperature: 0.3 });
    }
  });

  it('gives reasoning models on Groq low effort and room to reason beyond the reply', () => {
    const chat = createChatModel(
      resolveModelSettings({ provider: 'groq', model: 'openai/gpt-oss-20b', maxOutputTokens: 800 }),
      { groq: 'k' },
    );
    const params = (
      chat as unknown as { invocationParams(): Record<string, unknown> }
    ).invocationParams();
    expect(params).toMatchObject({ model: 'openai/gpt-oss-20b', reasoning_effort: 'low' });
    expect(params.max_completion_tokens ?? params.max_tokens).toBe(4_800);
  });

  it('calls adaptive-thinking Claude models without sampling parameters, with room to think, and with refusal fallback', () => {
    const chat = createChatModel(
      resolveModelSettings({ provider: 'anthropic', model: 'claude-sonnet-5-5', temperature: 0.2 }),
      {
        anthropic: 'k',
      },
    );
    const params = (
      chat as unknown as { invocationParams(): Record<string, unknown> }
    ).invocationParams();
    expect(params).toMatchObject({
      model: 'claude-sonnet-5-5',
      max_tokens: 16_000,
      fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'],
    });
    expect(params).not.toHaveProperty('temperature');
    // Left unset (undefined), so the model's adaptive default applies.
    expect(params.thinking).toBeUndefined();
  });
});
