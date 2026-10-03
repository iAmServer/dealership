import { createPrismaClient, type PrismaClient } from '@dealership/database';
import { afterAll, describe, expect, it } from 'vitest';
import { DealershipProviderError } from '../src/dealership-provider.js';
import { MockDealershipProvider, type ProviderDb } from '../src/mock/mock-dealership.provider.js';
import { defaultScheduleRules } from '../src/mock/schedule.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
afterAll(() => prisma.$disconnect());

/** Monday 2026-10-05, 08:00 in Moncton. */
const NOW = new Date('2026-10-05T11:00:00Z');
const A = 'test-provider-a';
const B = 'test-provider-b';

class Rollback extends Error {}

async function seedFixture(db: ProviderDb & Pick<PrismaClient, 'dealership' | 'customerVehicle'>) {
  for (const id of [A, B])
    await db.dealership.create({ data: { id, name: id, slug: id, isDemo: true } });
  const vehicle = { make: 'Nissan', condition: 'NEW' as const, source: 'MOCK' as const };
  await db.vehicle.createMany({
    data: [
      {
        ...vehicle,
        id: 'a-rogue-1',
        dealershipId: A,
        vin: 'VINA1',
        year: 2026,
        model: 'Rogue',
        bodyStyle: 'SUV',
        price: 33_998,
        status: 'AVAILABLE',
        features: ['AWD', 'Heated seats'],
      },
      {
        ...vehicle,
        id: 'a-rogue-2',
        dealershipId: A,
        vin: 'VINA2',
        year: 2026,
        model: 'Rogue',
        bodyStyle: 'SUV',
        price: 43_498,
        status: 'SOLD',
        features: ['AWD'],
      },
      {
        ...vehicle,
        id: 'a-sentra',
        dealershipId: A,
        vin: 'VINA3',
        year: 2024,
        model: 'Sentra',
        bodyStyle: 'Sedan',
        price: 21_000,
        status: 'AVAILABLE',
        condition: 'USED',
        mileage: 30_000,
        features: [],
      },
      {
        ...vehicle,
        id: 'b-rogue',
        dealershipId: B,
        vin: 'VINB1',
        year: 2026,
        model: 'Rogue',
        bodyStyle: 'SUV',
        price: 30_000,
        status: 'AVAILABLE',
        features: ['AWD'],
      },
    ],
  });
  await db.customer.createMany({
    data: [
      {
        id: 'a-customer',
        dealershipId: A,
        firstName: 'Ada',
        lastName: 'Test',
        email: 'Ada.Test@example.com',
        phone: '+15065550190',
        preferredLocale: 'fr-CA',
      },
      {
        id: 'b-customer',
        dealershipId: B,
        firstName: 'Bo',
        lastName: 'Test',
        email: 'bo.test@example.com',
        phone: '+15065550191',
      },
    ],
  });
  await db.customerVehicle.create({
    data: {
      id: 'a-owned',
      dealershipId: A,
      customerId: 'a-customer',
      vin: 'OWNA1',
      year: 2019,
      make: 'Nissan',
      model: 'Sentra',
    },
  });
  await db.serviceRecord.createMany({
    data: [
      {
        dealershipId: A,
        customerVehicleId: 'a-owned',
        customerId: 'a-customer',
        serviceDate: new Date('2026-03-01'),
        description: 'Oil change',
        totalCost: 89.95,
      },
      {
        dealershipId: A,
        customerVehicleId: 'a-owned',
        customerId: 'a-customer',
        serviceDate: new Date('2026-08-01'),
        description: 'Tire rotation',
      },
    ],
  });
  await db.lead.createMany({
    data: [
      { id: 'a-lead', dealershipId: A, customerId: 'a-customer', source: 'WEB_CHAT' },
      { id: 'b-lead', dealershipId: B, customerId: 'b-customer', source: 'PHONE' },
    ],
  });
}

