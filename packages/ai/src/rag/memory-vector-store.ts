import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RetrievedDocument, VectorDocument, VectorSearchOptions } from '@dealership/types';
import type { Embeddings } from '@langchain/core/embeddings';
import { assertUpsertable, topK, type VectorStore } from './vector-store.js';

interface StoredVector {
  document: VectorDocument;
  values: number[];
}

/** Loads and saves one dealership's vectors. */
interface LocalBackend {
  load(): Promise<StoredVector[]>;
  save(vectors: StoredVector[]): Promise<void>;
}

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

/**
 * Brute-force vector store for development and tests only (no Pinecone keys).
 * Fine for a few thousand chunks; never used in production.
 */
class LocalVectorStore implements VectorStore {
  constructor(
    private readonly backend: LocalBackend,
    private readonly embeddings: Embeddings,
    readonly dealershipId: string,
  ) {}

  async upsert(documents: VectorDocument[]): Promise<void> {
    assertUpsertable(this.dealershipId, documents);
    const values = await this.embeddings.embedDocuments(documents.map((d) => d.text));
    const replaced = new Set(documents.map((d) => d.id));
    const kept = (await this.backend.load()).filter((stored) => !replaced.has(stored.document.id));
    await this.backend.save([
      ...kept,
      ...documents.map((document, i) => ({ document, values: values[i]! })),
    ]);
  }

  async search(query: string, options?: VectorSearchOptions): Promise<RetrievedDocument[]> {
    const queryValues = await this.embeddings.embedQuery(query);
    return (await this.backend.load())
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
    const vectors = await this.backend.load();
    const kept = vectors.filter((stored) => stored.document.metadata.documentId !== documentId);
    if (kept.length !== vectors.length) await this.backend.save(kept);
  }
}

/** Shared storage across dealerships, like a real index; each store only sees its own. */
export type MemoryIndex = Map<string, StoredVector[]>;

/** In-process only: for tests. */
export class InMemoryVectorStore extends LocalVectorStore {
  constructor(index: MemoryIndex, embeddings: Embeddings, dealershipId: string) {
    super(
      {
        load: async () => index.get(dealershipId) ?? [],
        save: async (vectors) => void index.set(dealershipId, vectors),
      },
      embeddings,
      dealershipId,
    );
  }
}

/**
 * One JSON file per dealership, so the API and the worker share vectors in local
 * development without Pinecone. Writes are atomic (temp file, then rename).
 */
export class FileVectorStore extends LocalVectorStore {
  constructor(directory: string, embeddings: Embeddings, dealershipId: string) {
    const file = join(directory, `${encodeURIComponent(dealershipId)}.json`);
    super(
      {
        load: async () => {
          try {
            return JSON.parse(await readFile(file, 'utf8')) as StoredVector[];
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
            throw error;
          }
        },
        save: async (vectors) => {
          await mkdir(directory, { recursive: true });
          const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
          await writeFile(temp, JSON.stringify(vectors));
          await rename(temp, file);
        },
      },
      embeddings,
      dealershipId,
    );
  }
}
