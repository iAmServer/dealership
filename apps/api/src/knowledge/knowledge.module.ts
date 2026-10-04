import { Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { createVectorStoreFactory } from '@dealership/ai';
import { QUEUES } from '@dealership/config';
import type { ApiEnv } from '@dealership/config/node';
import { LocalFileStorage } from '@dealership/integrations';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { join } from 'node:path';
import { API_ENV } from '../config/api-env.js';
import { KnowledgeController } from './knowledge.controller.js';
import { KnowledgeService } from './knowledge.service.js';
import { WebsiteSourcesService } from './website-sources.service.js';
import {
  CRAWL_QUEUE,
  FILE_STORAGE,
  KNOWLEDGE_QUEUE,
  KNOWLEDGE_REDIS,
  VECTOR_STORES,
} from './knowledge.tokens.js';

@Module({
  controllers: [KnowledgeController],
  providers: [
    KnowledgeService,
    WebsiteSourcesService,
    {
      provide: KNOWLEDGE_REDIS,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null }),
    },
    {
      provide: KNOWLEDGE_QUEUE,
      inject: [KNOWLEDGE_REDIS],
      useFactory: (connection: Redis) => new Queue(QUEUES.knowledgeIndexing, { connection }),
    },
    {
      provide: CRAWL_QUEUE,
      inject: [KNOWLEDGE_REDIS],
      useFactory: (connection: Redis) => new Queue(QUEUES.websiteCrawl, { connection }),
    },
    {
      provide: VECTOR_STORES,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) =>
        createVectorStoreFactory({
          openAiApiKey: env.OPENAI_API_KEY,
          pineconeApiKey: env.PINECONE_API_KEY,
          pineconeIndex: env.PINECONE_INDEX,
          pineconeNamespace: env.PINECONE_NAMESPACE,
          embeddingsProvider: env.EMBEDDINGS_PROVIDER,
          // Same directory as the worker, so local development works without Pinecone.
          localDirectory: join(env.FILE_STORAGE_DIR, '_vectors'),
          requirePinecone: env.NODE_ENV === 'production',
        }),
    },
    {
      provide: FILE_STORAGE,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => new LocalFileStorage(env.FILE_STORAGE_DIR),
    },
  ],
  exports: [VECTOR_STORES, KnowledgeService],
})
export class KnowledgeModule implements OnModuleDestroy {
  constructor(
    @Inject(KNOWLEDGE_QUEUE) private readonly queue: Queue,
    @Inject(CRAWL_QUEUE) private readonly crawlQueue: Queue,
    @Inject(KNOWLEDGE_REDIS) private readonly redis: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.crawlQueue.close();
    await this.redis.quit();
  }
}
