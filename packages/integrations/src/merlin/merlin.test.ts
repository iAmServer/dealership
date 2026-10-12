import { describe, expect, it, vi } from 'vitest';
import { INVENTORY_CONTRACT } from '../contract/provider-contract.js';
import { composeDealershipProvider, DealershipProviderError } from '../dealership-provider.js';
import { MERLIN_TEST_INVENTORY, SimulatedMerlinClient } from './merlin.client.js';
import { MerlinInventoryProvider } from './merlin.provider.js';

const fakeDb = () => {
  const upsert = vi.fn(async () => ({}));
  return { db: { vehicle: { upsert } } as never, upsert };
};
const merlin = (dealershipId = 'dealer-a') =>
  new MerlinInventoryProvider(dealershipId, new SimulatedMerlinClient(), fakeDb().db);

describe('Merlin (simulated)', () => {
  const sample = MERLIN_TEST_INVENTORY.find((v) => v.statut === 'DISPONIBLE')!;
  const fixture = {
    vehicleId: `mrl_dealer-a_${sample.noStock}`,
    otherDealershipVehicleId: `mrl_dealer-b_${sample.noStock}`,
  };

  for (const contract of INVENTORY_CONTRACT)
    it(`contract: ${contract.name}`, () => contract.run(merlin(), fixture));

  it('maps Merlin vehicles to ours, live (no local copy)', async () => {
    const [rogue] = await merlin().searchInventory({ model: 'rogue', trim: 'SV', limit: 1 });
    expect(rogue).toMatchObject({
      id: expect.stringMatching(/^mrl_dealer-a_M26-/),
      make: 'Nissan',
      model: 'Rogue',
      trim: 'SV',
      condition: 'NEW',
      source: 'MERLIN',
    });
  });

  it('filters sold vehicles out when asked for available ones, and by features', async () => {
    const all = await merlin().searchInventory({ limit: 100 });
    expect(all.some((v) => v.status === 'SOLD')).toBe(true);
    const available = await merlin().searchInventory({ status: ['AVAILABLE'], limit: 100 });
    expect(available.every((v) => v.status === 'AVAILABLE')).toBe(true);
    const thirdRow = await merlin().searchInventory({ features: ['third row'] });
    expect(thirdRow.length).toBeGreaterThan(0);
    expect(thirdRow.every((v) => v.features.includes('Third row'))).toBe(true);
  });

  it('keeps a reference row for a vehicle a lead points at, and refuses an unknown one', async () => {
    const { db, upsert } = fakeDb();
    const provider = new MerlinInventoryProvider('dealer-a', new SimulatedMerlinClient(), db);
    await provider.ensureReference(fixture.vehicleId);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: fixture.vehicleId },
        create: expect.objectContaining({
          dealershipId: 'dealer-a',
          stockNumber: sample.noStock,
          vin: sample.niv,
          source: 'MERLIN',
          externalId: sample.noStock,
        }),
      }),
    );
    await expect(provider.ensureReference('mrl_dealer-a_NOPE')).rejects.toBeInstanceOf(
      DealershipProviderError,
    );
    await expect(provider.ensureReference(fixture.otherDealershipVehicleId)).rejects.toThrow();
  });

  it('references the vehicle before a lead is created, through the composed provider', async () => {
    const order: string[] = [];
    const inventory = { ...merlin(), dealershipId: 'dealer-a' } as never as MerlinInventoryProvider;
    inventory.ensureReference = async () => void order.push('reference');
    const crm = {
      dealershipId: 'dealer-a',
      createLead: async () => (order.push('lead'), {}) as never,
    } as never;
    const provider = composeDealershipProvider(crm, inventory, {
      dealershipId: 'dealer-a',
    } as never);
    await provider.createLead({
      customerId: 'c',
      source: 'WEB_CHAT',
      vehicleId: fixture.vehicleId,
    });
    expect(order).toEqual(['reference', 'lead']);
  });
});
