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
