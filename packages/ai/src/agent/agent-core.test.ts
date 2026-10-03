import { END, START, StateGraph } from '@langchain/langgraph';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AINotConfiguredError,
  createChatModel,
  resolveModelSettings,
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
    expect(getPrompt('orchestrator.router').version).toBe(1);
    expect(() => getPrompt('orchestrator.router', 99)).toThrow(UnknownPromptError);
    expect(() => getPrompt('nope')).toThrow(UnknownPromptError);
  });
});

describe('model settings', () => {
  it('merges stored settings over defaults and rejects unknown models', () => {
    expect(resolveModelSettings(null)).toEqual({
      model: 'gpt-4.1-mini',
      temperature: 0.2,
      maxOutputTokens: 800,
    });
    expect(resolveModelSettings({ model: 'gpt-4o', temperature: 7, maxOutputTokens: 1 })).toEqual({
      model: 'gpt-4o',
      temperature: 1,
      maxOutputTokens: 50,
    });
    expect(resolveModelSettings({ model: 'some-expensive-model' }).model).toBe('gpt-4.1-mini');
  });

  it('needs an API key to build a model', () => {
    const settings = resolveModelSettings(null);
    expect(() => createChatModel(settings, undefined)).toThrow(AINotConfiguredError);
    expect(createChatModel(settings, 'sk-test')).toMatchObject({ model: 'gpt-4.1-mini' });
  });
});
