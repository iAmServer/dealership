import { describe, expect, it } from 'vitest';
import { aiConfigFromEnv, apiEnvSchema, parseEnv, workerEnvSchema } from './env.js';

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
    });
    expect(() =>
      parseEnv(apiEnvSchema, { ...valid, DATABASE_URL: 'mysql://localhost/db' }),
    ).toThrow(/DATABASE_URL/);
    expect(() => parseEnv(apiEnvSchema, { ...valid, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  describe('AI models', () => {
    const base = { DATABASE_URL: db, REDIS_URL: 'redis://localhost:6379' };

    it('defaults to one Groq model for every agent, with no backup', () => {
      const env = parseEnv(workerEnvSchema, { ...base, AI_MODEL: '', AI_TEMPERATURE: '' });
      const { apiKey, models } = aiConfigFromEnv(env);
      expect(apiKey).toBeUndefined();
      expect(models.backup).toBeNull();
      for (const settings of Object.values(models.agents))
        expect(settings).toEqual({
          model: 'openai/gpt-oss-120b',
          temperature: 0.2,
          maxOutputTokens: 800,
        });
    });

    it('uses per-agent models only in multi mode', () => {
      const vars = {
        ...base,
        GROQ_API_KEY: 'gsk-test',
        AI_MODEL_SALES: 'openai/gpt-oss-20b',
        AI_BACKUP_MODEL: 'openai/gpt-oss-20b',
        AI_TEMPERATURE: '0.5',
      };
      const single = aiConfigFromEnv(parseEnv(workerEnvSchema, vars));
      expect(single.apiKey).toBe('gsk-test');
      expect(single.models.agents.SALES.model).toBe('openai/gpt-oss-120b');
      expect(single.models.backup).toEqual({
        model: 'openai/gpt-oss-20b',
        temperature: 0.5,
        maxOutputTokens: 800,
      });

      const multi = aiConfigFromEnv(parseEnv(workerEnvSchema, { ...vars, AI_MODEL_MODE: 'multi' }));
      expect(multi.models.agents.SALES).toMatchObject({
        model: 'openai/gpt-oss-20b',
        temperature: 0.5,
      });
      expect(multi.models.agents.SERVICE.model).toBe('openai/gpt-oss-120b');
    });

    it('rejects a model outside the catalog and an unknown mode', () => {
      expect(() => parseEnv(workerEnvSchema, { ...base, AI_MODEL: 'gpt-4o' })).toThrow(/AI_MODEL/);
      expect(() => parseEnv(workerEnvSchema, { ...base, AI_MODEL_MODE: 'many' })).toThrow(
        /AI_MODEL_MODE/,
      );
      expect(() => parseEnv(workerEnvSchema, { ...base, AI_TEMPERATURE: '2' })).toThrow(
        /AI_TEMPERATURE/,
      );
    });
  });
});
