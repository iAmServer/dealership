import {
  FOLLOW_UP_JOB_OPTIONS,
  FOLLOW_UP_SCAN_EVERY_MS,
  FOLLOW_UP_SCAN_SCHEDULER,
  NOTIFICATION_JOB_OPTIONS,
  QUEUES,
  REMINDER_SCAN_SCHEDULER,
} from '@dealership/config';
import {
  createNotification,
  dueFollowUps,
  runFollowUp,
  scanForFollowUps,
  type FollowUpDeps,
  type PrismaClient,
} from '@dealership/database';
import { Queue, Worker, type Job } from 'bullmq';
import { differenceInMilliseconds } from 'date-fns';
import type { Redis } from 'ioredis';

type FollowUpJob = { followUpId: string } | Record<string, never>;

export interface FollowUpWorkerOptions {
  draft?: FollowUpDeps['draft'];
  /** Tests isolate their queues with a key prefix. */
  prefix?: string;
}

/**
 * The `follow-up` and `appointment-reminders` queues (Stage 9.2). Scans start
 * follow-ups no event triggers (silent conversations, upcoming appointments) and
 * queue every due attempt; `run` jobs send one attempt and schedule the next.
 */
export async function startFollowUpWorkers(
  prisma: PrismaClient,
  connection: Redis,
  options: FollowUpWorkerOptions = {},
): Promise<Worker[]> {
  const prefix = options.prefix ? { prefix: options.prefix } : {};
  const followUps = new Queue<FollowUpJob>(QUEUES.followUp, { connection, ...prefix });
  const reminders = new Queue(QUEUES.appointmentReminders, { connection, ...prefix });
  const notifications = new Queue(QUEUES.notifications, { connection, ...prefix });
  const every = { every: FOLLOW_UP_SCAN_EVERY_MS };
  const scanJob = { name: 'scan', data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } };
  await followUps.upsertJobScheduler(FOLLOW_UP_SCAN_SCHEDULER, every, scanJob);
  await reminders.upsertJobScheduler(REMINDER_SCAN_SCHEDULER, every, scanJob);

  const queueRun = (followUp: { id: string; scheduledFor?: Date }) =>
    followUps.add(
      'run',
      { followUpId: followUp.id },
      {
        ...FOLLOW_UP_JOB_OPTIONS,
        jobId: followUp.id,
        delay: followUp.scheduledFor
          ? Math.max(0, differenceInMilliseconds(followUp.scheduledFor, new Date()))
          : 0,
      },
    );
  const queueDue = async () => {
    for (const followUp of await dueFollowUps(prisma)) await queueRun(followUp);
  };
  const deps: FollowUpDeps = {
    enqueueNotification: async (dealershipId, input) => {
      const { notification, created } = await createNotification(prisma, dealershipId, input);
      if (created)
        await notifications.add(
          'send',
          { notificationId: notification.id },
          { ...NOTIFICATION_JOB_OPTIONS, jobId: notification.id },
        );
      return notification.id;
    },
    draft: options.draft,
  };

  const followUpWorker = new Worker<FollowUpJob>(
    QUEUES.followUp,
    async (job: Job<FollowUpJob>) => {
      if (job.name === 'scan') {
        await scanForFollowUps(prisma, 'NO_RESPONSE');
        return queueDue();
      }
      if (!('followUpId' in job.data)) return;
      const outcome = await runFollowUp(prisma, deps, job.data.followUpId);
      if (outcome.status === 'SENT' && outcome.next) await queueRun(outcome.next);
      return outcome.status;
    },
    { connection, concurrency: 5, ...prefix },
  );
  const reminderWorker = new Worker(
    QUEUES.appointmentReminders,
    async () => {
      await scanForFollowUps(prisma, 'APPOINTMENT_REMINDER');
      await queueDue();
    },
    { connection, concurrency: 1, ...prefix },
  );
  const close = async () => {
    await Promise.all([followUps.close(), reminders.close(), notifications.close()]);
  };
  followUpWorker.on('closed', () => void close());
  return [followUpWorker, reminderWorker];
}
