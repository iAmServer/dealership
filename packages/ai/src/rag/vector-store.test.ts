import type { VectorDocument } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { HashingEmbeddings } from './embeddings/hashing-embeddings.js';
import { FakePineconeIndex } from './fake-pinecone-index.test-helper.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileVectorStore, InMemoryVectorStore, type MemoryIndex } from './memory-vector-store.js';
import { createVectorStoreFactory } from './vector-store-factory.js';
import { PineconeVectorStore } from './pinecone/pinecone-vector-store.js';
import { vectorId, type VectorStore } from './vector-store.js';

const embeddings = new HashingEmbeddings();

function chunk(
  dealershipId: string,
  documentId: string,
  chunkIndex: number,
  text: string,
  extra: Partial<VectorDocument['metadata']> = {},
): VectorDocument {
  return {
    id: vectorId(documentId, chunkIndex),
    text,
    metadata: {
      dealershipId,
      documentId,
      sourceId: 'src',
      documentType: 'FAQ',
      title: documentId,
      chunkIndex,
      language: 'en',
      ...extra,
    },
  };
}

/** The same behaviour is required of every VectorStore implementation. */
function contract(name: string, makeStores: () => { a: VectorStore; b: VectorStore }) {
  describe(`${name} (VectorStore contract)`, () => {
    async function seeded() {
      const stores = makeStores();
      await stores.a.upsert([
        chunk(
          'A',
          'hours',
          0,
          'Our service department is open Monday to Friday from 7:30 to 5:30.',
        ),
        chunk('A', 'hours', 1, 'The showroom is open Saturday from 9 to 5.'),
        chunk('A', 'warranty', 0, 'Every new Nissan includes a 3 year basic warranty.', {
          documentType: 'WEBSITE',
        }),
        chunk('A', 'garantie', 0, 'Chaque Nissan neuve comprend une garantie de base de 3 ans.', {
          documentType: 'WEBSITE',
          language: 'fr-CA',
        }),
      ]);
      await stores.b.upsert([
        chunk(
          'B',
          'b-hours',
          0,
          'Service department open Monday to Friday 8 to 4, other dealership.',
        ),
      ]);
      return stores;
    }

    it('finds the most relevant chunks first', async () => {
      const { a } = await seeded();
      const results = await a.search('When is the service department open?', { topK: 2 });
      expect(results[0]?.id).toBe('hours#0');
      expect(results[0]?.metadata).toMatchObject({
        dealershipId: 'A',
        documentId: 'hours',
        chunkIndex: 0,
        language: 'en',
      });
      expect(results[0]?.text).toContain('7:30');
      expect(results[0]!.score).toBeGreaterThan(results[1]!.score);
    });

    it('never returns another dealership’s knowledge', async () => {
      const { a, b } = await seeded();
      const fromA = await a.search('service department open Monday Friday', { topK: 20 });
      expect(fromA.every((result) => result.metadata.dealershipId === 'A')).toBe(true);
      const fromB = await b.search('warranty Nissan', { topK: 20 });
      expect(fromB.map((result) => result.id)).toEqual(['b-hours#0']);
    });

    it('filters by document type, language and minimum score', async () => {
      const { a } = await seeded();
      expect(
        (await a.search('warranty', { documentTypes: ['WEBSITE'], topK: 20 }))
          .map((r) => r.id)
          .sort(),
      ).toEqual(['garantie#0', 'warranty#0']);
      expect((await a.search('garantie', { languages: ['fr-CA'] })).map((r) => r.id)).toEqual([
        'garantie#0',
      ]);
      expect(await a.search('completely unrelated zebra', { minScore: 0.5 })).toEqual([]);
    });

    it('refuses to index another dealership’s documents or malformed ids', async () => {
      const { a } = makeStores();
      await expect(a.upsert([chunk('B', 'x', 0, 'text')])).rejects.toThrow(/another dealership/);
      await expect(a.upsert([{ ...chunk('A', 'x', 0, 'text'), id: 'x-0' }])).rejects.toThrow(
        /<documentId>#<chunkIndex>/,
      );
    });

    it('deletes all chunks of one document, only in its own dealership', async () => {
      const { a, b } = await seeded();
      await b.upsert([
        chunk('B', 'hours', 0, 'Same document id, other dealership: service open Monday.'),
      ]);
      await a.deleteByDocument('hours');
      expect(
        (await a.search('service department open', { topK: 20 })).some(
          (r) => r.metadata.documentId === 'hours',
        ),
      ).toBe(false);
      expect((await b.search('service open Monday', { topK: 20 })).map((r) => r.id)).toContain(
        'hours#0',
      );
      await expect(a.deleteByDocument('does-not-exist')).resolves.toBeUndefined();
    });

    it('replaces a chunk when the same id is upserted again', async () => {
      const { a } = await seeded();
      await a.upsert([chunk('A', 'hours', 0, 'Service is now open Sunday too.')]);
      const results = await a.search('Sunday', { topK: 1 });
      expect(results[0]).toMatchObject({ id: 'hours#0', text: 'Service is now open Sunday too.' });
    });
  });
}

