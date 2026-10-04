import { addDays, localDate } from '@dealership/config';
import { rollUpDailyMetrics, type PrismaClient } from '@dealership/database';

/**
 * The `analytics` job (SPEC §30): rewrites today's and yesterday's DailyMetric for
 * every dealership, in its own time zone. Yesterday is redone so late writes count.
 */
export async function rollUpAllDealerships(
  prisma: PrismaClient,
  now = new Date(),
): Promise<number> {
  const dealerships = await prisma.dealership.findMany({ select: { id: true, timeZone: true } });
  for (const { id, timeZone } of dealerships) {
    const today = localDate(now, timeZone);
    for (const date of [addDays(today, -1), today])
      await rollUpDailyMetrics(prisma, id, date, timeZone);
  }
  return dealerships.length;
}
