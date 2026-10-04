import { Pinecone } from '@pinecone-database/pinecone';
import { createEmbeddings, type EmbeddingsConfig } from './embeddings/create-embeddings.js';
import { FileVectorStore, InMemoryVectorStore, type MemoryIndex } from './memory-vector-store.js';
import { PineconeVectorStore } from './pinecone/pinecone-vector-store.js';
import { VectorStoreError, type VectorStore } from './vector-store.js';

export interface VectorStoreConfig extends EmbeddingsConfig {
  pineconeApiKey?: string;
  pineconeIndex?: string;
  /** Prefix for per-dealership namespaces (PINECONE_NAMESPACE). */
  pineconeNamespace?: string;
  /** Development fallback: share vectors between processes through files here. */
  localDirectory?: string;
  /** Production: refuse to start without Pinecone and OpenAI. */
  requirePinecone?: boolean;
}

export type VectorStoreFactory = (dealershipId: string) => VectorStore;

/**
 * Pinecone when configured (its own embeddings unless OpenAI is set up, so never
 * the offline stand-in). Otherwise, for development and tests only, a file-
 * backed store (when `localDirectory` is set) or an in-memory one. Each call
 * returns a store bound to one dealership.
 */
export function createVectorStoreFactory(config: VectorStoreConfig): VectorStoreFactory {
  const usePinecone = Boolean(config.pineconeApiKey && config.pineconeIndex);
  if (config.requirePinecone && !usePinecone) {
    throw new VectorStoreError('Production needs PINECONE_API_KEY and PINECONE_INDEX');
  }
  const embeddings = createEmbeddings(config);
  if (usePinecone) {
    const index = new Pinecone({ apiKey: config.pineconeApiKey! }).index({
      name: config.pineconeIndex!,
    });
    return (dealershipId) =>
      new PineconeVectorStore(index, embeddings, dealershipId, config.pineconeNamespace);
  }
  if (config.localDirectory) {
    const directory = config.localDirectory;
    return (dealershipId) => new FileVectorStore(directory, embeddings, dealershipId);
  }
  const memory: MemoryIndex = new Map();
  return (dealershipId) => new InMemoryVectorStore(memory, embeddings, dealershipId);
}
