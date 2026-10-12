import { MemorySaver } from '@langchain/langgraph';
import type { ModelFallback } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { buildOrchestrator } from '../orchestrator/graph.js';
import { ScriptedChatModel, type ScriptedCall } from '../orchestrator/scripted-model.js';
import { ALL_TOOLS } from '../tools/catalog.js';
import { ToolExecutor } from '../tools/executor.js';
import { fakeDeals, fakeInventory } from '../tools/fake-inventory.js';
import { fakeSales } from '../tools/fake-sales.js';
import { AINotConfiguredError } from './chat-model.js';
import { FallbackChatModel, fallbackReason, ModelCircuitBreaker } from './fallback.js';

const httpError = (status: number, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { status });

/** A primary whose every call fails with `error()` (or answers, when it returns undefined). */
function primaryModel(error: () => Error | undefined) {
  return new ScriptedChatModel(() => {
    const failure = error();
    if (failure) throw failure;
    return 'From the primary.';
  });
}

function setup(options: { error: () => Error | undefined; breaker?: ModelCircuitBreaker }) {
  const fallbacks: ModelFallback[] = [];
  const primary = primaryModel(options.error);
  const backup = new ScriptedChatModel(() => 'From the backup.');
  const model = new FallbackChatModel({
    agent: 'SALES',
    primary,
    backup,
    primaryRef: 'openai:gpt-4.1-mini',
    backupRef: 'anthropic:claude-haiku-4-5',
    breaker: options.breaker ?? new ModelCircuitBreaker(),
    breakerKey: 'dealer-a:openai',
    onFallback: (fallback) => void fallbacks.push(fallback),
  });
  const ask = async () => String((await model.invoke('Hi')).content);
  return { model, primary, backup, fallbacks, ask };
}

