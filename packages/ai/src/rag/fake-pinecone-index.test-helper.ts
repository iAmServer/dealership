import type { RecordMetadata } from '@pinecone-database/pinecone';
import type { PineconeIndexLike } from './pinecone/pinecone-vector-store.js';

type Stored = { id: string; values: number[]; metadata?: RecordMetadata };
type Filter = Record<string, { $eq?: unknown; $in?: unknown[] }>;

function matches(metadata: RecordMetadata | undefined, filter: Filter | undefined): boolean {
  return Object.entries(filter ?? {}).every(([key, condition]) => {
    const value = metadata?.[key];
    if ('$eq' in condition) return value === condition.$eq;
    if (condition.$in) return condition.$in.includes(value);
    return true;
  });
}

function cosine(a: number[], b: number[]): number {
  const dot = a.reduce((sum, value, i) => sum + value * b[i]!, 0);
  return dot / (Math.hypot(...a) * Math.hypot(...b) || 1);
}

/**
 * In-memory stand-in for the parts of a Pinecone index the store uses, with
 * namespaces, metadata filters and paginated id listing (2 ids per page, to
 * exercise pagination).
 */
export class FakePineconeIndex {
  readonly namespaces = new Map<string, Map<string, Stored>>();
  readonly queries: { namespace?: string; filter?: object }[] = [];

  private ns(name = '') {
    if (!this.namespaces.has(name)) this.namespaces.set(name, new Map());
    return this.namespaces.get(name)!;
  }

  asIndex(): PineconeIndexLike {
    const upsert: PineconeIndexLike['upsert'] = async ({ records, namespace }) => {
      for (const record of records) this.ns(namespace).set(record.id, record as Stored);
    };
    const query = (async (options: {
      namespace?: string;
      vector: number[];
      topK: number;
      filter?: Filter;
    }) => {
      this.queries.push({ namespace: options.namespace, filter: options.filter });
      const matchesFound = [...this.ns(options.namespace).values()]
        .filter((record) => matches(record.metadata, options.filter))
        .map((record) => ({
          id: record.id,
          metadata: record.metadata,
          score: cosine(options.vector, record.values),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, options.topK);
      return { matches: matchesFound, namespace: options.namespace ?? '' };
    }) as unknown as PineconeIndexLike['query'];
    const listPaginated = (async ({
      namespace,
      prefix = '',
      paginationToken,
    }: {
      namespace?: string;
      prefix?: string;
      paginationToken?: string;
    }) => {
      const ids = [...this.ns(namespace).keys()].filter((id) => id.startsWith(prefix)).sort();
      const start = paginationToken ? Number(paginationToken) : 0;
      const next = start + 2 < ids.length ? String(start + 2) : undefined;
      return {
        vectors: ids.slice(start, start + 2).map((id) => ({ id })),
        pagination: next ? { next } : undefined,
        namespace,
      };
    }) as unknown as PineconeIndexLike['listPaginated'];
    const deleteMany: PineconeIndexLike['deleteMany'] = async (options) => {
      for (const id of options.ids ?? []) this.ns(options.namespace).delete(id);
    };
    return { upsert, query, listPaginated, deleteMany };
  }
}
