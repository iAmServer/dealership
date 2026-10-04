import { QUEUES } from '@dealership/config';
import { deliverNotification, failNotification, type PrismaClient } from '@dealership/database';
import type { NotificationJob, NotificationProvider } from '@dealership/types';
import { DelayedError, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';

/**
 * Sends queued notifications (Stage 9.1). The policy (consent, rate limit, quiet
 * hours) runs on every attempt, so a message held overnight is checked again
 * before it goes out. Provider errors retry with backoff; the last one marks it FAILED.
 */
export function startNotificationWorker(
  prisma: PrismaClient,
  provider: NotificationProvider,
  connection: Redis,
  /** Tests isolate their queue with a key prefix. */
  prefix?: string,
): Worker<NotificationJob> {
  const worker = new Worker<NotificationJob>(
    QUEUES.notifications,
    async (job: Job<NotificationJob>, token?: string) => {
      const outcome = await deliverNotification(prisma, provider, job.data.notificationId);
      if (outcome.status !== 'DEFERRED') return outcome.status;
      await job.moveToDelayed(outcome.until.getTime(), token);
      throw new DelayedError();
    },
    { connection, concurrency: 5, ...(prefix && { prefix }) },
  );
  worker.on('failed', (job, error) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1))
      void failNotification(prisma, job.data.notificationId, error.message);
  });
  return worker;
}
