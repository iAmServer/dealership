import { describe, expect, it } from 'vitest';
import { normalizeEmail, normalizePhone } from './contact.js';

describe('normalizePhone', () => {
  it('normalizes North American numbers in any format', () => {
    for (const input of ['(506) 555-0123', '506.555.0123', '+1 506 555 0123', '15065550123']) {
      expect(normalizePhone(input)).toBe('+15065550123');
    }
  });

  it('rejects numbers that are not 10 digits', () => {
    expect(normalizePhone('555-0123')).toBeUndefined();
    expect(normalizePhone('+44 20 7946 0958')).toBeUndefined();
  });
});

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Ada.Test@Example.COM ')).toBe('ada.test@example.com');
  });
});