/** Each test gets fresh fixtures inside a transaction that is always rolled back. */
async function withProvider(
  fn: (provider: MockDealershipProvider) => Promise<void>,
): Promise<void> {
  try {
    await prisma.$transaction(
      async (tx) => {
        await seedFixture(tx);
        await fn(
          new MockDealershipProvider(tx, A, defaultScheduleRules('America/Moncton'), () => NOW),
        );
        throw new Rollback();
      },
      { timeout: 20_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

const providerError = (code: string) =>
  expect.objectContaining({ name: 'DealershipProviderError', code });

describe('MockDealershipProvider (integration — needs PostgreSQL)', () => {
  it('searches inventory with combined filters, only in its own dealership', () =>
    withProvider(async (provider) => {
      const rogues = await provider.searchInventory({ model: 'rogue', yearMin: 2026 });
      expect(rogues.map((v) => v.id)).toEqual(['a-rogue-1', 'a-rogue-2']);

      const available = await provider.searchInventory({
        model: 'Rogue',
        status: ['AVAILABLE'],
        priceMax: 45_000,
      });
      expect(available).toEqual([
        expect.objectContaining({ id: 'a-rogue-1', price: 33_998, status: 'AVAILABLE' }),
      ]);

      expect(
        (await provider.searchInventory({ features: ['AWD', 'Heated seats'] })).map((v) => v.id),
      ).toEqual(['a-rogue-1']);
      expect(
        (await provider.searchInventory({ condition: ['USED'], mileageMax: 50_000 })).map(
          (v) => v.id,
        ),
      ).toEqual(['a-sentra']);
      expect((await provider.searchInventory({ limit: 1 })).length).toBe(1);
    }));

  it('maps vehicles to the domain shape and hides other dealerships’ vehicles', () =>
    withProvider(async (provider) => {
      const vehicle = await provider.getVehicle('a-rogue-1');
      expect(vehicle).toMatchObject({
        dealershipId: A,
        vin: 'VINA1',
        price: 33_998,
        source: 'MOCK',
      });
      expect(vehicle?.trim).toBeUndefined(); // null in the database → absent in the domain
      expect(await provider.getVehicle('b-rogue')).toBeNull();
    }));

  it('finds customers by id, case-insensitive email or any phone format', () =>
    withProvider(async (provider) => {
      expect(await provider.findCustomer({ email: 'ada.test@EXAMPLE.com' })).toMatchObject({
        id: 'a-customer',
        preferredLocale: 'fr-CA',
      });
      expect((await provider.findCustomer({ phone: '(506) 555-0190' }))?.id).toBe('a-customer');
      expect((await provider.findCustomer({ customerId: 'a-customer' }))?.id).toBe('a-customer');
      expect(await provider.findCustomer({ email: 'bo.test@example.com' })).toBeNull();
      expect(await provider.findCustomer({})).toBeNull();
    }));

  it('returns service history newest first, only for its own vehicles', () =>
    withProvider(async (provider) => {
      const history = await provider.getServiceHistory('a-owned');
      expect(history.map((r) => r.description)).toEqual(['Tire rotation', 'Oil change']);
      expect(history[1]).toMatchObject({ vehicleId: 'a-owned', totalCost: 89.95 });
    }));

  it('lists open slots from now onwards and rejects windows over 14 days', () =>
    withProvider(async (provider) => {
      const slots = await provider.getAppointments({
        type: 'TEST_DRIVE',
        from: '2026-10-01T00:00:00Z',
        to: '2026-10-05T23:59:00Z',
      });
      expect(slots[0]?.startsAt).toBe('2026-10-05T12:00:00.000Z'); // 09:00 today, nothing in the past
      await expect(
        provider.getAppointments({
          type: 'SERVICE',
          from: '2026-10-05T00:00:00Z',
          to: '2026-10-30T00:00:00Z',
        }),
      ).rejects.toEqual(providerError('INVALID_REQUEST'));
    }));

  it('books an open slot and refuses it once capacity is used', () =>
    withProvider(async (provider) => {
      const request = {
        customerId: 'a-customer',
        type: 'TEST_DRIVE' as const,
        startsAt: '2026-10-06T13:00:00.000Z',
        vehicleId: 'a-rogue-1',
      };
      const booked = await provider.createAppointment(request);
      expect(booked).toMatchObject({
        dealershipId: A,
        status: 'SCHEDULED',
        endsAt: '2026-10-06T13:30:00.000Z',
      });
      await provider.createAppointment(request);
      await expect(provider.createAppointment(request)).rejects.toEqual(providerError('CONFLICT'));
    }));

  it('reschedules into an open slot and keeps capacity rules', () =>
    withProvider(async (provider) => {
      const base = { customerId: 'a-customer', type: 'TEST_DRIVE' as const };
      const first = await provider.createAppointment({
        ...base,
        startsAt: '2026-10-06T13:00:00.000Z',
      });
      await provider.createAppointment({ ...base, startsAt: '2026-10-06T14:00:00.000Z' });
      await provider.createAppointment({ ...base, startsAt: '2026-10-06T14:00:00.000Z' });

      const moved = await provider.rescheduleAppointment(first.id, '2026-10-06T15:00:00.000Z');
      expect(moved).toMatchObject({
        startsAt: '2026-10-06T15:00:00.000Z',
        endsAt: '2026-10-06T15:30:00.000Z',
      });
      // Its own old booking doesn't block moving within the same slot.
      await expect(
        provider.rescheduleAppointment(first.id, '2026-10-06T15:00:00.000Z'),
      ).resolves.toBeDefined();
      await expect(
        provider.rescheduleAppointment(first.id, '2026-10-06T14:00:00.000Z'),
      ).rejects.toEqual(providerError('CONFLICT'));
      await expect(
        provider.rescheduleAppointment(first.id, '2026-10-04T14:00:00.000Z'),
      ).rejects.toEqual(providerError('CONFLICT'));
    }));

  it('cancels an appointment, which frees its place and can’t be undone by rescheduling', () =>
    withProvider(async (provider) => {
      const base = {
        customerId: 'a-customer',
        type: 'TEST_DRIVE' as const,
        startsAt: '2026-10-06T13:00:00.000Z',
      };
      const one = await provider.createAppointment(base);
      await provider.createAppointment(base);
      const cancelled = await provider.cancelAppointment(one.id, 'Customer called');
      expect(cancelled.status).toBe('CANCELLED');
      await expect(provider.createAppointment(base)).resolves.toBeDefined();
      await expect(
        provider.rescheduleAppointment(one.id, '2026-10-06T16:00:00.000Z'),
      ).rejects.toEqual(providerError('CONFLICT'));
      await expect(provider.cancelAppointment('missing')).rejects.toEqual(
        providerError('NOT_FOUND'),
      );
    }));

  it('refuses times in the past', () =>
    withProvider(async (provider) => {
      await expect(
        provider.createAppointment({
          customerId: 'a-customer',
          type: 'TEST_DRIVE',
          startsAt: '2026-10-02T13:00:00.000Z',
        }),
      ).rejects.toEqual(providerError('CONFLICT'));
    }));

  it('refuses times outside opening hours', () =>
    withProvider(async (provider) => {
      await expect(
        provider.createAppointment({
          customerId: 'a-customer',
          type: 'SERVICE',
          startsAt: '2026-10-06T23:00:00.000Z',
        }),
      ).rejects.toEqual(providerError('CONFLICT'));
    }));

  it('creates and updates leads', () =>
    withProvider(async (provider) => {
      const lead = await provider.createLead({
        customerId: 'a-customer',
        source: 'WEB_CHAT',
        vehicleId: 'a-rogue-1',
        notes: 'Wants AWD',
      });
      expect(lead).toMatchObject({ dealershipId: A, status: 'NEW', vehicleId: 'a-rogue-1' });
      const updated = await provider.updateLead(lead.id, { status: 'CONTACTED', vehicleId: null });
      expect(updated.status).toBe('CONTACTED');
      expect(updated.vehicleId).toBeUndefined();
      expect(updated.notes).toBe('Wants AWD');
    }));

  it('cannot touch another dealership’s customers or leads', () =>
    withProvider(async (provider) => {
      await expect(provider.updateLead('b-lead', { status: 'LOST' })).rejects.toEqual(
        providerError('NOT_FOUND'),
      );
      await expect(
        provider.createLead({ customerId: 'b-customer', source: 'PHONE' }),
      ).rejects.toEqual(providerError('NOT_FOUND'));
      await expect(
        provider.createAppointment({
          customerId: 'b-customer',
          type: 'TEST_DRIVE',
          startsAt: '2026-10-06T13:00:00.000Z',
        }),
      ).rejects.toEqual(providerError('NOT_FOUND'));
    }));

  it('rejects a reference to another dealership’s vehicle', () =>
    withProvider(async (provider) => {
      // Last statement: Postgres aborts the transaction after the foreign-key violation.
      const error = await provider
        .createLead({ customerId: 'a-customer', source: 'WEB_CHAT', vehicleId: 'b-rogue' })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DealershipProviderError);
      expect(error).toMatchObject({ code: 'NOT_FOUND' });
    }));
});
