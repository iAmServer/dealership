import { describe, expect, it } from 'vitest';
import { redactPersonalData, redactPersonalText } from './redact-personal.js';

describe('redactPersonalText', () => {
  it('scrubs emails, phone numbers, postal codes and card numbers out of free text', () => {
    expect(
      redactPersonalText(
        'Call me at 506-555-0199 or (506) 555 0100, jo.smith+cars@example.ca, E1C 4M3, card 4111 1111 1111 1111',
      ),
    ).toBe('Call me at [PHONE] or [PHONE], [EMAIL], [POSTAL_CODE], card [NUMBER]');
  });

  it('keeps VINs, prices, years and stock numbers', () => {
    const text = 'VIN 1N4BL4CV5RN123456, stock N2451, $28,995 for the 2024 Rogue, 60 months';
    expect(redactPersonalText(text)).toBe(text);
  });
});

describe('redactPersonalData', () => {
  it('replaces personal keys at any depth and scrubs every string', () => {
    expect(
      redactPersonalData({
        firstName: 'Jo',
        customer: { email: 'jo@example.com', phone: '5065550199', city: 'Moncton' },
        notes: ['reach me at jo@example.com'],
        vehicleId: 'v1',
        name: null,
        price: 28995,
      }),
    ).toEqual({
      firstName: '[REDACTED]',
      customer: { email: '[REDACTED]', phone: '[REDACTED]', city: 'Moncton' },
      notes: ['reach me at [EMAIL]'],
      vehicleId: 'v1',
      name: null,
      price: 28995,
    });
  });

  it('passes other primitives through', () => {
    expect(redactPersonalData(3)).toBe(3);
    expect(redactPersonalData(undefined)).toBeUndefined();
  });
});
