import { addDays, localMidnight } from '@dealership/config';
import type { DailyMetrics } from '@dealership/types';
import type { PrismaClient } from './generated/prisma/client.js';

type Db = Pick<
  PrismaClient,
  'conversation' | 'aIRun' | 'agentEvent' | 'lead' | 'leadActivity' | 'appointment' | 'dailyMetric'
>;

/**
 * Counts one dealership's activity on a local day (SPEC §32). The `analytics`
 * queue stores it as a DailyMetric; the API also uses it for today's live numbers.
 */
export async function computeDailyMetrics(
  db: Db,
  dealershipId: string,
  date: string,
  timeZone: string,
): Promise<DailyMetrics> {
  const createdAt = {
    gte: localMidnight(date, timeZone),
    lt: localMidnight(addDays(date, 1), timeZone),
  };
  const scope = { dealershipId, createdAt };
  const event = (type: string) => db.agentEvent.count({ where: { ...scope, type } });
  const [
    conversations,
    handoffs,
    guardrailBlocks,
    modelFallbacks,
    runs,
    failedRuns,
    leadsCreated,
    leadsByAssistant,
    appointments,
  ] = await Promise.all([
    db.conversation.count({ where: scope }),
    event('handoff.requested'),
    event('guardrail.blocked'),
    event('model.fallback'),
    db.aIRun.aggregate({
      where: scope,
      _count: { _all: true },
      _sum: { totalTokens: true },
      _avg: { latencyMs: true },
    }),
    db.aIRun.count({ where: { ...scope, status: 'FAILED' } }),
    db.lead.count({ where: scope }),
    db.leadActivity.count({ where: { ...scope, type: 'CREATED', actorType: 'AI' } }),
    db.appointment.count({ where: scope }),
  ]);
  return {
    date,
    conversations,
    handoffs,
    aiRuns: runs._count._all,
    failedRuns,
    totalTokens: runs._sum.totalTokens ?? 0,
    avgLatencyMs: runs._avg.latencyMs === null ? undefined : Math.round(runs._avg.latencyMs),
    guardrailBlocks,
    modelFallbacks,
    leadsCreated,
    leadsByAssistant,
    appointments,
  };
}

/** Computes and stores a day's metrics; safe to repeat (it overwrites the row). */
export async function rollUpDailyMetrics(
  db: Db,
  dealershipId: string,
  date: string,
  timeZone: string,
): Promise<DailyMetrics> {
  const metrics = await computeDailyMetrics(db, dealershipId, date, timeZone);
  const { date: _date, avgLatencyMs, ...counts } = metrics;
  const data = { ...counts, avgLatencyMs: avgLatencyMs ?? null };
  await db.dailyMetric.upsert({
    where: { dealershipId_date: { dealershipId, date } },
    create: { dealershipId, date, ...data },
    update: data,
  });
  return metrics;
}
