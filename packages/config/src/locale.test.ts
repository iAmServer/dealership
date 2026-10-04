import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate, formatDateTime, formatPhone, isLocale } from './locale.js';

describe('isLocale', () => {
  it('accepts supported locales only', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fr-CA')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe('formatCurrency', () => {
  it('formats CAD in English and Canadian French', () => {
    expect(formatCurrency(45000, 'en')).toBe('$45,000.00');
    // fr-CA uses narrow/no-break spaces; normalise them for the assertion.
    expect(formatCurrency(45000, 'fr-CA').replace(/\s/g, ' ')).toBe('45 000,00 $');
  });
});

describe('formatDate', () => {
  it('formats in the dealership time zone', () => {
    const date = new Date('2026-10-03T12:00:00Z');
    expect(formatDate(date, 'en')).toBe('October 3, 2026');
    expect(formatDate(date, 'fr-CA')).toBe('3 octobre 2026');
    expect(formatDateTime(new Date('2026-10-05T13:00:00Z'), 'en')).toBe('October 5 at 10:00 AM');
    expect(formatDateTime(new Date('2026-10-05T13:00:00Z'), 'fr-CA')).toBe('5 octobre à 10 h 00');
  });
});

describe('formatPhone', () => {
  it('formats North American numbers per locale', () => {
    expect(formatPhone('+1 506-555-0123', 'en')).toBe('(506) 555-0123');
    expect(formatPhone('5065550123', 'fr-CA')).toBe('506 555-0123');
  });

  it('leaves unrecognised input unchanged', () => {
    expect(formatPhone('12345', 'en')).toBe('12345');
  });
});
