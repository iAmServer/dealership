import { describe, expect, it } from 'vitest';
import { apiEnvSchema, parseEnv, workerEnvSchema } from './env.js';

describe('parseEnv', () => {
  it('returns parsed values when valid', () => {
    expect(parseEnv(workerEnvSchema, { REDIS_URL: 'redis://localhost:6379' })).toEqual({
      REDIS_URL: 'redis://localhost:6379',
    });
  });

  it('lists every missing or invalid variable', () => {
    expect(() => parseEnv(workerEnvSchema, {})).toThrow(/REDIS_URL/);
    expect(() => parseEnv(workerEnvSchema, { REDIS_URL: 'http://x' })).toThrow(/REDIS_URL/);
  });

  it('does not echo submitted values in the error', () => {
    let message = '';
    try {
      parseEnv(workerEnvSchema, { REDIS_URL: 'not-a-url-secret' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/REDIS_URL/);
    expect(message).not.toContain('secret');
  });

  it('requires a PostgreSQL URL for the API', () => {
    const url = 'postgresql://user:pass@localhost:5432/db';
    expect(parseEnv(apiEnvSchema, { DATABASE_URL: url })).toEqual({ DATABASE_URL: url });
    expect(() => parseEnv(apiEnvSchema, { DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });
});
