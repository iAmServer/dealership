import type { ExternalCustomer, ExternalVehicle, SyncPage } from '@dealership/types';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { runSync, type SyncSource } from '../src/sync.js';
import { createDealership, testClient, withRollback } from './helpers.js';

const prisma = testClient();
afterAll(() => prisma.$disconnect());
type Tx = Parameters<Parameters<typeof withRollback>[1]>[0];

/** A CRM or DMS that serves fixed pages, optionally failing on one. */
function pagedSource<T>(
  provider: 'HUBSPOT' | 'CDK',
  pages: T[][],
  failOn?: number,
): SyncSource<T> & { calls: (string | undefined)[] } {
  const calls: (string | undefined)[] = [];
  return {
    provider,
    calls,
    async fetchPage(cursor?: string): Promise<SyncPage<T>> {
      calls.push(cursor);
      const index = cursor ? Number(cursor) : 0;
      if (index === failOn) throw new Error(`page ${index} failed: 503`);
      return {
        records: pages[index] ?? [],
        ...(index + 1 < pages.length && { nextCursor: String(index + 1) }),
      };
    },
  };
}

async function dealershipWith(tx: Tx, side: 'CRM' | 'DMS', provider: 'HUBSPOT' | 'CDK') {
  const { id } = await createDealership(tx, `sync-${randomUUID()}`);
  await tx.integrationConnection.create({ data: { dealershipId: id, side, provider } });
  return id;
}

const customer = (externalId: string, extra: Partial<ExternalCustomer> = {}): ExternalCustomer => ({
  externalId,
  firstName: 'Marc',
  lastName: 'Leblanc',
  email: `${externalId}@example.com`,
  ...extra,
});

describe('CRM and DMS sync (integration — needs a migrated database)', () => {
  it('imports each record once, maps existing customers, and the system of record wins', async () => {
    await withRollback(prisma, async (tx) => {
      const dealershipId = await dealershipWith(tx, 'CRM', 'HUBSPOT');
      const existing = await tx.customer.create({
        data: { dealershipId, firstName: 'Marc', lastName: 'Old', email: 'c1@example.com' },
      });
      const source = pagedSource('HUBSPOT', [[customer('c1'), customer('c2')], [customer('c3')]]);
      expect(await runSync(tx, dealershipId, 'CRM', source)).toEqual({
        created: 2,
        updated: 1,
        pages: 2,
      });
      // The existing customer matched by email was mapped, not duplicated; the CRM's name won.
      expect(await tx.customer.findUniqueOrThrow({ where: { id: existing.id } })).toMatchObject({
        lastName: 'Leblanc',
        source: 'HUBSPOT',
        externalId: 'c1',
      });

      // A local edit is overwritten by the next sync; rerunning imports nothing new.
      await tx.customer.update({ where: { id: existing.id }, data: { lastName: 'Edited' } });
      await tx.integrationConnection.update({
        where: { dealershipId_side: { dealershipId, side: 'CRM' } },
        data: { syncCursor: null },
      });
      expect(await runSync(tx, dealershipId, 'CRM', source)).toMatchObject({
        created: 0,
        updated: 3,
      });
      expect((await tx.customer.findUniqueOrThrow({ where: { id: existing.id } })).lastName).toBe(
        'Leblanc',
      );
      expect(await tx.customer.count({ where: { dealershipId } })).toBe(3);
      expect(
        await tx.integrationConnection.findUniqueOrThrow({
          where: { dealershipId_side: { dealershipId, side: 'CRM' } },
        }),
      ).toMatchObject({ lastError: null, syncCursor: '1' });
    });
  });

  it('keeps the same external id apart in two dealerships', async () => {
    await withRollback(prisma, async (tx) => {
      const a = await dealershipWith(tx, 'CRM', 'HUBSPOT');
      const b = await dealershipWith(tx, 'CRM', 'HUBSPOT');
      await runSync(
        tx,
        a,
        'CRM',
        pagedSource('HUBSPOT', [[customer('same', { email: 'a@x.com' })]]),
      );
      await runSync(
        tx,
        b,
        'CRM',
        pagedSource('HUBSPOT', [[customer('same', { email: 'b@x.com' })]]),
      );
      const rows = await tx.customer.findMany({
        where: { externalId: 'same', dealershipId: { in: [a, b] } },
        orderBy: { email: 'asc' },
      });
      expect(rows.map((r) => [r.dealershipId, r.email])).toEqual([
        [a, 'a@x.com'],
        [b, 'b@x.com'],
      ]);
    });
  });

  it('records a failure for the dashboard and resumes from where it stopped', async () => {
    await withRollback(prisma, async (tx) => {
      const dealershipId = await dealershipWith(tx, 'DMS', 'CDK');
      const vehicle = (n: number): ExternalVehicle => ({
        externalId: `v${n}`,
        vin: `1N4BL4BV8RN0000${n}`,
        year: 2026,
        make: 'Nissan',
        model: 'Rogue',
        condition: 'NEW',
        status: 'AVAILABLE',
        price: 38_000 + n,
      });
      const pages = [[vehicle(1)], [vehicle(2)], [vehicle(3)]];
      await expect(runSync(tx, dealershipId, 'DMS', pagedSource('CDK', pages, 2))).rejects.toThrow(
        'page 2 failed',
      );
      const where = { dealershipId_side: { dealershipId, side: 'DMS' as const } };
      expect(await tx.integrationConnection.findUniqueOrThrow({ where })).toMatchObject({
        status: 'ERROR',
        lastError: 'page 2 failed: 503',
        syncCursor: '2',
      });
      const retry = pagedSource('CDK', pages);
      expect(await runSync(tx, dealershipId, 'DMS', retry)).toMatchObject({ created: 1, pages: 1 });
      expect(retry.calls).toEqual(['2']);
      expect(await tx.vehicle.count({ where: { dealershipId } })).toBe(3);
    });
  });
});
