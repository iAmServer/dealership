import { createVectorStoreFactory } from '@dealership/ai';
import { createPrismaClient } from '@dealership/database';
import { documentStorageKey, LocalFileStorage } from '@dealership/integrations';
import type { EmbeddingGenerationJob } from '@dealership/types';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PermanentIngestionError, type KnowledgeDeps } from './deps.js';
import { embedDocument, markFailed } from './embedding.processor.js';
import { indexDocument } from './indexing.processor.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const runId = randomUUID().slice(0, 8);
const A = `test-kb-a-${runId}`;
const B = `test-kb-b-${runId}`;
const root = await mkdtemp(join(tmpdir(), 'kb-files-'));
const storage = new LocalFileStorage(root);
const queued: EmbeddingGenerationJob[] = [];
const deps: KnowledgeDeps = {
  prisma,
  storage,
  vectorStores: createVectorStoreFactory({}),
  enqueueEmbedding: async (job) => void queued.push(job),
};

async function addDocument(
  dealershipId: string,
  sourceId: string,
  fileName: string,
  content: string,
  format: 'TEXT' | 'FAQ' = 'TEXT',
) {
  const id = `doc-${randomUUID().slice(0, 8)}`;
  const storageKey = documentStorageKey(dealershipId, id, fileName);
  await storage.put(storageKey, new TextEncoder().encode(content));
  await prisma.document.create({
    data: {
      id,
      dealershipId,
      knowledgeSourceId: sourceId,
      title: fileName,
      fileName,
      storageKey,
      format,
      status: 'PENDING',
    },
  });
  return id;
}

/** Runs both ingestion steps, as the two queues would. */
async function ingest(dealershipId: string, documentId: string) {
  const result = await indexDocument(deps, { dealershipId, documentId });
  const job = queued.pop();
  if (job) await embedDocument(deps, job);
  return result;
}

beforeAll(async () => {
  for (const id of [A, B]) {
    await prisma.dealership.create({ data: { id, name: id, slug: id, isDemo: true } });
    await prisma.knowledgeSource.create({
      data: { id: `${id}-src`, dealershipId: id, type: 'INTERNAL_DOCUMENT', name: 'Policies' },
    });
  }
});

afterAll(async () => {
  await prisma.document.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.knowledgeSource.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.dealership.deleteMany({ where: { id: { in: [A, B] } } });
  await prisma.$disconnect();
  await rm(root, { recursive: true, force: true });
});

describe('knowledge ingestion (integration — needs PostgreSQL)', () => {
  it('indexes a document into chunks and vectors, and completes its source', async () => {
    const id = await addDocument(
      A,
      `${A}-src`,
      'service-policy.txt',
      'Our service department is open from Monday to Friday, 7:30 to 5:30.\n\nWe offer a free shuttle within Moncton.',
    );
    expect(await ingest(A, id)).toBe('queued');

    const document = await prisma.document.findUniqueOrThrow({
      where: { id },
      include: { chunks: true },
    });
    expect(document).toMatchObject({
      status: 'COMPLETED',
      language: 'en',
      chunkCount: 1,
      errorMessage: null,
    });
    expect(document.chunks[0]).toMatchObject({
      chunkIndex: 0,
      vectorId: `${id}#0`,
      language: 'en',
    });

    const results = await deps.vectorStores(A).search('free shuttle Moncton');
    expect(results[0]?.metadata).toMatchObject({
      dealershipId: A,
      documentId: id,
      sourceId: `${A}-src`,
      documentType: 'INTERNAL_DOCUMENT',
      language: 'en',
    });
    expect(await deps.vectorStores(B).search('free shuttle Moncton')).toEqual([]);

    const source = await prisma.knowledgeSource.findUniqueOrThrow({ where: { id: `${A}-src` } });
    expect(source).toMatchObject({ status: 'COMPLETED', documentCount: 1, chunkCount: 1 });
    expect(source.lastIndexedAt).not.toBeNull();
  });

  it('skips re-embedding unchanged content, and replaces vectors when it changes', async () => {
    const id = await addDocument(
      A,
      `${A}-src`,
      'hours.txt',
      'The showroom is open on Saturday from nine to five.',
    );
    await ingest(A, id);
    expect(await indexDocument(deps, { dealershipId: A, documentId: id })).toBe('unchanged');
    expect(queued).toEqual([]);

    const document = await prisma.document.findUniqueOrThrow({ where: { id } });
    await storage.put(
      document.storageKey!,
      new TextEncoder().encode('The showroom is now closed on Saturday.'),
    );
    await ingest(A, id);
    const results = await deps.vectorStores(A).search('showroom Saturday', { topK: 10 });
    expect(results.filter((r) => r.metadata.documentId === id).map((r) => r.text)).toEqual([
      'The showroom is now closed on Saturday.',
    ]);
  });

  it('respects an admin language override for every chunk', async () => {
    const id = await addDocument(
      A,
      `${A}-src`,
      'mixed.txt',
      'Our warranty covers the engine and the transmission for five years.',
    );
    await prisma.document.update({ where: { id }, data: { languageOverride: 'fr-CA' } });
    await ingest(A, id);
    const chunks = await prisma.documentChunk.findMany({ where: { documentId: id } });
    expect(chunks.every((chunk) => chunk.language === 'fr-CA')).toBe(true);
  });

  it('fails permanently on content it cannot read, and shows why on the document and source', async () => {
    const id = await addDocument(
      B,
      `${B}-src`,
      'faq.txt',
      'this is not a question and answer list',
      'FAQ',
    );
    await expect(indexDocument(deps, { dealershipId: B, documentId: id })).rejects.toBeInstanceOf(
      PermanentIngestionError,
    );
    await markFailed(
      deps,
      { dealershipId: B, documentId: id },
      'An FAQ needs question/answer pairs',
    );
    expect(await prisma.document.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'FAILED',
      errorMessage: 'An FAQ needs question/answer pairs',
    });
    expect(
      await prisma.knowledgeSource.findUniqueOrThrow({ where: { id: `${B}-src` } }),
    ).toMatchObject({ status: 'FAILED', errorMessage: '1 document(s) failed to index' });
  });

  it('ignores jobs for documents that were deleted or belong to another dealership', async () => {
    const id = await addDocument(
      A,
      `${A}-src`,
      'other.txt',
      'Some text about trade-ins and appraisals.',
    );
    expect(await indexDocument(deps, { dealershipId: B, documentId: id })).toBe('missing');
    expect(await embedDocument(deps, { dealershipId: B, documentId: id })).toBe(0);
    expect(await indexDocument(deps, { dealershipId: A, documentId: 'gone' })).toBe('missing');
  });
});
