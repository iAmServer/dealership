import { NOTIFICATION_JOB_OPTIONS, QUEUES } from '@dealership/config';
import { createNotification, createPrismaClient, setConsent } from '@dealership/database';
import { MockNotificationProvider } from '@dealership/integrations';
import { TZDate } from '@date-fns/tz';
import { Queue, QueueEvents } from 'bullmq';
import { format } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectRedis } from '../redis.js';
import { startNotificationWorker } from './workers.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const prefix = `test-${randomUUID().slice(0, 8)}`;
const dealershipId = `test-notify-${randomUUID().slice(0, 8)}`;
const provider = new MockNotificationProvider();
let redis: Awaited<ReturnType<typeof connectRedis>>;
let queue: Queue;
let events: QueueEvents;
let worker: ReturnType<typeof startNotificationWorker>;
let customerId: string;

/** A fixed-offset zone where it's about noon now, so quiet hours never hold the test's messages. */
function middayZone(): string {
  const offset = 12 - getUTCHoursNow();
  return offset >= 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
}
const getUTCHoursNow = () => Number(format(new TZDate(new Date(), 'UTC'), 'H'));

beforeAll(async () => {
  redis = await connectRedis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  queue = new Queue(QUEUES.notifications, { connection: redis, prefix });
  events = new QueueEvents(QUEUES.notifications, { connection: redis.duplicate(), prefix });
  await events.waitUntilReady();
  worker = startNotificationWorker(prisma, provider, redis, prefix);
  await prisma.dealership.create({
    data: {
      id: dealershipId,
      name: dealershipId,
      slug: dealershipId,
      isDemo: true,
      timeZone: middayZone(),
      smsNumber: `+1555${Math.floor(1e6 + Math.random() * 8e6)}`,
    },
  });
  ({ id: customerId } = await prisma.customer.create({
    data: { dealershipId, firstName: 'Ana', lastName: 'Test', phone: '+15065550199' },
  }));
  await setConsent(prisma, dealershipId, customerId, 'SMS', 'EXPRESS', 'STAFF');
});

afterAll(async () => {
  await worker?.close();
  await events?.close();
  await queue?.obliterate({ force: true });
  await queue?.close();
  await prisma.customer.deleteMany({ where: { dealershipId } });
  await prisma.dealership.deleteMany({ where: { id: dealershipId } });
  await prisma.$disconnect();
  await redis?.quit();
});

async function run(key: string, attempts = 1) {
  const { notification } = await createNotification(prisma, dealershipId, {
    customerId,
    channel: 'SMS',
    body: 'Hello from the test',
    purpose: 'test',
    idempotencyKey: key,
  });
  const job = await queue.add(
    'send',
    { notificationId: notification.id },
    { ...NOTIFICATION_JOB_OPTIONS, attempts, backoff: 0, jobId: notification.id },
  );
  await job.waitUntilFinished(events).catch(() => undefined);
  // The failed handler settles asynchronously.
  await new Promise((resolve) => setTimeout(resolve, 100));
  return prisma.notification.findUniqueOrThrow({ where: { id: notification.id } });
}

describe('notifications worker (integration — needs PostgreSQL and Redis)', () => {
  it('sends a queued message through the provider', async () => {
    const sent = await run(`k-${randomUUID()}`);
    expect(sent).toMatchObject({ status: 'SENT', attempts: 1 });
    expect(sent.providerMessageId).toMatch(/^mock-/);
    expect(provider.sent).toContainEqual(expect.objectContaining({ to: '+15065550199' }));
  });

  it('marks a message FAILED once every retry has failed', async () => {
    provider.failWith = new Error('carrier down');
    try {
      const failed = await run(`k-${randomUUID()}`, 2);
      expect(failed).toMatchObject({ status: 'FAILED', error: 'carrier down', attempts: 2 });
    } finally {
      provider.failWith = undefined;
    }
  });
});
