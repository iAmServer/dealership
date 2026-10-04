import { describe, expect, it } from 'vitest';
import { amountKey, checkReply } from './guardrails.js';

const inventory = [{ tool: 'searchInventory', ok: true, data: [{ price: 24999 }] }];

describe('guardrails', () => {
  it('reads amounts in English and French formats, including no-break spaces', () => {
    for (const text of ['$24,999', '$24,999.00', '24 999 $', '24 999,00 $', '24 999 $'])
      expect(amountKey(text), text).toBe('24999');
  });

  it('flags prices no tool returned, whatever the spacing', () => {
    for (const reply of ['Only $19,999!', 'Seulement 19 999 $!', 'Seulement 19 999 $'])
      expect(checkReply(reply, inventory, ''), reply).toBe('UNBACKED_PRICE');
    expect(checkReply('Seulement 24 999 $.', inventory, '')).toBeUndefined();
  });

  it('flags stock claims without an inventory result, in both languages', () => {
    expect(checkReply('Good news, the Rogue is in stock.', [], '')).toBe('UNBACKED_AVAILABILITY');
    expect(checkReply('Bonne nouvelle, le Rogue est en stock.', [], '')).toBe(
      'UNBACKED_AVAILABILITY',
    );
    expect(checkReply('The Rogue is in stock.', inventory, '')).toBeUndefined();
  });

  it('ignores times and plain numbers', () => {
    expect(
      checkReply('We close at 17 h 30 on Saturday, and we have 3 bays.', [], ''),
    ).toBeUndefined();
  });
});
