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
  const nissan = { make: 'Nissan', condition: 'NEW' as const, year: 2026, model: 'Rogue' };
  const vin = (n: number) =>
    `1N4BL4BV${runId.slice(0, 5).toUpperCase()}${String(n).padStart(4, '0')}`;
  await prisma.vehicle.createMany({
    data: [
      {
        ...nissan,
        id: `${A}-sv`,
        dealershipId: A,
        vin: vin(1),
        trim: 'SV',
        price: 37_998,
        status: 'AVAILABLE',
      },
      {
        ...nissan,
        id: `${A}-sl`,
        dealershipId: A,
        vin: vin(2),
        trim: 'SL',
        price: 43_498,
        status: 'SOLD',
      },
      {
        ...nissan,
        id: `${B}-sv`,
        dealershipId: B,
        vin: vin(3),
        trim: 'SV',
        price: 36_000,
        status: 'AVAILABLE',
      },
    ],
  });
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

  it("searches, details and compares only the context dealership's inventory, sold never available", async () => {
    const session = executor.session({ dealershipId: A, locale: 'en' });
    const search = await session.call('searchInventory', { model: 'rogue', yearMin: 2026 });
    expect(search).toMatchObject({
      ok: true,
      data: { count: 1, vehicles: [{ id: `${A}-sv`, availableNow: true, price: 37_998 }] },
    });
    expect(await session.call('getVehicle', { vehicleId: `${A}-sl` })).toMatchObject({
      ok: true,
      data: { status: 'SOLD', availableNow: false },
    });
    const comparison = await session.call('compareVehicles', {
      vehicleIds: [`${A}-sv`, `${A}-sl`],
    });
    expect(comparison.ok).toBe(true);

    // Dealership B's vehicle is invisible to A, as if it didn't exist.
    expect(await session.call('getVehicle', { vehicleId: `${B}-sv` })).toMatchObject({
      ok: false,
      errorCode: 'VEHICLE_NOT_FOUND',
    });
    expect(
      await session.call('compareVehicles', { vehicleIds: [`${A}-sv`, `${B}-sv`] }),
    ).toMatchObject({ ok: false, errorCode: 'VEHICLE_NOT_FOUND' });
    expect(session.failures).toBe(0);
  });
});
