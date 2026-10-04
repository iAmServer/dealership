import type { Embeddings } from '@langchain/core/embeddings';
import { OpenAIEmbeddings } from '@langchain/openai';
import { Pinecone } from '@pinecone-database/pinecone';
import { HashingEmbeddings } from './hashing-embeddings.js';
import { PineconeEmbeddings } from './pinecone-embeddings.js';

/**
 * text-embedding-3-small is multilingual, so a French question can match an
 * English chunk and vice versa (SPEC §46). Change it only with a full re-index:
 * vectors from different models are not comparable.
 */
export const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';

export type EmbeddingsProvider = 'openai' | 'pinecone';

export interface EmbeddingsConfig {
  openAiApiKey?: string;
  pineconeApiKey?: string;
  /** Who embeds (EMBEDDINGS_PROVIDER). Default: OpenAI when it has a key, otherwise Pinecone. */
  embeddingsProvider?: EmbeddingsProvider;
  model?: string;
}

/** Which provider embeds, or null for the offline stand-in (no key at all). */
export function embeddingsProviderOf(config: EmbeddingsConfig): EmbeddingsProvider | null {
  if (config.embeddingsProvider) return config.embeddingsProvider;
  if (config.openAiApiKey) return 'openai';
  if (config.pineconeApiKey) return 'pinecone';
  return null;
}

/**
 * OpenAI (1536 dimensions) or Pinecone's hosted multilingual-e5-large (1024);
 * the Pinecone index must have the matching dimension. Without any key, the
 * offline stand-in. A chosen provider without its key is an error.
 */
export function createEmbeddings(config: EmbeddingsConfig): Embeddings {
  const provider = embeddingsProviderOf(config);
  if (provider === 'openai') {
    if (!config.openAiApiKey) throw new Error('EMBEDDINGS_PROVIDER=openai needs OPENAI_API_KEY');
    return new OpenAIEmbeddings({
      apiKey: config.openAiApiKey,
      model: config.model ?? DEFAULT_EMBEDDING_MODEL,
    });
  }
  if (provider === 'pinecone') {
    if (!config.pineconeApiKey)
      throw new Error('EMBEDDINGS_PROVIDER=pinecone needs PINECONE_API_KEY');
    return new PineconeEmbeddings(
      new Pinecone({ apiKey: config.pineconeApiKey }).inference,
      config.model,
    );
  }
  return new HashingEmbeddings();
}
