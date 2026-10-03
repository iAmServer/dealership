import type { RetrievedDocument, VectorDocument, VectorSearchOptions } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { HashingEmbeddings } from '../embeddings/hashing-embeddings.js';
import { InMemoryVectorStore, type MemoryIndex } from '../memory-vector-store.js';
import type { VectorStore } from '../vector-store.js';
import { KnowledgeRetriever } from './knowledge-retriever.js';

const chunk = (
  dealershipId: string,
  documentId: string,
  text: string,
  extra: Partial<VectorDocument['metadata']> = {},
): VectorDocument => ({
  id: `${documentId}#0`,
  text,
  metadata: {
    dealershipId,
    documentId,
    sourceId: 'src',
    documentType: 'WEBSITE',
    title: documentId,
    chunkIndex: 0,
    ...extra,
  },
});

async function stores() {
  const index: MemoryIndex = new Map();
  const embeddings = new HashingEmbeddings();
  const a = new InMemoryVectorStore(index, embeddings, 'dealer-a');
  const b = new InMemoryVectorStore(index, embeddings, 'dealer-b');
  await a.upsert([
    chunk('dealer-a', 'hours-en', 'The service department is open weekdays from 7:30 to 5:30.', {
      language: 'en',
      url: 'https://a.example.com/service',
    }),
    chunk('dealer-a', 'hours-fr', 'Le service est ouvert en semaine de 7 h 30 à 17 h 30.', {
      language: 'fr-CA',
    }),
    chunk('dealer-a', 'faq', 'The service department offers a free shuttle.', {
      documentType: 'FAQ',
      language: 'en',
    }),
  ]);
  await b.upsert([chunk('dealer-b', 'b-hours', 'The service department is open on Sundays.')]);
  return { a, b };
}

describe('KnowledgeRetriever', () => {
  it('returns LangChain documents with metadata and score, for its own dealership only', async () => {
    const { a } = await stores();
    const docs = await new KnowledgeRetriever(a).invoke('service department open');
    expect(docs.length).toBeGreaterThan(0);
    expect(docs.every((doc) => doc.metadata.dealershipId === 'dealer-a')).toBe(true);
    expect(docs[0]).toMatchObject({
      id: expect.stringMatching(/#0$/),
      pageContent: expect.any(String),
      metadata: { score: expect.any(Number), sourceId: 'src' },
    });
  });

  it('keeps the filters it was built with; the query cannot change them', async () => {
    const { a } = await stores();
    const faqOnly = new KnowledgeRetriever(a, { documentTypes: ['FAQ'], topK: 5 });
    const docs = await faqOnly.invoke('service department');
    expect(docs.map((doc) => doc.metadata.documentId)).toEqual(['faq']);
  });

  it('searches across languages unless told otherwise', async () => {
    const { a } = await stores();
    const all = await new KnowledgeRetriever(a, { topK: 10 }).search('service');
    expect(new Set(all.map((m) => m.metadata.language))).toEqual(new Set(['en', 'fr-CA']));
    const french = await new KnowledgeRetriever(a, { languages: ['fr-CA'] }).search('service');
    expect(french.map((m) => m.metadata.documentId)).toEqual(['hours-fr']);
  });

  it('drops any match from another dealership, even if the store returned one', async () => {
    const leaky: VectorStore = {
      dealershipId: 'dealer-a',
      upsert: async () => undefined,
      deleteByDocument: async () => undefined,
      search: async (
        _query: string,
        _options?: VectorSearchOptions,
      ): Promise<RetrievedDocument[]> => [
        { ...chunk('dealer-b', 'foreign', 'Secret'), score: 0.99 },
        { ...chunk('dealer-a', 'mine', 'Ours'), score: 0.5 },
      ],
    };
    const matches = await new KnowledgeRetriever(leaky).search('anything');
    expect(matches.map((m) => m.metadata.documentId)).toEqual(['mine']);
  });

  it('returns nothing for a blank query without calling the store', async () => {
    const { a } = await stores();
    expect(await new KnowledgeRetriever(a).search('   ')).toEqual([]);
  });
});
