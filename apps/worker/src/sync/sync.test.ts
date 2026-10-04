import { QUEUES } from '@dealership/config';
import { createPrismaClient, type SyncSource } from '@dealership/database';
import type { ExternalCustomer } from '@dealership/types';
import { Queue, QueueEvents, type Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectRedis } from '../redis.js';
import { startSyncWorkers } from './workers.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const prefix = `test-${randomUUID().slice(0, 8)}`;
const ok = `test-sync-ok-${randomUUID().slice(0, 8)}`;
const down = `test-sync-down-${randomUUID().slice(0, 8)}`;
let redis: Awaited<ReturnType<typeof connectRedis>>;
let workers: Worker[] = [];

beforeAll(async () => {
  redis = await connectRedis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  for (const id of [ok, down]) {
    await prisma.dealership.create({ data: { id, name: id, slug: id, isDemo: true } });
    await prisma.integrationConnection.create({
      data: { dealershipId: id, side: 'CRM', provider: 'HUBSPOT' },
    });
  }
  workers = await startSyncWorkers(prisma, redis, {
    box: null,
    prefix,
    // Other tests' connections may exist at the same time: only this test's dealerships sync.
    sources: (row): SyncSource<ExternalCustomer> | undefined =>
      [ok, down].includes(row.dealershipId) ? source(row) : undefined,
  });
});

const source = (row: {
  provider: SyncSource<ExternalCustomer>['provider'];
  dealershipId: string;
}): SyncSource<ExternalCustomer> => ({
  provider: row.provider,
  fetchPage: async () => {
    if (row.dealershipId === down) throw new Error('HubSpot returned 503');
    return {
      records: [
        { externalId: 'hs-1', firstName: 'Rémi', lastName: 'Cyr', email: `remi-${ok}@x.com` },
      ],
    };
  },
});

afterAll(async () => {
  await Promise.all(workers.map((worker) => worker.close()));
  for (const name of [QUEUES.crmSync, QUEUES.inventorySync]) {
    const queue = new Queue(name, { connection: redis, prefix });
    await queue.obliterate({ force: true });
    await queue.close();
  }
  await prisma.customer.deleteMany({ where: { dealershipId: { in: [ok, down] } } });
  await prisma.dealership.deleteMany({ where: { id: { in: [ok, down] } } });
  await prisma.$disconnect();
  await redis?.quit();
});

describe('sync workers (integration — needs PostgreSQL and Redis)', () => {
  it('syncs every connected CRM, and one failure is recorded without stopping the others', async () => {
    const queue = new Queue(QUEUES.crmSync, { connection: redis, prefix });
    const events = new QueueEvents(QUEUES.crmSync, { connection: redis.duplicate(), prefix });
    await events.waitUntilReady();
    const job = await queue.add('sync-all', {});
    expect(await job.waitUntilFinished(events)).toBe(1);
    await events.close();
    await queue.close();

    expect(await prisma.customer.findFirst({ where: { dealershipId: ok } })).toMatchObject({
      source: 'HUBSPOT',
      externalId: 'hs-1',
    });
    const connection = (dealershipId: string) =>
      prisma.integrationConnection.findUniqueOrThrow({
        where: { dealershipId_side: { dealershipId, side: 'CRM' } },
      });
    expect((await connection(ok)).lastSyncAt).not.toBeNull();
    expect(await connection(down)).toMatchObject({
      status: 'ERROR',
      lastError: 'HubSpot returned 503',
    });
  });
});
