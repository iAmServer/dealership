import { afterAll, describe, expect, it } from 'vitest';
import { createDealership, testClient, withRollback } from './helpers.js';

const prisma = testClient();

afterAll(async () => {
  await prisma.$disconnect();
});

/** Tables that are not owned by a single dealership. RefreshToken belongs to a user, who may be a SUPER_ADMIN. */
const GLOBAL_TABLES = new Set(['Dealership', 'RefreshToken', '_prisma_migrations']);
/** Tables where a null dealershipId is meaningful (SUPER_ADMIN users, platform audit events). */
const NULLABLE_TENANT_TABLES = new Set(['User', 'AuditLog']);

describe('schema (integration — needs a migrated database)', () => {
  it('gives every dealership-owned table a dealershipId column', async () => {
    const columns = await prisma.$queryRaw<{ table_name: string; is_nullable: string | null }[]>`
      SELECT t.table_name, c.is_nullable
      FROM information_schema.tables t
      LEFT JOIN information_schema.columns c
        ON c.table_schema = t.table_schema
       AND c.table_name = t.table_name
       AND c.column_name = 'dealershipId'
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'`;

    const tenantTables = columns.filter((row) => !GLOBAL_TABLES.has(row.table_name));
    expect(tenantTables.length).toBeGreaterThan(10);
    for (const { table_name, is_nullable } of tenantTables) {
      expect(is_nullable, `${table_name}.dealershipId`).not.toBeNull();
      const expected = NULLABLE_TENANT_TABLES.has(table_name) ? 'YES' : 'NO';
      expect(is_nullable, `${table_name}.dealershipId nullability`).toBe(expected);
    }
  });

  it('rejects a lead that points at another dealership’s customer', async () => {
    await withRollback(prisma, async (tx) => {
      const dealershipA = await createDealership(tx, 'a');
      const dealershipB = await createDealership(tx, 'b');
      const customerB = await tx.customer.create({
        data: { dealershipId: dealershipB.id, firstName: 'Test', lastName: 'Customer' },
      });

      await expect(
        tx.lead.create({
          data: { dealershipId: dealershipA.id, customerId: customerB.id, source: 'WEB_CHAT' },
        }),
      ).rejects.toMatchObject({ code: 'P2003' });
    });
  });

  it('accepts a lead within the same dealership', async () => {
    await withRollback(prisma, async (tx) => {
      const dealership = await createDealership(tx, 'same');
      const customer = await tx.customer.create({
        data: { dealershipId: dealership.id, firstName: 'Test', lastName: 'Customer' },
      });
      const lead = await tx.lead.create({
        data: { dealershipId: dealership.id, customerId: customer.id, source: 'WEB_CHAT' },
      });
      expect(lead).toMatchObject({ status: 'NEW', dataSource: 'MOCK' });
    });
  });

  it('allows the same VIN at two dealerships but not twice at one', async () => {
    await withRollback(prisma, async (tx) => {
      const a = await createDealership(tx, 'vin-a');
      const b = await createDealership(tx, 'vin-b');
      const vehicle = {
        vin: '1N4BL4BV0RN000001',
        year: 2026,
        make: 'Nissan',
        model: 'Rogue',
        condition: 'NEW' as const,
      };
      await tx.vehicle.create({ data: { ...vehicle, dealershipId: a.id } });
      await tx.vehicle.create({ data: { ...vehicle, dealershipId: b.id } });
      await expect(
        tx.vehicle.create({ data: { ...vehicle, dealershipId: a.id } }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });
  });
});
