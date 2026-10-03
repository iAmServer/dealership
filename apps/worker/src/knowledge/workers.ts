import { QUEUES } from '@dealership/config';
import type { EmbeddingGenerationJob, KnowledgeIndexingJob } from '@dealership/types';
import { UnrecoverableError, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import { PermanentIngestionError, type KnowledgeDeps } from './deps.js';
import { embedDocument, markFailed } from './embedding.processor.js';
import { indexDocument } from './indexing.processor.js';

const isLastAttempt = (job: Job) => job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

/**
 * Wraps a processor: permanent problems stop retries at once; other errors are
 * retried, and the document is marked FAILED only after the last attempt.
 */
function processor<T extends KnowledgeIndexingJob>(
  deps: KnowledgeDeps,
  run: (job: T) => Promise<unknown>,
) {
  return async (job: Job<T>) => {
    try {
      return await run(job.data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Indexing failed';
      const permanent = error instanceof PermanentIngestionError;
      if (permanent || isLastAttempt(job)) await markFailed(deps, job.data, message);
      throw permanent ? new UnrecoverableError(message) : error;
    }
  };
}

export function startKnowledgeWorkers(deps: KnowledgeDeps, connection: Redis): Worker[] {
  return [
    new Worker<KnowledgeIndexingJob>(
      QUEUES.knowledgeIndexing,
      processor(deps, (job) => indexDocument(deps, job)),
      {
        connection,
        concurrency: 2,
      },
    ),
    new Worker<EmbeddingGenerationJob>(
      QUEUES.embeddingGeneration,
      processor(deps, (job) => embedDocument(deps, job)),
      {
        connection,
        concurrency: 4,
      },
    ),
  ];
}
