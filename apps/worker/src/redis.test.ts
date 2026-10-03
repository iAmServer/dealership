import { describe, expect, it } from 'vitest';
import { connectRedis } from './redis.js';

const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';

describe('connectRedis (integration — needs Redis)', () => {
  it('connects with BullMQ-compatible options', async () => {
    const redis = await connectRedis(REDIS_URL);
    try {
      expect(await redis.ping()).toBe('PONG');
      expect(redis.options.maxRetriesPerRequest).toBeNull();
    } finally {
      await redis.quit();
    }
  });
});
