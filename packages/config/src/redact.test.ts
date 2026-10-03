import { describe, expect, it } from 'vitest';
import { redactSecrets } from './redact.js';

describe('redactSecrets', () => {
  it('redacts secret-looking keys at any depth and keeps everything else', () => {
    expect(
      redactSecrets({
        email: 'a@example.com',
        password: 'x',
        nested: [{ refreshToken: 'y', note: 'ok' }],
      }),
    ).toEqual({
      email: 'a@example.com',
      password: '[REDACTED]',
      nested: [{ refreshToken: '[REDACTED]', note: 'ok' }],
    });
  });

  it('passes primitives through', () => {
    expect(redactSecrets('text')).toBe('text');
    expect(redactSecrets(null)).toBeNull();
  });
});

describe('redactSecrets for AI runs', () => {
  it('also redacts API keys and card data', () => {
    expect(
      redactSecrets({ apiKey: 'sk-1', api_key: 'sk-2', cardNumber: '4111', cvv: '123', vin: 'X' }),
    ).toEqual({
      apiKey: '[REDACTED]',
      api_key: '[REDACTED]',
      cardNumber: '[REDACTED]',
      cvv: '[REDACTED]',
      vin: 'X',
    });
  });
});