describe('fallbackReason', () => {
  it('switches on outages, rate limits, timeouts, connection errors and a missing key', () => {
    expect(fallbackReason(httpError(429))).toBe('RATE_LIMITED');
    expect(fallbackReason(httpError(503))).toBe('PROVIDER_ERROR');
    expect(fallbackReason(httpError(529))).toBe('PROVIDER_ERROR');
    expect(fallbackReason(httpError(504))).toBe('TIMEOUT');
    expect(fallbackReason({ response: { status: 500 } })).toBe('PROVIDER_ERROR');
    expect(fallbackReason(new Error('[429 Too Many Requests] quota exceeded'))).toBe(
      'RATE_LIMITED',
    );
    expect(fallbackReason(new Error('Request timed out.'))).toBe('TIMEOUT');
    expect(fallbackReason(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe(
      'CONNECTION',
    );
    expect(fallbackReason(new Error('fetch failed'))).toBe('CONNECTION');
    expect(fallbackReason(new AINotConfiguredError('openai'))).toBe('MISSING_KEY');
    expect(fallbackReason(httpError(401, 'invalid x-api-key'))).toBe('KEY_REJECTED');
    expect(fallbackReason(httpError(403))).toBe('KEY_REJECTED');
  });

  it('never switches on validation errors or anything else', () => {
    expect(fallbackReason(httpError(400, 'Invalid schema for function'))).toBeUndefined();
    expect(fallbackReason(httpError(404))).toBeUndefined();
    expect(fallbackReason(new Error('Unexpected token in JSON'))).toBeUndefined();
    expect(fallbackReason('boom')).toBeUndefined();
  });
});

describe('FallbackChatModel', () => {
  it('answers with the backup when the primary is rate-limited, and records why', async () => {
    const { ask, fallbacks } = setup({ error: () => httpError(429) });
    expect(await ask()).toBe('From the backup.');
    expect(fallbacks).toEqual([
      {
        agent: 'SALES',
        reason: 'RATE_LIMITED',
        from: 'openai:gpt-4.1-mini',
        to: 'anthropic:claude-haiku-4-5',
      },
    ]);
  });

  it('does not switch on a validation error', async () => {
    const { ask, fallbacks, backup } = setup({ error: () => httpError(400, 'Bad tool schema') });
    await expect(ask()).rejects.toThrow('Bad tool schema');
    expect(fallbacks).toEqual([]);
    expect(backup.calls).toHaveLength(0);
  });

  it('uses the backup straight away when the primary has no key', async () => {
    const fallbacks: ModelFallback[] = [];
    const model = new FallbackChatModel({
      agent: 'ORCHESTRATOR',
      primary: new AINotConfiguredError('groq'),
      backup: new ScriptedChatModel(() => 'From the backup.'),
      primaryRef: 'groq:openai/gpt-oss-20b',
      backupRef: 'openai:gpt-4.1-mini',
      breaker: new ModelCircuitBreaker(),
      breakerKey: 'dealer-a:groq',
      onFallback: (fallback) => void fallbacks.push(fallback),
    });
    expect((await model.invoke('Hi')).content).toBe('From the backup.');
    expect(fallbacks[0]?.reason).toBe('MISSING_KEY');
  });

  it('reports a rejected key even without a backup, then fails as before', async () => {
    const failures: string[] = [];
    const model = new FallbackChatModel({
      agent: 'SALES',
      primary: primaryModel(() => httpError(401, 'Incorrect API key')),
      primaryRef: 'openai:gpt-4.1-mini',
      breaker: new ModelCircuitBreaker(),
      breakerKey: 'dealer-a:openai',
      onPrimaryFailure: (reason) => void failures.push(reason),
    });
    await expect(model.invoke('Hi')).rejects.toThrow('Incorrect API key');
    expect(failures).toEqual(['KEY_REJECTED']);
    // No backup: a missing key is the same error as before.
    const unconfigured = new FallbackChatModel({
      agent: 'SALES',
      primary: new AINotConfiguredError('openai'),
      primaryRef: 'openai:gpt-4.1-mini',
      breaker: new ModelCircuitBreaker(),
      breakerKey: 'dealer-a:openai',
    });
    await expect(unconfigured.invoke('Hi')).rejects.toBeInstanceOf(AINotConfiguredError);
  });

  it('binds tools to both models', async () => {
    const { model, primary, backup } = setup({ error: () => httpError(500) });
    const tool = { name: 'searchInventory', description: 'Search', schema: {} };
    await model.bindTools([tool]).invoke('Hi');
    expect(primary.calls[0]?.tools).toEqual(['searchInventory']);
    expect(backup.calls[0]?.tools).toEqual(['searchInventory']);
  });

  it('opens the breaker after repeated failures, then tries the primary again after the cool-down', async () => {
    let clock = 0;
    let down = true;
    const breaker = new ModelCircuitBreaker({ threshold: 2, cooldownMs: 1_000, now: () => clock });
    const { ask, primary, fallbacks } = setup({
      breaker,
      error: () => (down ? httpError(503) : undefined),
    });
    await ask();
    await ask();
    expect(primary.calls).toHaveLength(2);
    // Open: the primary isn't called at all.
    expect(await ask()).toBe('From the backup.');
    expect(primary.calls).toHaveLength(2);
    expect(fallbacks.map((f) => f.reason)).toEqual([
      'PROVIDER_ERROR',
      'PROVIDER_ERROR',
      'CIRCUIT_OPEN',
    ]);
    // After the cool-down one failure reopens it...
    clock = 1_000;
    await ask();
    expect(primary.calls).toHaveLength(3);
    expect(breaker.isOpen('dealer-a:openai')).toBe(true);
    // ...and once the provider is back, a success closes it.
    clock = 2_000;
    down = false;
    expect(await ask()).toBe('From the primary.');
    expect(breaker.isOpen('dealer-a:openai')).toBe(false);
    expect(await ask()).toBe('From the primary.');
    expect(primary.calls).toHaveLength(5);
  });

  it('keeps breakers apart per dealership and provider', () => {
    const breaker = new ModelCircuitBreaker({ threshold: 1 });
    breaker.recordFailure('dealer-a:openai');
    expect(breaker.isOpen('dealer-a:openai')).toBe(true);
    expect(breaker.isOpen('dealer-b:openai')).toBe(false);
    expect(breaker.isOpen('dealer-a:anthropic')).toBe(false);
  });
});

describe('a conversation on the backup model', () => {
  it('continues in the customer’s language when the chosen provider is down', async () => {
    const backup = new ScriptedChatModel((call: ScriptedCall) => {
      if (call.system.startsWith('Classify')) return 'RECEPTION';
      if (call.system.startsWith('Triage')) return '{"topic": "OTHER"}';
      return 'Bonjour! Comment puis-je vous aider?';
    });
    const fallbacks: ModelFallback[] = [];
    const breaker = new ModelCircuitBreaker();
    const modelFor = (agent: 'ORCHESTRATOR' | 'RECEPTION') =>
      new FallbackChatModel({
        agent,
        primary: primaryModel(() => httpError(429)),
        backup,
        primaryRef: 'openai:gpt-4.1-mini',
        backupRef: 'anthropic:claude-haiku-4-5',
        breaker,
        breakerKey: 'dealer-a:openai',
        onFallback: (fallback) => void fallbacks.push(fallback),
      });
    const services = {
      dealership: {
        getProfile: async () => ({
          name: 'Rallye Nissan',
          timeZone: 'America/Moncton',
          hours: { SALES: [], SERVICE: [] },
        }),
      },
      knowledge: { search: async () => [] },
      inventory: fakeInventory(),
      deals: fakeDeals(),
      ...fakeSales(),
    };
    const executor = new ToolExecutor(ALL_TOOLS, { services });
    const state = await buildOrchestrator(new MemorySaver()).invoke(
      {
        dealershipId: 'dealer-a',
        conversationId: 'conv-fallback',
        channel: 'WEB_CHAT',
        locale: 'en',
        messages: [
          {
            role: 'user',
            content: 'Bonjour, est-ce que vous pouvez m’aider?',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      {
        configurable: {
          thread_id: 'dealer-a:conv-fallback',
          runtime: {
            model: modelFor('ORCHESTRATOR'),
            modelFor,
            tools: executor.session({
              dealershipId: 'dealer-a',
              conversationId: 'conv-fallback',
              locale: 'en',
            }),
            dealershipName: 'Rallye Nissan',
            staffLocale: 'en',
            fallbackLocale: 'en',
          },
        },
      },
    );
    expect(state).toMatchObject({
      locale: 'fr-CA',
      intent: 'RECEPTION',
      response: 'Bonjour! Comment puis-je vous aider?',
    });
    expect(new Set(fallbacks.map((f) => f.agent))).toEqual(new Set(['ORCHESTRATOR', 'RECEPTION']));
    // The reply-language instruction reached the backup too.
    expect(backup.calls.at(-1)?.system).toMatch(/French/);
  });
});
