import { Document } from '@langchain/core/documents';
import { BaseRetriever } from '@langchain/core/retrievers';
import type { RetrievedDocument, VectorMetadata, VectorSearchOptions } from '@dealership/types';
import type { VectorStore } from '../vector-store.js';

export type KnowledgeChunk = Document<VectorMetadata & { score: number }>;

/**
 * LangChain retriever over one dealership's knowledge (SPEC §20, §25). The tenant
 * comes from the store it is built with and the search options are fixed at
 * construction, so nothing at query time (a user, or the LLM through a tool) can
 * widen the search to another dealership or other document types.
 *
 * Retrieval is cross-lingual (SPEC §46): no language filter unless one is set here.
 */
export class KnowledgeRetriever extends BaseRetriever<KnowledgeChunk['metadata']> {
  lc_namespace = ['dealership', 'rag', 'retrievers'];

  constructor(
    private readonly store: VectorStore,
    private readonly options: Readonly<VectorSearchOptions> = {},
  ) {
    super();
  }

  get dealershipId(): string {
    return this.store.dealershipId;
  }

  /** The matches with their scores, for callers that don't need LangChain Documents. */
  async search(query: string): Promise<RetrievedDocument[]> {
    const text = query.trim();
    if (!text) return [];
    const matches = await this.store.search(text, this.options);
    // Defence in depth: the store already filters, but a match from another tenant must never leave here.
    return matches.filter((match) => match.metadata.dealershipId === this.store.dealershipId);
  }

  override async _getRelevantDocuments(query: string): Promise<KnowledgeChunk[]> {
    return (await this.search(query)).map(
      (match) =>
        new Document({
          id: match.id,
          pageContent: match.text,
          metadata: { ...match.metadata, score: match.score },
        }),
    );
  }
}
