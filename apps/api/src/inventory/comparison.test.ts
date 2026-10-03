import type { Vehicle } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { compareVehicles } from './comparison.js';

const base: Vehicle = {
  id: 'a',
  dealershipId: 'd',
  vin: 'VIN-A',
  year: 2026,
  make: 'Nissan',
  model: 'Rogue',
  condition: 'NEW',
  status: 'AVAILABLE',
  features: ['AWD', 'Heated seats'],
  source: 'MOCK',
};

describe('compareVehicles', () => {
  const result = compareVehicles([
    { ...base, trim: 'SV', price: 37_998 },
    { ...base, id: 'b', vin: 'VIN-B', trim: 'SL', price: 43_498, features: ['AWD', 'Bose audio'] },
  ]);

  it('marks which attributes differ, keeping vehicle order', () => {
    const row = (field: string) => result.attributes.find((a) => a.field === field);
    expect(row('trim')).toEqual({ field: 'trim', values: ['SV', 'SL'], differs: true });
    expect(row('model')).toEqual({ field: 'model', values: ['Rogue', 'Rogue'], differs: false });
    expect(row('msrp')).toEqual({ field: 'msrp', values: [null, null], differs: false });
  });

  it('lists every feature with which vehicles have it, alphabetically', () => {
    expect(result.features).toEqual([
      { feature: 'AWD', present: [true, true] },
      { feature: 'Bose audio', present: [false, true] },
      { feature: 'Heated seats', present: [true, false] },
    ]);
  });
});
