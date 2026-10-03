import { parseEnv, workerEnvSchema } from '@dealership/config';
import { connectRedis } from './redis.js';

async function main(): Promise<void> {
  const env = parseEnv(workerEnvSchema);
  const redis = await connectRedis(env.REDIS_URL);
  console.log('[worker] connected to Redis; no queues registered yet');

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[worker] ${signal} received, shutting down`);
    await redis.quit();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error('[worker] failed to start', error);
  process.exit(1);
});
