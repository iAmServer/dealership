import type { RetrievedDocument, VectorDocument, VectorSearchOptions } from '@dealership/types';

/**
 * Semantic search over one dealership's knowledge (SPEC §24). Every instance is
 * bound to a single dealership when created, like `DealershipProvider`
 * (ADR-0002, ADR-0004), so callers cannot search, write or delete another
 * dealership's vectors.
 */
export interface VectorStore {
  readonly dealershipId: string;
  upsert(documents: VectorDocument[]): Promise<void>;
  search(query: string, options?: VectorSearchOptions): Promise<RetrievedDocument[]>;
  /** Removes every chunk of the document. A no-op if it has none. */
  deleteByDocument(documentId: string): Promise<void>;
}

export class VectorStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VectorStoreError';
  }
}

export const DEFAULT_TOP_K = 5;
export const MAX_TOP_K = 20;

export const vectorId = (documentId: string, chunkIndex: number) => `${documentId}#${chunkIndex}`;

/** Refuses documents for another dealership or with ids that break per-document deletion. */
export function assertUpsertable(dealershipId: string, documents: VectorDocument[]): void {
  for (const document of documents) {
    if (document.metadata.dealershipId !== dealershipId) {
      throw new VectorStoreError(`Document ${document.id} belongs to another dealership`);
    }
    if (document.id !== vectorId(document.metadata.documentId, document.metadata.chunkIndex)) {
      throw new VectorStoreError(`Vector id ${document.id} must be "<documentId>#<chunkIndex>"`);
    }
  }
}

export function topK(options?: VectorSearchOptions): number {
  return Math.min(Math.max(options?.topK ?? DEFAULT_TOP_K, 1), MAX_TOP_K);
}
