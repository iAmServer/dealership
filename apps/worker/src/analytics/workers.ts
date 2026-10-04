import { ANALYTICS_ROLLUP_EVERY_MS, ANALYTICS_ROLLUP_SCHEDULER, QUEUES } from '@dealership/config';
import type { PrismaClient } from '@dealership/database';
import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { rollUpAllDealerships } from './rollup.processor.js';

/** Schedules the repeatable roll-up (idempotent across restarts) and processes it. */
export async function startAnalyticsWorker(
  prisma: PrismaClient,
  connection: Redis,
): Promise<Worker> {
  const queue = new Queue(QUEUES.analytics, { connection });
  await queue.upsertJobScheduler(
    ANALYTICS_ROLLUP_SCHEDULER,
    { every: ANALYTICS_ROLLUP_EVERY_MS },
    { name: 'rollup', data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } },
  );
  await queue.close();
  return new Worker(QUEUES.analytics, () => rollUpAllDealerships(prisma), {
    connection,
    concurrency: 1,
  });
}
