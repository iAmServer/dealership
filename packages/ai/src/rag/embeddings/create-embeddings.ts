import type { Embeddings } from '@langchain/core/embeddings';
import { OpenAIEmbeddings } from '@langchain/openai';
import { HashingEmbeddings } from './hashing-embeddings.js';

/**
 * text-embedding-3-small is multilingual, so a French question can match an
 * English chunk and vice versa (SPEC §46). Change it only with a full re-index:
 * vectors from different models are not comparable.
 */
export const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';

export interface EmbeddingsConfig {
  openAiApiKey?: string;
  model?: string;
}

/** OpenAI when a key is configured; otherwise the offline stand-in. */
export function createEmbeddings(config: EmbeddingsConfig): Embeddings {
  if (!config.openAiApiKey) return new HashingEmbeddings();
  return new OpenAIEmbeddings({
    apiKey: config.openAiApiKey,
    model: config.model ?? DEFAULT_EMBEDDING_MODEL,
  });
}
