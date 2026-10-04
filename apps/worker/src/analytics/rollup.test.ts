import { createPrismaClient } from '@dealership/database';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { rollUpAllDealerships } from './rollup.processor.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const id = `test-rollup-${randomUUID().slice(0, 8)}`;

afterAll(async () => {
  await prisma.conversation.deleteMany({ where: { dealershipId: id } });
  await prisma.dealership.deleteMany({ where: { id } });
  await prisma.$disconnect();
});

describe('analytics roll-up job (integration — needs PostgreSQL)', () => {
  it("writes today's and yesterday's metrics in each dealership's time zone", async () => {
    await prisma.dealership.create({
      data: { id, name: id, slug: id, isDemo: true, timeZone: 'America/Vancouver' },
    });
    // 2026-07-02 01:00 UTC is still July 1 in Vancouver.
    const now = new Date('2026-07-02T01:00:00Z');
    await prisma.conversation.create({
      data: { dealershipId: id, channel: 'WEB_CHAT', createdAt: new Date('2026-07-01T20:00:00Z') },
    });
    expect(await rollUpAllDealerships(prisma, now)).toBeGreaterThan(0);
    const rows = await prisma.dailyMetric.findMany({
      where: { dealershipId: id },
      orderBy: { date: 'asc' },
    });
    expect(rows.map((r) => [r.date, r.conversations])).toEqual([
      ['2026-06-30', 0],
      ['2026-07-01', 1],
    ]);
  });
});
