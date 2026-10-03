import { createVectorStoreFactory, vectorId, type ToolExecutor } from '@dealership/ai';
import type { AIRunRecorder } from '@dealership/types';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_RUN_RECORDER, TOOL_EXECUTOR } from '../src/ai/ai.tokens.js';
import { VECTOR_STORES } from '../src/knowledge/knowledge.tokens.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-tools-a-${runId}`;
const B = `test-tools-b-${runId}`;
const vectorStores = createVectorStoreFactory({});

let app: INestApplication;
let executor: ToolExecutor;
let aiRunId: string;

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.dealership.update({
    where: { id: A },
    data: { phone: '+15065550100', city: 'Moncton', province: 'NB' },
  });
  app = await createTestApp((builder) =>
    builder.overrideProvider(VECTOR_STORES).useValue(vectorStores),
  );
  executor = app.get(TOOL_EXECUTOR);
  const run = await app
    .get<AIRunRecorder>(AI_RUN_RECORDER)
    .start({ dealershipId: A, agent: 'RECEPTION', model: 'gpt-4.1-mini' });
  aiRunId = run.id;
  await vectorStores(A).upsert([
    {
      id: vectorId('warranty', 0),
      text: 'Every new vehicle includes a five year powertrain warranty.',
      metadata: {
        dealershipId: A,
        documentId: 'warranty',
        sourceId: 'src',
        documentType: 'FAQ',
        title: 'Warranty',
        chunkIndex: 0,
        language: 'en',
      },
    },
  ]);
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('AI tools through the API services (integration — needs PostgreSQL)', () => {
  it("answers with the context dealership's own data", async () => {
    const session = executor.session({ dealershipId: A, locale: 'en', aiRunId });
    const info = await session.call('getDealershipInfo', {});
    expect(info).toMatchObject({
      ok: true,
      data: {
        name: `Test ${A}`,
        phone: '+15065550100',
        address: 'Moncton, NB',
        hours: { SALES: expect.any(Array), SERVICE: expect.any(Array) },
      },
    });
    const warranty = await session.call('searchKnowledge', { query: 'powertrain warranty' });
    expect(warranty).toMatchObject({ ok: true, data: [{ title: 'Warranty' }] });
  });

  it("never reaches another dealership's knowledge, even when the model asks for it", async () => {
    const other = executor.session({ dealershipId: B, locale: 'en' });
    expect((await other.call('searchKnowledge', { query: 'powertrain warranty' })).errorCode).toBe(
      'NO_RELEVANT_KNOWLEDGE',
    );
    expect(
      (await other.call('searchKnowledge', { query: 'powertrain warranty', dealershipId: A }))
        .errorCode,
    ).toBe('FORBIDDEN_ARGUMENT');
  });

  it('records a ToolCall per call against the run and its dealership', async () => {
    const calls = await prisma.toolCall.findMany({
      where: { aiRunId },
      orderBy: { createdAt: 'asc' },
    });
    expect(calls.map((c) => [c.dealershipId, c.tool, c.status])).toEqual([
      [A, 'getDealershipInfo', 'SUCCEEDED'],
      [A, 'searchKnowledge', 'SUCCEEDED'],
    ]);
    expect(calls[1]!.arguments).toEqual({ query: 'powertrain warranty' });
  });
});
