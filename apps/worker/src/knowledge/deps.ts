import type { VectorStoreFactory } from '@dealership/ai';
import type { PrismaClient } from '@dealership/database';
import type { FileStorage } from '@dealership/integrations';
import type { EmbeddingGenerationJob } from '@dealership/types';

/** What the knowledge processors need; tests pass in-memory versions. */
export interface KnowledgeDeps {
  prisma: PrismaClient;
  storage: FileStorage;
  vectorStores: VectorStoreFactory;
  enqueueEmbedding: (job: EmbeddingGenerationJob) => Promise<void>;
}

/** Ends retries for problems that won't fix themselves (bad file, unsupported format). */
export class PermanentIngestionError extends Error {}
