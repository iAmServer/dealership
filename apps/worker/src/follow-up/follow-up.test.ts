import { TZDate } from '@date-fns/tz';
import { QUEUES } from '@dealership/config';
import {
  createPrismaClient,
  grantImpliedConsent,
  setConsent,
  triggerFollowUp,
} from '@dealership/database';
import { MockNotificationProvider } from '@dealership/integrations';
import { Queue, type Worker } from 'bullmq';
import { format } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startNotificationWorker } from '../notifications/workers.js';
import { connectRedis } from '../redis.js';
import { startFollowUpWorkers } from './workers.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const prefix = `test-${randomUUID().slice(0, 8)}`;
const dealershipId = `test-followup-${randomUUID().slice(0, 8)}`;
const provider = new MockNotificationProvider();
let redis: Awaited<ReturnType<typeof connectRedis>>;
let workers: Worker[] = [];
let followUps: Queue;

/** A fixed-offset zone where it's about noon now, so quiet hours don't hold the messages. */
function middayZone(): string {
  const offset = 12 - Number(format(new TZDate(new Date(), 'UTC'), 'H'));
  return offset >= 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
}

async function customerWithLead(phone: string, locale: string) {
  const customer = await prisma.customer.create({
    data: { dealershipId, firstName: 'Sam', lastName: 'Test', phone, preferredLocale: locale },
  });
  const lead = await prisma.lead.create({
    data: { dealershipId, customerId: customer.id, source: 'WEB_CHAT' },
  });
  await grantImpliedConsent(prisma, dealershipId, customer.id, 'SMS', 'WEB_CHAT');
  return { customer, lead };
}

async function until(check: () => Promise<boolean> | boolean, timeoutMs = 10_000) {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

beforeAll(async () => {
  redis = await connectRedis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  await prisma.dealership.create({
    data: {
      id: dealershipId,
      name: 'Rallye Test',
      slug: dealershipId,
      isDemo: true,
      timeZone: middayZone(),
      smsNumber: `+1555${Math.floor(1e6 + Math.random() * 8e6)}`,
    },
  });
  await prisma.followUpRule.create({
    data: { dealershipId, trigger: 'NEW_LEAD', enabled: true, delayMinutes: 0, maxAttempts: 1 },
  });
  workers = [
    startNotificationWorker(prisma, provider, redis, prefix),
    ...(await startFollowUpWorkers(prisma, redis, { prefix })),
  ];
  followUps = new Queue(QUEUES.followUp, { connection: redis, prefix });
});

afterAll(async () => {
  await Promise.all(workers.map((worker) => worker.close()));
  for (const name of [QUEUES.followUp, QUEUES.appointmentReminders, QUEUES.notifications]) {
    const queue = new Queue(name, { connection: redis, prefix });
    await queue.obliterate({ force: true });
    await queue.close();
  }
  await followUps?.close();
  await prisma.lead.deleteMany({ where: { dealershipId } });
  await prisma.customer.deleteMany({ where: { dealershipId } });
  await prisma.dealership.deleteMany({ where: { id: dealershipId } });
  await prisma.$disconnect();
  await redis?.quit();
});

describe('follow-up workers (integration — needs PostgreSQL and Redis)', () => {
  it('sends one message for a duplicated trigger, in the customer’s language, and none after STOP', async () => {
    const french = await customerWithLead('+15065550161', 'fr-CA');
    const optedOut = await customerWithLead('+15065550162', 'en');
    await setConsent(prisma, dealershipId, optedOut.customer.id, 'SMS', 'REVOKED', 'INBOUND_SMS');
    for (const { customer, lead } of [french, french, optedOut])
      await triggerFollowUp(prisma, dealershipId, {
        trigger: 'NEW_LEAD',
        subjectId: lead.id,
        customerId: customer.id,
      });

    // The periodic scan queues every due attempt.
    await followUps.add('scan', {});
    await until(
      async () =>
        (await prisma.notification.count({
          where: { dealershipId, status: { in: ['SENT', 'BLOCKED'] } },
        })) === 2,
    );
    expect(provider.sent).toEqual([
      expect.objectContaining({ to: '+15065550161', body: expect.stringMatching(/^Bonjour Sam/) }),
    ]);
    expect(
      await prisma.notification.findFirst({ where: { dealershipId, to: '+15065550162' } }),
    ).toMatchObject({ status: 'BLOCKED', blockReason: 'OPTED_OUT' });
    expect(await prisma.followUp.count({ where: { dealershipId, status: 'SENT' } })).toBe(2);
  }, 20_000);
});
