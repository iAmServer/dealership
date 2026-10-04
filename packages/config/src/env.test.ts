import { describe, expect, it } from 'vitest';
import { apiEnvSchema, parseEnv, workerEnvSchema } from './env.js';

describe('parseEnv', () => {
  const db = 'postgresql://user:pass@localhost:5432/db';

  it('returns parsed values when valid, with knowledge defaults', () => {
    const env = parseEnv(workerEnvSchema, {
      DATABASE_URL: db,
      REDIS_URL: 'redis://localhost:6379',
      OPENAI_API_KEY: ' ',
    });
    expect(env).toMatchObject({
      REDIS_URL: 'redis://localhost:6379',
      NODE_ENV: 'development',
      OPENAI_API_KEY: undefined,
    });
    expect(env.FILE_STORAGE_DIR).toMatch(/\/\.data\/files$/);
  });

  it('reads EMBEDDINGS_PROVIDER, treating an empty value as unset', () => {
    const base = { DATABASE_URL: db, REDIS_URL: 'redis://localhost:6379' };
    expect(
      parseEnv(workerEnvSchema, { ...base, EMBEDDINGS_PROVIDER: '' }).EMBEDDINGS_PROVIDER,
    ).toBe(undefined);
    expect(
      parseEnv(workerEnvSchema, { ...base, EMBEDDINGS_PROVIDER: 'pinecone' }).EMBEDDINGS_PROVIDER,
    ).toBe('pinecone');
    expect(() => parseEnv(workerEnvSchema, { ...base, EMBEDDINGS_PROVIDER: 'groq' })).toThrow(
      /EMBEDDINGS_PROVIDER/,
    );
  });

  it('lists every missing or invalid variable', () => {
    expect(() => parseEnv(workerEnvSchema, {})).toThrow(/REDIS_URL/);
    expect(() => parseEnv(workerEnvSchema, { DATABASE_URL: db, REDIS_URL: 'http://x' })).toThrow(
      /REDIS_URL/,
    );
  });

  it('does not echo submitted values in the error', () => {
    let message = '';
    try {
      parseEnv(workerEnvSchema, { DATABASE_URL: db, REDIS_URL: 'not-a-url-secret' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/REDIS_URL/);
    expect(message).not.toContain('secret');
  });

  it('requires a PostgreSQL URL and a strong JWT secret for the API', () => {
    const valid = {
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'x'.repeat(32),
    };
    expect(parseEnv(apiEnvSchema, valid)).toMatchObject({
      ...valid,
      NODE_ENV: 'development',
      KEYLOOP_ENABLED: false,
    });
    expect(parseEnv(apiEnvSchema, { ...valid, KEYLOOP_ENABLED: 'true' }).KEYLOOP_ENABLED).toBe(
      true,
    );
    expect(() =>
      parseEnv(apiEnvSchema, { ...valid, DATABASE_URL: 'mysql://localhost/db' }),
    ).toThrow(/DATABASE_URL/);
    expect(() => parseEnv(apiEnvSchema, { ...valid, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });
});
