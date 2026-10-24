import { resolveDealRules } from '@dealership/config';
import type { ComparedField, DealRules, InventoryFilters, Vehicle } from '@dealership/types';
import type { ToolServices } from './services.js';

const vehicle = (fields: Partial<Vehicle> & Pick<Vehicle, 'id' | 'model' | 'status'>): Vehicle => ({
  dealershipId: 'dealer-a',
  vin: `VIN${fields.id.toUpperCase().padEnd(14, '0')}`,
  year: 2026,
  make: 'Nissan',
  condition: 'NEW',
  bodyStyle: 'SUV',
  features: [],
  source: 'MOCK',
  ...fields,
});

/** Mirrors the seeded scenario vehicles (SPEC §36): available and sold 2026 Rogues, and a Kicks. */
export const SCENARIO_VEHICLES: Vehicle[] = [
  vehicle({
    id: 'veh-rogue-sv',
    stockNumber: 'R2601',
    model: 'Rogue',
    trim: 'SV',
    status: 'AVAILABLE',
    price: 37_998,
    msrp: 38_498,
    mileage: 12,
    features: ['Heated seats', 'ProPILOT Assist', 'Apple CarPlay'],
  }),
  vehicle({
    id: 'veh-rogue-sl',
    stockNumber: 'R2602',
    model: 'Rogue',
    trim: 'SL',
    status: 'SOLD',
    price: 43_498,
    msrp: 44_298,
    mileage: 12,
    features: ['Heated seats', 'ProPILOT Assist', 'Leather seats'],
  }),
  vehicle({
    id: 'veh-rogue-s',
    stockNumber: 'R2603',
    model: 'Rogue',
    trim: 'S',
    status: 'AVAILABLE',
    price: 33_998,
    msrp: 34_298,
    mileage: 12,
    features: ['Apple CarPlay'],
  }),
  vehicle({
    id: 'veh-kicks-sr',
    stockNumber: 'K2601',
    model: 'Kicks',
    trim: 'SR',
    status: 'RESERVED',
    price: 29_498,
    features: ['Apple CarPlay'],
  }),
];

const same = (value: string | undefined, filter?: string) =>
  filter === undefined || value?.toLowerCase() === filter.toLowerCase();

function matches(vehicle: Vehicle, filters: InventoryFilters): boolean {
  return (
    same(vehicle.make, filters.make) &&
    same(vehicle.model, filters.model) &&
    same(vehicle.trim, filters.trim) &&
    same(vehicle.bodyStyle, filters.bodyStyle) &&
    vehicle.year >= (filters.yearMin ?? 0) &&
    vehicle.year <= (filters.yearMax ?? Infinity) &&
    (vehicle.price ?? 0) <= (filters.priceMax ?? Infinity) &&
    (!filters.condition || filters.condition.includes(vehicle.condition)) &&
    (!filters.status || filters.status.includes(vehicle.status)) &&
    (filters.features ?? []).every((f) => vehicle.features.includes(f))
  );
}

const FIELDS: ComparedField[] = ['trim', 'status', 'price', 'msrp', 'mileage'];

/**
 * In-memory inventory for scenario tests and local experiments: the real one goes
 * through the API's provider. Only `dealer-a` has vehicles, so a lookup from another
 * dealership finds nothing.
 */
export function fakeInventory(
  vehicles: Vehicle[] = SCENARIO_VEHICLES,
  /** Floor prices by VIN. */
  floors: Record<string, number> = {},
): ToolServices['inventory'] {
  const own = (dealershipId: string) => vehicles.filter((v) => v.dealershipId === dealershipId);
  const get = (dealershipId: string, id: string) =>
    own(dealershipId).find((v) => v.id === id) ?? null;
  return {
    search: async ({ dealershipId }, filters) =>
      own(dealershipId)
        .filter((v) => matches(v, filters))
        .slice(0, filters.limit ?? 20),
    get: async ({ dealershipId }, id) => get(dealershipId, id),
    floorPrice: async ({ dealershipId }, vin) =>
      own(dealershipId).some((v) => v.vin === vin) ? (floors[vin] ?? null) : null,
    compare: async ({ dealershipId }, ids) => {
      const found = ids.map((id) => get(dealershipId, id));
      if (found.some((v) => !v)) return null;
      const list = found as Vehicle[];
      return {
        vehicles: list,
        attributes: FIELDS.map((field) => {
          const values = list.map((v) => v[field] ?? null);
          return { field, values, differs: new Set(values).size > 1 };
        }),
        features: [...new Set(list.flatMap((v) => v.features))].map((feature) => ({
          feature,
          present: list.map((v) => v.features.includes(feature)),
        })),
      };
    },
  };
}

/** The platform's default deal rules for a fictional dealership in New Brunswick (tests). */
export function fakeDeals(overrides: Partial<DealRules> = {}): ToolServices['deals'] {
  return {
    rules: async () => ({
      ...resolveDealRules({ name: 'Rallye Demo Nissan', province: 'NB' }, null),
      ...overrides,
    }),
  };
}
