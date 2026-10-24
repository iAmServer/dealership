import {
  LEARNING_JOB_OPTIONS,
  LEARNING_SCAN_EVERY_MS,
  LEARNING_SCAN_SCHEDULER,
  QUEUES,
} from '@dealership/config';
import type { PrismaClient } from '@dealership/database';
import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { scanAllDealerships } from './scan.processor.js';

/** Schedules the repeatable learning scan (idempotent across restarts) and processes it. */
export async function startLearningWorker(
  prisma: PrismaClient,
  connection: Redis,
): Promise<Worker> {
  const queue = new Queue(QUEUES.learningSignals, { connection });
  await queue.upsertJobScheduler(
    LEARNING_SCAN_SCHEDULER,
    { every: LEARNING_SCAN_EVERY_MS },
    { name: 'scan', data: {}, opts: LEARNING_JOB_OPTIONS },
  );
  await queue.close();
  return new Worker(QUEUES.learningSignals, () => scanAllDealerships(prisma), {
    connection,
    concurrency: 1,
  });
}
