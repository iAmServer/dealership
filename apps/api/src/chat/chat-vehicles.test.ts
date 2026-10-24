import type { ToolResult } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { mentionedVehicleIds } from './chat-vehicles.js';

const sv = { id: 'sv', stockNumber: 'RN0001', year: 2026, model: 'Rogue', trim: 'SV' };
const sl = { id: 'sl', stockNumber: 'RN0002', year: 2026, model: 'Rogue', trim: 'SL' };
const civic = { id: 'civic', stockNumber: 'RN0040', year: 2019, model: 'Civic' };
const search = (vehicles: object[], suggestions: object[] = []): ToolResult => ({
  tool: 'searchInventory',
  ok: true,
  data: { count: vehicles.length, vehicles, suggestions },
});

describe('mentionedVehicleIds', () => {
  it('keeps only the vehicles the reply names, in the order they were found', () => {
    const reply = 'The **2026 Rogue SV** is $37,998, and we also have a 2019 Civic.';
    expect(mentionedVehicleIds([search([sl, sv, civic])], reply)).toEqual(['sv', 'civic']);
  });

  it('matches a stock number, suggestions and a single getVehicle result', () => {
    const results: ToolResult[] = [search([], [sl]), { tool: 'getVehicle', ok: true, data: sv }];
    expect(mentionedVehicleIds(results, 'Stock RN0002 and the 2026 Rogue SV.')).toEqual([
      'sl',
      'sv',
    ]);
  });

  it('needs the trim when the vehicle has one, and whole words', () => {
    expect(mentionedVehicleIds([search([sv, sl])], 'We have 2026 Rogues.')).toEqual([]);
    expect(mentionedVehicleIds([search([sv])], 'A 2026 Rogue SVX')).toEqual([]);
  });

  it('ignores failed calls and other tools', () => {
    const results: ToolResult[] = [
      { tool: 'searchInventory', ok: false, errorCode: 'TIMEOUT' },
      { tool: 'findCustomer', ok: true, data: sv },
    ];
    expect(mentionedVehicleIds(results, 'The 2026 Rogue SV')).toEqual([]);
  });
});
