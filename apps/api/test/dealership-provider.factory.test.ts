import {
  DMS_CONTRACT,
  INVENTORY_CONTRACT,
  MERLIN_TEST_INVENTORY,
  MerlinInventoryProvider,
  MockDealershipProvider,
  SertiDmsProvider,
} from '@dealership/integrations';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DealershipProviderFactory } from '../src/integrations/dealership-provider.factory.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const mockDealership = `test-factory-mock-${runId}`;
const legacyDealership = `test-factory-legacy-${runId}`;
const simulated = `test-factory-sim-${runId}`;
const sample = MERLIN_TEST_INVENTORY.find((v) => v.statut === 'DISPONIBLE')!;
const merlinId = (dealershipId: string) => `mrl_${dealershipId}_${sample.noStock}`;

let app: INestApplication;
let factory: DealershipProviderFactory;
let customerId: string;
let customerVehicleId: string;

beforeAll(async () => {
  for (const id of [mockDealership, legacyDealership, simulated])
    await createDealership(prisma, id);
  // A dealership still on a system that is no longer integrated.
  await prisma.dealership.update({
    where: { id: legacyDealership },
    data: { provider: 'KEYLOOP' },
  });
  await prisma.integrationConnection.createMany({
    data: [
      { dealershipId: simulated, side: 'INVENTORY', provider: 'MERLIN' },
      { dealershipId: simulated, side: 'DMS', provider: 'SERTI' },
    ],
  });
  const customer = await prisma.customer.create({
    data: {
      dealershipId: simulated,
      firstName: 'Marie',
      lastName: 'Test',
      email: `m-${runId}@example.com`,
    },
  });
  customerId = customer.id;
  const vehicle = await prisma.customerVehicle.create({
    data: {
      dealershipId: simulated,
      customerId,
      vin: `JN8TEST${runId}`.slice(0, 17).padEnd(17, '0'),
      year: 2019,
      make: 'Nissan',
      model: 'Rogue',
    },
  });
  customerVehicleId = vehicle.id;
  app = await createTestApp();
  factory = app.get(DealershipProviderFactory);
});

afterAll(async () => {
  await app?.close();
  await prisma.integrationConnection.deleteMany({ where: { dealershipId: simulated } });
  await cleanup(prisma, [mockDealership, legacyDealership, simulated], []);
  await prisma.$disconnect();
});

describe('DealershipProviderFactory (integration — needs PostgreSQL)', () => {
  it('returns a mock provider bound to the dealership', async () => {
    expect((await factory.forDealership(mockDealership)).dealershipId).toBe(mockDealership);
    for (const side of ['CRM', 'INVENTORY', 'DMS'] as const)
      expect(await factory.forSide(mockDealership, side)).toBeInstanceOf(MockDealershipProvider);
  });

  it('refuses a dealership on a system no longer integrated, instead of serving mock data', async () => {
    await expect(factory.forDealership(legacyDealership)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
  });

  it('serves inventory from Merlin and the DMS from Serti (simulated) when connected', async () => {
    expect(await factory.forSide(simulated, 'INVENTORY')).toBeInstanceOf(MerlinInventoryProvider);
    expect(await factory.forSide(simulated, 'DMS')).toBeInstanceOf(SertiDmsProvider);
    expect(await factory.forSide(simulated, 'CRM')).toBeInstanceOf(MockDealershipProvider);
  });

  it('passes the inventory contract on Merlin', async () => {
    const inventory = await factory.forSide(simulated, 'INVENTORY');
    for (const contract of INVENTORY_CONTRACT)
      await contract.run(inventory as MerlinInventoryProvider, {
        vehicleId: merlinId(simulated),
        otherDealershipVehicleId: merlinId(mockDealership),
      });
  });

  it('passes the DMS contract on Serti', async () => {
    const dms = await factory.forSide(simulated, 'DMS');
    for (const contract of DMS_CONTRACT)
      await contract.run(dms as SertiDmsProvider, {
        serviceVehicleId: customerVehicleId,
        customerId,
        appointmentType: 'SERVICE',
      });
  });

  it('a lead on a Merlin vehicle keeps a reference row of only that vehicle', async () => {
    const provider = await factory.forDealership(simulated);
    expect(await prisma.vehicle.count({ where: { dealershipId: simulated } })).toBe(0);
    const lead = await provider.createLead({
      customerId,
      source: 'WEB_CHAT',
      vehicleId: merlinId(simulated),
    });
    expect(lead.vehicleId).toBe(merlinId(simulated));
    const rows = await prisma.vehicle.findMany({ where: { dealershipId: simulated } });
    expect(rows).toEqual([
      expect.objectContaining({
        id: merlinId(simulated),
        source: 'MERLIN',
        externalId: sample.noStock,
        vin: sample.niv,
      }),
    ]);
    await expect(
      provider.createLead({ customerId, source: 'WEB_CHAT', vehicleId: merlinId(mockDealership) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a service booking goes to Serti', async () => {
    const provider = await factory.forDealership(simulated);
    const [slot] = await provider.getAppointments({
      type: 'SERVICE',
      from: new Date().toISOString(),
      to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    const appointment = await provider.createAppointment({
      customerId,
      type: 'SERVICE',
      startsAt: slot!.startsAt,
      customerVehicleId,
    });
    expect(factory.simulated.serti.booking(appointment.id)).toMatchObject({
      debut: appointment.startsAt,
      niv: expect.stringMatching(/^JN8TEST/),
    });
    await provider.cancelAppointment(appointment.id);
    expect(factory.simulated.serti.booking(appointment.id)).toBeUndefined();
  });

  it('rejects unknown dealerships', async () => {
    await expect(factory.forDealership(`missing-${runId}`)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
