import type { Index, RecordMetadata } from '@pinecone-database/pinecone';
import type {
  KnowledgeDocumentType,
  RetrievedDocument,
  VectorDocument,
  VectorMetadata,
  VectorSearchOptions,
} from '@dealership/types';
import type { Embeddings } from '@langchain/core/embeddings';
import { assertUpsertable, topK, type VectorStore } from '../vector-store.js';

/** The part of a Pinecone index this store uses; a fake implements it in tests. */
export type PineconeIndexLike = Pick<
  Index<RecordMetadata>,
  'upsert' | 'query' | 'listPaginated' | 'deleteMany'
>;

const UPSERT_BATCH = 100;
const DELETE_BATCH = 1000;

/** Pinecone metadata can't hold undefined values. */
function toRecordMetadata(metadata: VectorMetadata, text: string): RecordMetadata {
  const entries = Object.entries({ ...metadata, text }).filter(([, value]) => value !== undefined);
  return Object.fromEntries(entries) as RecordMetadata;
}

function fromRecordMetadata(metadata: RecordMetadata | undefined): {
  text: string;
  metadata: VectorMetadata;
} {
  const { text, ...rest } = (metadata ?? {}) as Record<string, unknown>;
  return {
    text: String(text ?? ''),
    metadata: {
      dealershipId: String(rest.dealershipId),
      documentId: String(rest.documentId),
      sourceId: String(rest.sourceId),
      documentType: rest.documentType as KnowledgeDocumentType,
      title: String(rest.title),
      url: typeof rest.url === 'string' ? rest.url : undefined,
      chunkIndex: Number(rest.chunkIndex),
      language: typeof rest.language === 'string' ? rest.language : undefined,
    },
  };
}

/**
 * Pinecone-backed store (SPEC §24). Isolation is layered (ADR-0004): each
 * dealership has its own namespace, and every query also filters on
 * `dealershipId`, so a namespace mistake alone can't leak another dealership's
 * knowledge.
 */
export class PineconeVectorStore implements VectorStore {
  private readonly namespace: string;

  constructor(
    private readonly index: PineconeIndexLike,
    private readonly embeddings: Embeddings,
    readonly dealershipId: string,
    namespacePrefix = 'dealership',
  ) {
    this.namespace = `${namespacePrefix}:${dealershipId}`;
  }

  async upsert(documents: VectorDocument[]): Promise<void> {
    assertUpsertable(this.dealershipId, documents);
    for (let start = 0; start < documents.length; start += UPSERT_BATCH) {
      const batch = documents.slice(start, start + UPSERT_BATCH);
      const values = await this.embeddings.embedDocuments(batch.map((d) => d.text));
      await this.index.upsert({
        namespace: this.namespace,
        records: batch.map((document, i) => ({
          id: document.id,
          values: values[i]!,
          metadata: toRecordMetadata(document.metadata, document.text),
        })),
      });
    }
  }

  async search(query: string, options?: VectorSearchOptions): Promise<RetrievedDocument[]> {
    const vector = await this.embeddings.embedQuery(query);
    const filter: Record<string, unknown> = { dealershipId: { $eq: this.dealershipId } };
    if (options?.documentTypes) filter.documentType = { $in: options.documentTypes };
    if (options?.languages) filter.language = { $in: options.languages };
    const response = await this.index.query({
      namespace: this.namespace,
      vector,
      topK: topK(options),
      filter,
      includeMetadata: true,
    });
    return response.matches
      .map((match) => ({
        id: match.id,
        score: match.score ?? 0,
        ...fromRecordMetadata(match.metadata),
      }))
      .filter((match) => match.metadata.dealershipId === this.dealershipId)
      .filter((match) => match.score >= (options?.minScore ?? Number.NEGATIVE_INFINITY));
  }

  /**
   * Lists the document's ids by prefix, then deletes them; works on serverless
   * indexes. All ids are collected first, because deleting while paging would
   * shift the pages and skip ids.
   */
  async deleteByDocument(documentId: string): Promise<void> {
    const ids: string[] = [];
    let paginationToken: string | undefined;
    do {
      const page = await this.index.listPaginated({
        namespace: this.namespace,
        prefix: `${documentId}#`,
        paginationToken,
      });
      ids.push(
        ...(page.vectors ?? [])
          .map((vector) => vector.id)
          .filter((id): id is string => Boolean(id)),
      );
      paginationToken = page.pagination?.next;
    } while (paginationToken);
    for (let start = 0; start < ids.length; start += DELETE_BATCH) {
      await this.index.deleteMany({
        namespace: this.namespace,
        ids: ids.slice(start, start + DELETE_BATCH),
      });
    }
  }
}
