import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { rollUpDailyMetrics } from '../src/analytics.js';
import { createDealership, testClient, withRollback } from './helpers.js';

const prisma = testClient();
afterAll(() => prisma.$disconnect());

describe('daily metrics (integration — needs a migrated database)', () => {
  it("counts a local day's activity in the dealership's time zone, and overwrites on repeat", async () => {
    await withRollback(prisma, async (tx) => {
      const { id: dealershipId } = await createDealership(tx, `metrics-${randomUUID()}`);
      const at = (iso: string) => new Date(iso);
      // 2026-07-01 in Moncton is 03:00Z on July 1 to 03:00Z on July 2.
      const inside = at('2026-07-01T15:00:00Z');
      const before = at('2026-07-01T02:00:00Z');
      for (const createdAt of [inside, before])
        await tx.conversation.create({ data: { dealershipId, channel: 'WEB_CHAT', createdAt } });
      const run = await tx.aIRun.create({
        data: {
          dealershipId,
          agent: 'ORCHESTRATOR',
          model: 'test',
          status: 'SUCCEEDED',
          totalTokens: 120,
          latencyMs: 900,
          createdAt: inside,
        },
      });
      await tx.aIRun.create({
        data: {
          dealershipId,
          agent: 'ORCHESTRATOR',
          model: 'test',
          status: 'FAILED',
          latencyMs: 100,
          createdAt: inside,
        },
      });
      await tx.agentEvent.createMany({
        data: ['handoff.requested', 'guardrail.blocked', 'guardrail.blocked', 'model.fallback'].map(
          (type) => ({
            dealershipId,
            aiRunId: run.id,
            type,
            createdAt: inside,
          }),
        ),
      });

      const metrics = await rollUpDailyMetrics(tx, dealershipId, '2026-07-01', 'America/Moncton');
      expect(metrics).toMatchObject({
        conversations: 1,
        aiRuns: 2,
        failedRuns: 1,
        totalTokens: 120,
        avgLatencyMs: 500,
        handoffs: 1,
        guardrailBlocks: 2,
        modelFallbacks: 1,
      });
      await rollUpDailyMetrics(tx, dealershipId, '2026-07-01', 'America/Moncton');
      expect(await tx.dailyMetric.findMany({ where: { dealershipId } })).toEqual([
        expect.objectContaining({ date: '2026-07-01', conversations: 1, aiRuns: 2 }),
      ]);
    });
  });
});
