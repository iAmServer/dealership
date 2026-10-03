import { Pinecone } from '@pinecone-database/pinecone';
import { createEmbeddings, type EmbeddingsConfig } from './embeddings/create-embeddings.js';
import { InMemoryVectorStore, type MemoryIndex } from './memory-vector-store.js';
import { PineconeVectorStore } from './pinecone/pinecone-vector-store.js';
import type { VectorStore } from './vector-store.js';

export interface VectorStoreConfig extends EmbeddingsConfig {
  pineconeApiKey?: string;
  pineconeIndex?: string;
  /** Prefix for per-dealership namespaces (PINECONE_NAMESPACE). */
  pineconeNamespace?: string;
}

export type VectorStoreFactory = (dealershipId: string) => VectorStore;

/**
 * Pinecone when configured, otherwise an in-memory store (development and tests
 * only; its contents are lost on restart). Each call returns a store bound to
 * one dealership.
 */
export function createVectorStoreFactory(config: VectorStoreConfig): VectorStoreFactory {
  const embeddings = createEmbeddings(config);
  if (config.pineconeApiKey && config.pineconeIndex) {
    const index = new Pinecone({ apiKey: config.pineconeApiKey }).index({
      name: config.pineconeIndex,
    });
    return (dealershipId) =>
      new PineconeVectorStore(
        index,
        embeddings,
        dealershipId,
        config.pineconeNamespace || undefined,
      );
  }
  const memory: MemoryIndex = new Map();
  return (dealershipId) => new InMemoryVectorStore(memory, embeddings, dealershipId);
}