contract('InMemoryVectorStore', () => {
  const index: MemoryIndex = new Map();
  return {
    a: new InMemoryVectorStore(index, embeddings, 'A'),
    b: new InMemoryVectorStore(index, embeddings, 'B'),
  };
});

contract('FileVectorStore', () => {
  const directory = mkdtempSync(join(tmpdir(), 'vectors-'));
  return {
    a: new FileVectorStore(directory, embeddings, 'A'),
    b: new FileVectorStore(directory, embeddings, 'B'),
  };
});

describe('createVectorStoreFactory', () => {
  it('shares vectors between factories through the local directory, like the API and worker do', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'vectors-'));
    await createVectorStoreFactory({ localDirectory: directory })('A').upsert([
      chunk('A', 'doc', 0, 'shared text'),
    ]);
    const results = await createVectorStoreFactory({ localDirectory: directory })('A').search(
      'shared text',
    );
    expect(results.map((r) => r.id)).toEqual(['doc#0']);
  });

  it('refuses to start without Pinecone and OpenAI when they are required', () => {
    expect(() => createVectorStoreFactory({ requirePinecone: true })).toThrow(/PINECONE_API_KEY/);
  });
});

let fake: FakePineconeIndex;
contract('PineconeVectorStore', () => {
  fake = new FakePineconeIndex();
  return {
    a: new PineconeVectorStore(fake.asIndex(), embeddings, 'A', 'test'),
    b: new PineconeVectorStore(fake.asIndex(), embeddings, 'B', 'test'),
  };
});

describe('PineconeVectorStore specifics', () => {
  it('keeps each dealership in its own namespace and still filters on dealershipId', async () => {
    const index = new FakePineconeIndex();
    const store = new PineconeVectorStore(index.asIndex(), embeddings, 'A', 'prod');
    await store.upsert([chunk('A', 'doc', 0, 'hello world')]);
    await store.search('hello', { documentTypes: ['FAQ'] });
    expect([...index.namespaces.keys()]).toEqual(['prod:A']);
    expect(index.queries[0]).toEqual({
      namespace: 'prod:A',
      filter: { dealershipId: { $eq: 'A' }, documentType: { $in: ['FAQ'] } },
    });
  });

  it('stores the chunk text and drops undefined metadata', async () => {
    const index = new FakePineconeIndex();
    const store = new PineconeVectorStore(index.asIndex(), embeddings, 'A');
    await store.upsert([
      chunk('A', 'doc', 0, 'hello world', { url: undefined, language: undefined }),
    ]);
    const stored = index.namespaces.get('dealership:A')!.get('doc#0')!;
    expect(stored.metadata).toMatchObject({ text: 'hello world', dealershipId: 'A' });
    expect(Object.values(stored.metadata!)).not.toContain(undefined);
  });

  it('deletes documents with more chunks than one listing page', async () => {
    const index = new FakePineconeIndex();
    const store = new PineconeVectorStore(index.asIndex(), embeddings, 'A');
    await store.upsert(
      [0, 1, 2, 3, 4]
        .map((i) => chunk('A', 'big', i, `part ${i}`))
        .concat(chunk('A', 'bigger', 0, 'keep me')),
    );
    await store.deleteByDocument('big');
    expect([...index.namespaces.get('dealership:A')!.keys()]).toEqual(['bigger#0']);
  });
});

describe('HashingEmbeddings', () => {
  it('is deterministic, normalized and accent-insensitive', async () => {
    const [one, two] = await embeddings.embedDocuments(['Garantie élargie', 'garantie elargie']);
    expect(one).toEqual(two);
    expect(Math.hypot(...one!)).toBeCloseTo(1);
  });
});
