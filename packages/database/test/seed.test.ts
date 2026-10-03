import { afterAll, describe, expect, it } from 'vitest';
import { seedDatabase } from '../seed/seed.js';
import { testClient, withRollback } from './helpers.js';

const prisma = testClient();

afterAll(async () => {
  await prisma.$disconnect();
});

describe('seedDatabase (integration — needs a migrated database)', () => {
  it('creates the demo dealerships and is idempotent', async () => {
    await withRollback(
      prisma,
      async (tx) => {
        const counts = async () => ({
          dealerships: await tx.dealership.count({ where: { isDemo: true } }),
          vehicles: await tx.vehicle.count({ where: { dealershipId: 'seed-rallye' } }),
          customers: await tx.customer.count({ where: { dealershipId: 'seed-rallye' } }),
          leads: await tx.lead.count({ where: { dealershipId: 'seed-rallye' } }),
          appointments: await tx.appointment.count({ where: { dealershipId: 'seed-rallye' } }),
          serviceRecords: await tx.serviceRecord.count({ where: { dealershipId: 'seed-rallye' } }),
          documents: await tx.document.count({ where: { dealershipId: 'seed-rallye' } }),
          superAdmins: await tx.user.count({ where: { role: 'SUPER_ADMIN' } }),
          openingHours: await tx.departmentHours.count({ where: { dealershipId: 'seed-rallye' } }),
          chatWidgets: await tx.chatWidget.count({ where: { dealershipId: 'seed-rallye' } }),
        });

        await seedDatabase(tx);
        const first = await counts();
        expect(first).toMatchObject({
          vehicles: 50,
          customers: 25,
          leads: 20,
          appointments: 30,
          serviceRecords: 30,
          documents: 10,
          openingHours: 12,
          chatWidgets: 1,
        });
        expect(first.dealerships).toBeGreaterThanOrEqual(2);
        expect(first.superAdmins).toBeGreaterThanOrEqual(1);

        await seedDatabase(tx);
        expect(await counts()).toEqual(first);
      },
      60_000,
    );
  }, 90_000);
});
