import type { ToolContext } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from './catalog.js';
import { ToolExecutor } from './executor.js';
import { fakeDeals, fakeInventory } from './fake-inventory.js';
import { fakeSales } from './fake-sales.js';
import type { ToolServices } from './services.js';

const context: ToolContext = { dealershipId: 'dealer-a', conversationId: 'conv-1', locale: 'en' };

function setup() {
  const inventory = fakeInventory();
  const search = vi.spyOn(inventory, 'search');
  const services: ToolServices = {
    dealership: { getProfile: vi.fn() },
    knowledge: { search: vi.fn(async () => []) },
    inventory,
    deals: fakeDeals(),
    ...fakeSales(),
  };
  const executor = new ToolExecutor(ALL_TOOLS, { services });
  return { search, executor, session: executor.session(context) };
}

const ids = (data: unknown) => (data as { vehicles: { id: string }[] }).vehicles.map((v) => v.id);

describe('searchInventory', () => {
  it('nothing matching is not an error: it suggests the nearest matches and says what was relaxed', async () => {
    const { session } = setup();
    const result = await session.call('searchInventory', { model: 'Rogue', priceMax: 20_000 });
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      count: 0,
      vehicles: [],
      relaxed: ['priceMax'],
      suggestions: expect.arrayContaining([expect.objectContaining({ model: 'Rogue' })]),
    });
    // No Sentra at all: what the dealership does have, saying the model was dropped.
    const other = await session.call('searchInventory', { model: 'Sentra' });
    expect(other.data).toMatchObject({
      count: 0,
      vehicles: [],
      relaxed: ['model', 'trim', 'features'],
    });
    expect((other.data as { suggestions: unknown[] }).suggestions.length).toBeGreaterThan(0);
  });

  it('returns only vehicles for sale by default, with an explicit availableNow', async () => {
    const { session, search } = setup();
    const result = await session.call('searchInventory', { model: 'rogue' });
    expect(result.ok).toBe(true);
    expect(ids(result.data)).toEqual(['veh-rogue-sv', 'veh-rogue-s']);
    expect(search).toHaveBeenCalledWith(context, {
      model: 'rogue',
      status: ['AVAILABLE', 'IN_TRANSIT'],
      limit: 5,
    });
    const [first] = (result.data as { vehicles: Record<string, unknown>[] }).vehicles;
    expect(first).toMatchObject({ availableNow: true, price: 37_998, stockNumber: 'R2601' });
    // Tenant and provider details never reach the model.
    expect(first).not.toHaveProperty('dealershipId');
    expect(first).not.toHaveProperty('source');
  });

  it('shows sold and reserved vehicles only when asked, marked as not available', async () => {
    const { session } = setup();
    const result = await session.call('searchInventory', {
      model: 'Rogue',
      includeUnavailable: true,
    });
    const vehicles = (result.data as { vehicles: { id: string; availableNow: boolean }[] })
      .vehicles;
    expect(vehicles.find((v) => v.id === 'veh-rogue-sl')).toMatchObject({ availableNow: false });
  });

  it('reports an empty search as data, not an error', async () => {
    const { session } = setup();
    const result = await session.call('searchInventory', { model: 'GT-R' });
    expect(result).toMatchObject({ ok: true, data: { count: 0, vehicles: [] } });
  });

  it('validates filters before the provider is called', async () => {
    const { session, search } = setup();
    const result = await session.call('searchInventory', { priceMax: -5, color: 'red' });
    expect(result).toMatchObject({ ok: false, errorCode: 'INVALID_INPUT' });
    expect(search).not.toHaveBeenCalled();
  });
});

describe('getVehicle and compareVehicles', () => {
  it('gives full details, and a sold vehicle is never availableNow', async () => {
    const { session } = setup();
    const result = await session.call('getVehicle', { vehicleId: 'veh-rogue-sl' });
    expect(result.data).toMatchObject({
      status: 'SOLD',
      availableNow: false,
      vin: expect.any(String),
    });
  });

  it("can't see another dealership's vehicle: not found, not a failure", async () => {
    const { executor } = setup();
    const other = executor.session({ ...context, dealershipId: 'dealer-b' });
    const result = await other.call('getVehicle', { vehicleId: 'veh-rogue-sv' });
    expect(result).toMatchObject({ ok: false, errorCode: 'VEHICLE_NOT_FOUND' });
    expect(other.failures).toBe(0);
  });

  it('compares 2 to 4 different vehicles and returns only the differences', async () => {
    const { session } = setup();
    const result = await session.call('compareVehicles', {
      vehicleIds: ['veh-rogue-sv', 'veh-rogue-s'],
    });
    const data = result.data as {
      differences: { field: string }[];
      features: { feature: string }[];
    };
    expect(data.differences.map((d) => d.field)).toEqual(['trim', 'price', 'msrp']);
    expect(data.features.map((f) => f.feature)).toEqual(['Heated seats', 'ProPILOT Assist']);
    expect(
      await session.call('compareVehicles', { vehicleIds: ['veh-rogue-sv', 'veh-rogue-sv'] }),
    ).toMatchObject({ ok: false, errorCode: 'INVALID_INPUT' });
    expect(
      await session.call('compareVehicles', { vehicleIds: ['veh-rogue-sv', 'nope'] }),
    ).toMatchObject({ ok: false, errorCode: 'VEHICLE_NOT_FOUND' });
  });
});

describe('per-agent tool sets', () => {
  it('binds and runs only the tools an agent is allowed', async () => {
    const { session, search } = setup();
    const allowed = new Set(['getDealershipInfo', 'searchKnowledge']);
    expect(session.definitionsFor(allowed).map((d) => d.function.name)).toEqual([
      'getDealershipInfo',
      'searchKnowledge',
    ]);
    const result = await session.call('searchInventory', { model: 'Rogue' }, allowed);
    expect(result).toMatchObject({ ok: false, errorCode: 'UNKNOWN_TOOL' });
    expect(search).not.toHaveBeenCalled();
  });
});
