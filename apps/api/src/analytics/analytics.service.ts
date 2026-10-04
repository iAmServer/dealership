import { Injectable } from '@nestjs/common';
import { addDays, isAIProvider, localDate, localMidnight } from '@dealership/config';
import { computeDailyMetrics } from '@dealership/database';
import type { AIProvider, AnalyticsOverview, DailyMetrics, ProviderUsage } from '@dealership/types';
import { PrismaService } from '../prisma/prisma.service.js';

const COUNTED = [
  'conversations',
  'handoffs',
  'aiRuns',
  'failedRuns',
  'totalTokens',
  'guardrailBlocks',
  'modelFallbacks',
  'leadsCreated',
  'leadsByAssistant',
  'appointments',
] as const;

/**
 * Dashboard metrics (SPEC §32): live counts, plus daily rows rolled up by the
 * `analytics` queue. Today, and any day the queue hasn't reached yet, is computed live.
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(dealershipId: string, days: number): Promise<AnalyticsOverview> {
    const { timeZone } = await this.prisma.dealership.findUniqueOrThrow({
      where: { id: dealershipId },
      select: { timeZone: true },
    });
    const today = localDate(new Date(), timeZone);
    const since = localMidnight(addDays(today, 1 - days), timeZone);
    const [current, daily, usageByProvider] = await Promise.all([
      this.current(dealershipId),
      this.daily(dealershipId, days, timeZone),
      this.usageByProvider(dealershipId, since),
    ]);
    return { current, period: { days, ...totals(daily) }, daily, usageByProvider };
  }

  /** Runs and tokens per provider since `since` (runs record `provider:model`), for billing. */
  private async usageByProvider(dealershipId: string, since: Date): Promise<ProviderUsage[]> {
    const [groups, ownKeys] = await Promise.all([
      this.prisma.aIRun.groupBy({
        by: ['model'],
        where: { dealershipId, createdAt: { gte: since } },
        _count: { _all: true },
        _sum: { totalTokens: true },
      }),
      this.prisma.dealershipAIKey.findMany({
        where: { dealershipId, status: { not: 'INVALID' } },
        select: { provider: true },
      }),
    ]);
    const usage = new Map<AIProvider, ProviderUsage>();
    for (const group of groups) {
      const provider = group.model.split(':')[0] ?? '';
      if (!isAIProvider(provider)) continue;
      const row = usage.get(provider) ?? {
        provider,
        runs: 0,
        totalTokens: 0,
        dealershipKey: ownKeys.some((key) => key.provider === provider),
      };
      row.runs += group._count._all;
      row.totalTokens += group._sum.totalTokens ?? 0;
      usage.set(provider, row);
    }
    return [...usage.values()].sort((a, b) => b.totalTokens - a.totalTokens);
  }

  private async current(dealershipId: string): Promise<AnalyticsOverview['current']> {
    const conversations = (status: 'ACTIVE' | 'AWAITING_HUMAN' | 'HUMAN_ACTIVE') =>
      this.prisma.conversation.count({ where: { dealershipId, status } });
    const [
      activeConversations,
      pendingHandoffs,
      humanConversations,
      newLeads,
      upcomingAppointments,
    ] = await Promise.all([
      conversations('ACTIVE'),
      conversations('AWAITING_HUMAN'),
      conversations('HUMAN_ACTIVE'),
      this.prisma.lead.count({ where: { dealershipId, status: 'NEW' } }),
      this.prisma.appointment.count({
        where: {
          dealershipId,
          status: { in: ['SCHEDULED', 'CONFIRMED'] },
          startsAt: { gte: new Date() },
        },
      }),
    ]);
    return {
      activeConversations,
      pendingHandoffs,
      humanConversations,
      newLeads,
      upcomingAppointments,
    };
  }

  private async daily(
    dealershipId: string,
    days: number,
    timeZone: string,
  ): Promise<DailyMetrics[]> {
    const today = localDate(new Date(), timeZone);
    const dates = Array.from({ length: days }, (_, i) => addDays(today, i - days + 1));
    const stored = await this.prisma.dailyMetric.findMany({
      where: { dealershipId, date: { in: dates.slice(0, -1) } },
    });
    const byDate = new Map(stored.map((row) => [row.date, row]));
    return Promise.all(
      dates.map(async (date) => {
        const row = byDate.get(date);
        if (!row) return computeDailyMetrics(this.prisma, dealershipId, date, timeZone);
        const { dealershipId: _d, updatedAt: _u, avgLatencyMs, ...metrics } = row;
        return { ...metrics, avgLatencyMs: avgLatencyMs ?? undefined };
      }),
    );
  }
}

/** Period sums; the average latency is weighted by each day's runs. */
function totals(daily: DailyMetrics[]): Omit<DailyMetrics, 'date'> {
  const sums = Object.fromEntries(
    COUNTED.map((key) => [key, daily.reduce((sum, day) => sum + day[key], 0)]),
  ) as Record<(typeof COUNTED)[number], number>;
  const timed = daily.filter((day) => day.avgLatencyMs !== undefined && day.aiRuns > 0);
  const runs = timed.reduce((sum, day) => sum + day.aiRuns, 0);
  const avgLatencyMs = runs
    ? Math.round(timed.reduce((sum, day) => sum + day.avgLatencyMs! * day.aiRuns, 0) / runs)
    : undefined;
  return { ...sums, avgLatencyMs };
}
