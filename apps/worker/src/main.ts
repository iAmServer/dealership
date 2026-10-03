import { createVectorStoreFactory } from '@dealership/ai';
import { EMBEDDING_JOB_OPTIONS, QUEUES } from '@dealership/config';
import { parseEnv, workerEnvSchema } from '@dealership/config/node';
import { createPrismaClient } from '@dealership/database';
import { LocalFileStorage } from '@dealership/integrations';
import { Queue } from 'bullmq';
import { join } from 'node:path';
import { startKnowledgeWorkers } from './knowledge/workers.js';
import { connectRedis } from './redis.js';

async function main(): Promise<void> {
  const env = parseEnv(workerEnvSchema);
  const redis = await connectRedis(env.REDIS_URL);
  const prisma = createPrismaClient(env.DATABASE_URL);
  const embeddingQueue = new Queue(QUEUES.embeddingGeneration, { connection: redis });

  const workers = startKnowledgeWorkers(
    {
      prisma,
      storage: new LocalFileStorage(env.FILE_STORAGE_DIR),
      vectorStores: createVectorStoreFactory({
        openAiApiKey: env.OPENAI_API_KEY,
        pineconeApiKey: env.PINECONE_API_KEY,
        pineconeIndex: env.PINECONE_INDEX,
        pineconeNamespace: env.PINECONE_NAMESPACE,
        localDirectory: join(env.FILE_STORAGE_DIR, '_vectors'),
        requirePinecone: env.NODE_ENV === 'production',
      }),
      enqueueEmbedding: async (job) => {
        await embeddingQueue.add('embed', job, EMBEDDING_JOB_OPTIONS);
      },
    },
    redis,
  );
  console.log(`[worker] connected to Redis; processing ${workers.map((w) => w.name).join(', ')}`);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[worker] ${signal} received, shutting down`);
    await Promise.all(workers.map((worker) => worker.close()));
    await embeddingQueue.close();
    await prisma.$disconnect();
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
