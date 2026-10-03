import type { RetrievedDocument, VectorDocument, VectorSearchOptions } from '@dealership/types';
import type { Embeddings } from '@langchain/core/embeddings';
import { assertUpsertable, topK, type VectorStore } from './vector-store.js';

interface StoredVector {
  document: VectorDocument;
  values: number[];
}

/** Shared storage across dealerships, like a real index; each store only sees its own. */
export type MemoryIndex = Map<string, StoredVector>;

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

/** For tests and local development without Pinecone. */
export class InMemoryVectorStore implements VectorStore {
  constructor(
    private readonly index: MemoryIndex,
    private readonly embeddings: Embeddings,
    readonly dealershipId: string,
  ) {}

  async upsert(documents: VectorDocument[]): Promise<void> {
    assertUpsertable(this.dealershipId, documents);
    const values = await this.embeddings.embedDocuments(documents.map((d) => d.text));
    documents.forEach((document, i) =>
      this.index.set(this.key(document.id), { document, values: values[i]! }),
    );
  }

  async search(query: string, options?: VectorSearchOptions): Promise<RetrievedDocument[]> {
    const queryValues = await this.embeddings.embedQuery(query);
    return [...this.index.values()]
      .filter(({ document: { metadata } }) => metadata.dealershipId === this.dealershipId)
      .filter(
        ({ document: { metadata } }) =>
          !options?.documentTypes || options.documentTypes.includes(metadata.documentType),
      )
      .filter(
        ({ document: { metadata } }) =>
          !options?.languages || options.languages.includes(metadata.language ?? ''),
      )
      .map(({ document, values }) => ({ ...document, score: cosine(queryValues, values) }))
      .filter((match) => match.score >= (options?.minScore ?? Number.NEGATIVE_INFINITY))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK(options));
  }

  async deleteByDocument(documentId: string): Promise<void> {
    for (const [key, { document }] of this.index) {
      if (
        document.metadata.dealershipId === this.dealershipId &&
        document.metadata.documentId === documentId
      ) {
        this.index.delete(key);
      }
    }
  }

  private key(id: string): string {
    return `${this.dealershipId}/${id}`;
  }
}
