import type { RetrievedDocument, ToolCallRecord, ToolContext } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DEFAULT_AI_SETTINGS } from '@dealership/config';
import { createChatModel } from '../models/chat-model.js';
import { COMMON_TOOLS } from './catalog.js';
import { defineTool, ToolDefinitionError, ToolError, ToolUnavailableError } from './define-tool.js';
import { ToolExecutor } from './executor.js';
import { fakeDeals, fakeInventory } from './fake-inventory.js';
import { fakeSales } from './fake-sales.js';
import type { ToolServices } from './services.js';

const context: ToolContext = {
  dealershipId: 'dealer-a',
  conversationId: 'conv-1',
  locale: 'fr-CA',
  aiRunId: 'run-1',
};

const match = (text: string, score: number): RetrievedDocument => ({
  id: 'doc#0',
  text,
  score,
  metadata: {
    dealershipId: 'dealer-a',
    documentId: 'doc',
    sourceId: 'src',
    documentType: 'FAQ',
    title: 'Garantie',
    chunkIndex: 0,
    language: 'fr-CA',
  },
});

function setup(extraTools: Parameters<typeof defineTool>[0][] = []) {
  const search = vi.fn(async (_context: ToolContext, query: string) =>
    query.includes('nothing')
      ? []
      : [match('Garantie de 5 ans sur le groupe motopropulseur.', 0.8312)],
  );
  const getProfile = vi.fn(async (ctx: ToolContext) => ({
    name: `Dealer ${ctx.dealershipId}`,
    timeZone: 'America/Moncton',
    hours: { SALES: [], SERVICE: [] },
  }));
  const services: ToolServices = {
    knowledge: { search },
    dealership: { getProfile },
    inventory: fakeInventory(),
    deals: fakeDeals(),
    ...fakeSales(),
  };
  const records: ToolCallRecord[] = [];
  const onError = vi.fn();
  const executor = new ToolExecutor([...COMMON_TOOLS, ...extraTools], {
    services,
    recorder: { record: async (call) => void records.push(call) },
    onError,
  });
  return { executor, search, getProfile, records, onError, session: executor.session(context) };
}

describe('tool definitions', () => {
  it('show the model only the input schema, never the tenant or conversation', () => {
    const definitions = setup().executor.definitions();
    expect(definitions.map((d) => d.function.name)).toEqual([
      'getDealershipInfo',
      'searchKnowledge',
      'requestHumanHandoff',
    ]);
    const search = definitions[1]!.function.parameters as Record<string, unknown>;
    expect(search).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: { query: { type: 'string' }, topK: { type: 'integer' } },
    });
    expect(JSON.stringify(definitions)).not.toMatch(/dealership_?id|conversationId|customerId/i);
  });

  it('refuses to define a tool that takes tenant fields as input', () => {
    expect(() =>
      defineTool({
        name: 'leaky',
        description: 'x',
        input: z.object({ dealershipId: z.string(), vin: z.string() }),
        handler: async () => null,
      }),
    ).toThrow(ToolDefinitionError);
  });

  it('bind to the Groq chat model', () => {
    const definitions = setup().executor.definitions();
    const model = createChatModel(DEFAULT_AI_SETTINGS, 'k');
    expect(() => model.bindTools!(definitions)).not.toThrow();
  });
});

