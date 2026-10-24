import { createVectorStoreFactory } from '@dealership/ai';
import {
  CRAWLER_USER_AGENT,
  EMBEDDING_JOB_OPTIONS,
  INDEXING_JOB_OPTIONS,
  QUEUES,
} from '@dealership/config';
import { parseEnv, secretBoxFromEnv, workerEnvSchema } from '@dealership/config/node';
import { createPrismaClient } from '@dealership/database';
import { createRemoteCrmClient, LocalFileStorage } from '@dealership/integrations';
import type { CrmFieldMapping } from '@dealership/types';
import { Queue } from 'bullmq';
import { join } from 'node:path';
import { createHostGuard } from './knowledge/crawler/host-guard.js';
import { openPlaywrightFetcher } from './knowledge/crawler/playwright-fetcher.js';
import { startAnalyticsWorker } from './analytics/workers.js';
import { createFollowUpDrafter } from './follow-up/drafter.js';
import { startFollowUpWorkers } from './follow-up/workers.js';
import { startKnowledgeWorkers } from './knowledge/workers.js';
import { startLearningWorker } from './learning/workers.js';
import { startSyncWorkers } from './sync/workers.js';
import { createNotificationProvider } from './notifications/provider.js';
import { startNotificationWorker } from './notifications/workers.js';
import { connectRedis } from './redis.js';

async function main(): Promise<void> {
  const env = parseEnv(workerEnvSchema);
  const redis = await connectRedis(env.REDIS_URL);
  const prisma = createPrismaClient(env.DATABASE_URL);
  const embeddingQueue = new Queue(QUEUES.embeddingGeneration, { connection: redis });
  const indexingQueue = new Queue(QUEUES.knowledgeIndexing, { connection: redis });

  const workers = startKnowledgeWorkers(
    {
      prisma,
      storage: new LocalFileStorage(env.FILE_STORAGE_DIR),
      vectorStores: createVectorStoreFactory({
        openAiApiKey: env.OPENAI_API_KEY,
        pineconeApiKey: env.PINECONE_API_KEY,
        pineconeIndex: env.PINECONE_INDEX,
        pineconeNamespace: env.PINECONE_NAMESPACE,
        embeddingsProvider: env.EMBEDDINGS_PROVIDER,
        localDirectory: join(env.FILE_STORAGE_DIR, '_vectors'),
        requirePinecone: env.NODE_ENV === 'production',
      }),
      enqueueEmbedding: async (job) => {
        await embeddingQueue.add('embed', job, EMBEDDING_JOB_OPTIONS);
      },
      enqueueIndexing: async (job) => {
        await indexingQueue.add('index', job, INDEXING_JOB_OPTIONS);
      },
      // A fresh guard per crawl, so DNS answers are not cached between crawls.
      openFetcher: () =>
        openPlaywrightFetcher({
          userAgent: CRAWLER_USER_AGENT,
          guard: createHostGuard({ allowPrivate: env.CRAWLER_ALLOW_PRIVATE_HOSTS }),
        }),
      delayMs: env.CRAWLER_DELAY_MS,
    },
    redis,
  );
  workers.push(await startAnalyticsWorker(prisma, redis));
  workers.push(await startLearningWorker(prisma, redis));
  workers.push(startNotificationWorker(prisma, createNotificationProvider(env), redis));
  // Hosted CRMs (HubSpot) sync their contacts; the mock is the local database.
  workers.push(
    ...(await startSyncWorkers(prisma, redis, {
      box: secretBoxFromEnv(env),
      sources: (row, credentials) => {
        const client =
          row.side === 'CRM'
            ? createRemoteCrmClient(
                row.provider,
                credentials,
                (row.fieldMapping as CrmFieldMapping | null) ?? {},
              )
            : undefined;
        return (
          client && { provider: row.provider, fetchPage: (cursor) => client.listContacts(cursor) }
        );
      },
    })),
  );
  workers.push(
    ...(await startFollowUpWorkers(prisma, redis, { draft: createFollowUpDrafter(env) })),
  );
  console.log(`[worker] connected to Redis; processing ${workers.map((w) => w.name).join(', ')}`);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[worker] ${signal} received, shutting down`);
    await Promise.all(workers.map((worker) => worker.close()));
    await embeddingQueue.close();
    await indexingQueue.close();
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
