/** BullMQ queue names (SPEC §30). */
export const QUEUES = {
  knowledgeIndexing: 'knowledge-indexing',
  embeddingGeneration: 'embedding-generation',
} as const;

const KEEP = { removeOnComplete: 1000, removeOnFail: 5000 } as const;

/** Extraction rarely fails transiently; embedding calls an external API, so it retries longer. */
export const INDEXING_JOB_OPTIONS = {
  ...KEEP,
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
} as const;
export const EMBEDDING_JOB_OPTIONS = {
  ...KEEP,
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
} as const;