describe('ToolExecutor', () => {
  it('runs a tool with the dealership from the context and returns language-neutral data', async () => {
    const { session, search, getProfile } = setup();
    const result = await session.call('searchKnowledge', { query: 'garantie moteur' });
    expect(result).toEqual({
      tool: 'searchKnowledge',
      ok: true,
      data: [expect.objectContaining({ title: 'Garantie', language: 'fr-CA', score: 0.83 })],
    });
    expect(search).toHaveBeenCalledWith(context, 'garantie moteur', { topK: 4 });
    const info = await session.call('getDealershipInfo', '{}');
    expect(info.data).toMatchObject({ name: 'Dealer dealer-a' });
    expect(getProfile).toHaveBeenCalledWith(context);
  });

  it('refuses a dealershipId (or any tenant field) supplied by the model, before any service runs', async () => {
    const { session, search } = setup();
    const result = await session.call('searchKnowledge', {
      query: 'garantie',
      dealershipId: 'dealer-b',
    });
    expect(result).toEqual({
      tool: 'searchKnowledge',
      ok: false,
      errorCode: 'FORBIDDEN_ARGUMENT',
      issues: [{ path: 'dealershipId', message: 'Set by the system; do not pass it' }],
    });
    expect(search).not.toHaveBeenCalled();
  });

  it('never lets invalid input reach a service, and says what to fix', async () => {
    const { session, search } = setup();
    for (const args of [{ query: 'x' }, { query: 'ok', limit: 3 }, { topK: 2 }, 'not json', [1]]) {
      const result = await session.call('searchKnowledge', args);
      expect(result.errorCode, JSON.stringify(args)).toBe('INVALID_INPUT');
      expect(result.issues?.length).toBeGreaterThan(0);
    }
    expect(search).not.toHaveBeenCalled();
    expect((await session.call('deleteEverything', {})).errorCode).toBe('UNKNOWN_TOOL');
  });

  it('reports business outcomes as codes without counting them as failures', async () => {
    const { session } = setup();
    for (let i = 0; i < 4; i++)
      expect((await session.call('searchKnowledge', { query: 'nothing here' })).errorCode).toBe(
        'NO_RELEVANT_KNOWLEDGE',
      );
    expect(session.failures).toBe(0);
    expect(session.needsHuman).toBe(false);
  });

  it('times out slow tools and aborts them', async () => {
    let aborted = false;
    const slow = defineTool({
      name: 'slow',
      description: 'never answers',
      input: z.object({}),
      timeoutMs: 20,
      handler: (_input, { signal }) =>
        new Promise((resolve) =>
          signal.addEventListener('abort', () => ((aborted = true), resolve(null))),
        ),
    });
    const { session } = setup([slow]);
    expect(await session.call('slow', {})).toEqual({
      tool: 'slow',
      ok: false,
      errorCode: 'TIMEOUT',
    });
    expect(aborted).toBe(true);
  });

  it('hides unexpected errors from the model but records them', async () => {
    const broken = defineTool({
      name: 'broken',
      description: 'fails',
      input: z.object({ mode: z.enum(['crash', 'down', 'business']) }),
      handler: async ({ mode }) => {
        if (mode === 'down') throw new ToolUnavailableError('provider offline');
        if (mode === 'business') throw new ToolError('VEHICLE_NOT_FOUND');
        throw new Error('pg: connection refused at 10.0.0.5');
      },
    });
    const { session, records, onError } = setup([broken]);
    expect(await session.call('broken', { mode: 'crash' })).toEqual({
      tool: 'broken',
      ok: false,
      errorCode: 'INTERNAL',
    });
    expect((await session.call('broken', { mode: 'down' })).errorCode).toBe('UNAVAILABLE');
    expect((await session.call('broken', { mode: 'business' })).errorCode).toBe(
      'VEHICLE_NOT_FOUND',
    );
    expect(onError).toHaveBeenCalledTimes(2);
    expect(records.map((r) => [r.status, r.errorMessage])).toEqual([
      ['FAILED', 'pg: connection refused at 10.0.0.5'],
      ['FAILED', 'provider offline'],
      ['FAILED', 'VEHICLE_NOT_FOUND'],
    ]);
  });

  it('turns a system-of-record outage into UNAVAILABLE and an immediate handoff', async () => {
    class ProviderDown extends Error {}
    const lookup = defineTool({
      name: 'lookup',
      description: 'reads the DMS',
      input: z.object({}),
      handler: async () => {
        throw new ProviderDown('DMS returned 503');
      },
    });
    const executor = new ToolExecutor([lookup], {
      services: {} as ToolServices,
      mapError: (error) =>
        error instanceof ProviderDown
          ? new ToolUnavailableError(error.message, { handoff: true })
          : undefined,
    });
    const session = executor.session(context);
    expect(await session.call('lookup', {})).toEqual({
      tool: 'lookup',
      ok: false,
      errorCode: 'UNAVAILABLE',
    });
    // One outage is enough: the agent must not answer without the dealership's data.
    expect(session.needsHuman).toBe(true);
  });

  it('asks for a human after repeated failures, and resets the streak on success', async () => {
    const flaky = defineTool({
      name: 'flaky',
      description: 'x',
      input: z.object({ fail: z.boolean() }),
      handler: async ({ fail }) => {
        if (fail) throw new ToolUnavailableError('down');
        return 'ok';
      },
    });
    const { session } = setup([flaky]);
    await session.call('flaky', { fail: true });
    await session.call('flaky', { fail: false });
    await session.call('flaky', { fail: true });
    expect(session.needsHuman).toBe(false);
    await session.call('flaky', { fail: true });
    expect(session).toMatchObject({ failures: 3, consecutiveFailures: 2, needsHuman: true });
  });

  it('records the chunks a knowledge search returned in the trace, never in what the model sees', async () => {
    const { session, records } = setup();
    const result = await session.call('searchKnowledge', { query: 'garantie moteur' });
    expect(JSON.stringify(result)).not.toContain('documentId');
    expect(records[0]).toMatchObject({
      tool: 'searchKnowledge',
      trace: { chunks: [{ documentId: 'doc', chunkIndex: 0, score: 0.83 }] },
    });
    await session.call('searchKnowledge', { query: 'nothing here' });
    expect(records[1]).toMatchObject({ status: 'FAILED', trace: { chunks: [] } });
  });

  it('records each call with redacted arguments, and skips recording outside a run', async () => {
    const echo = defineTool({
      name: 'echo',
      description: 'x',
      input: z.object({ note: z.string(), apiKey: z.string().optional() }),
      handler: async ({ note }) => ({ note }),
    });
    const { executor, records } = setup([echo]);
    await executor.session(context).call('echo', { note: 'hi', apiKey: 'sk-live' });
    expect(records[0]).toMatchObject({
      dealershipId: 'dealer-a',
      aiRunId: 'run-1',
      tool: 'echo',
      arguments: { note: 'hi', apiKey: '[REDACTED]' },
      result: { note: 'hi' },
      status: 'SUCCEEDED',
    });
    expect(records[0]!.durationMs).toBeGreaterThanOrEqual(0);
    await executor.session({ ...context, aiRunId: undefined }).call('echo', { note: 'x' });
    expect(records).toHaveLength(1);
  });
});
