import { Redis } from 'ioredis';

/**
 * Opens the Redis connection the worker's BullMQ queues will share.
 * BullMQ requires `maxRetriesPerRequest: null` on worker connections.
 */
export async function connectRedis(url: string): Promise<Redis> {
  const redis = new Redis(url, { maxRetriesPerRequest: null, lazyConnect: true });
  await redis.connect();
  return redis;
}
