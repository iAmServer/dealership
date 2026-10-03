import { createVectorStoreFactory, vectorId } from '@dealership/ai';
import { QUEUES } from '@dealership/config';
import { LocalFileStorage } from '@dealership/integrations';
import type { INestApplication } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILE_STORAGE, KNOWLEDGE_QUEUE, VECTOR_STORES } from '../src/knowledge/knowledge.tokens.js';
import { MAX_UPLOAD_BYTES } from '../src/knowledge/upload-format.js';
import { createTestApp } from './app.js';
import {
  accessTokenFor,
  cleanup,
  createDealership,
  createUser,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-know-a-${runId}`;
const B = `test-know-b-${runId}`;
const email = (who: string) => `${who}-${runId}@knowledge-test.example.com`;

const root = await mkdtemp(join(tmpdir(), 'knowledge-api-'));
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});
/** A private queue prefix, so a running worker never picks up these test jobs. */
const queue = new Queue(QUEUES.knowledgeIndexing, { connection: redis, prefix: `test-${runId}` });
const vectorStores = createVectorStoreFactory({});
let failVectorDeletes = false;

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, who = 'admin') =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);
const upload = (
  sourceId: string,
  name: string,
  content: string | Buffer,
  fields: Record<string, string> = {},
) => {
  let req = call('post', `/knowledge/sources/${sourceId}/documents`).attach(
    'file',
    Buffer.from(content),
    name,
  );
  for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
  return req;
};
const queuedDocumentIds = async () =>
  (await queue.getJobs(['waiting', 'delayed'])).map((job) => job.data.documentId);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('manager'), role: 'SALES_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(KNOWLEDGE_QUEUE)
      .useValue(queue)
      .overrideProvider(FILE_STORAGE)
      .useValue(new LocalFileStorage(root))
      .overrideProvider(VECTOR_STORES)
      .useValue((dealershipId: string) => {
        const store = vectorStores(dealershipId);
        return {
          ...store,
          dealershipId,
          upsert: store.upsert.bind(store),
          search: store.search.bind(store),
          deleteByDocument: (id: string) =>
            failVectorDeletes
              ? Promise.reject(new Error('Pinecone down'))
              : store.deleteByDocument(id),
        };
      }),
  );
  for (const who of ['admin', 'manager', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await queue.obliterate({ force: true });
  await queue.close();
  await redis.quit();
  await prisma.document.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.knowledgeSource.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
  await rm(root, { recursive: true, force: true });
});

describe('knowledge sources and uploads (integration — needs PostgreSQL and Redis)', () => {
  let sourceId = '';
  let documentId = '';

  it('lets admins create sources and others read them', async () => {
    const { body } = await call('post', '/knowledge/sources')
      .send({ type: 'INTERNAL_DOCUMENT', name: 'Policies' })
      .expect(201);
    sourceId = body.id;
    expect(body).toMatchObject({ status: 'PENDING', documentCount: 0 });
    expect(
      (await call('get', '/knowledge/sources', 'manager').expect(200)).body.map(
        (s: { id: string }) => s.id,
      ),
    ).toEqual([sourceId]);
    await call('post', '/knowledge/sources', 'manager')
      .send({ type: 'TEXT', name: 'x' })
      .expect(403);
    await call('post', '/knowledge/sources').send({ type: 'WEBSITE', name: 'site' }).expect(400);
  });

  it('stores an upload, queues indexing and returns immediately', async () => {
    const { body } = await upload(
      sourceId,
      'Service Policy.md',
      '# Service\nOpen Monday to Friday.',
      { language: 'en' },
    ).expect(201);
    documentId = body.id;
    expect(body).toMatchObject({
      status: 'PENDING',
      format: 'TEXT',
      title: 'Service Policy',
      languageOverride: 'en',
      fileName: 'Service Policy.md',
    });
    expect(existsSync(join(root, A, documentId, 'Service_Policy.md'))).toBe(true);
    expect(await queuedDocumentIds()).toContain(documentId);
    const source = (await call('get', `/knowledge/sources/${sourceId}`).expect(200)).body;
    expect(source).toMatchObject({
      status: 'PROCESSING',
      documentCount: 1,
      documents: [{ id: documentId }],
    });
  });

  it('rejects missing, mismatched, oversized and website uploads', async () => {
    await call('post', `/knowledge/sources/${sourceId}/documents`).expect(400);
    expect((await upload(sourceId, 'fake.pdf', 'not really a pdf').expect(400)).body.code).toBe(
      'UNSUPPORTED_FILE',
    );
    expect(
      (await upload(sourceId, 'big.txt', Buffer.alloc(MAX_UPLOAD_BYTES + 1, 'a')).expect(413)).body
        .code,
    ).toBe('FILE_TOO_LARGE');
    expect(
      (await upload(sourceId, 'huge.txt', Buffer.alloc(MAX_UPLOAD_BYTES + 100, 'a')).expect(413))
        .body.code,
    ).toBe('FILE_TOO_LARGE');
    const website = await prisma.knowledgeSource.create({
      data: { dealershipId: A, type: 'WEBSITE', name: 'Site' },
    });
    expect((await upload(website.id, 'page.txt', 'text').expect(400)).body.code).toBe(
      'UNSUPPORTED_FILE',
    );
  });

  it('re-indexes when the title or language changes, and links translations within the dealership', async () => {
    await queue.drain();
    const { body } = await call('patch', `/knowledge/documents/${documentId}`)
      .send({ languageOverride: null, title: 'Service policy' })
      .expect(200);
    expect(body).toMatchObject({ status: 'PENDING', title: 'Service policy' });
    expect(body.languageOverride).toBeUndefined();
    expect(await queuedDocumentIds()).toEqual([documentId]);

    const french = (
      await upload(sourceId, 'politique.txt', 'Ouvert du lundi au vendredi.', {
        language: 'fr-CA',
      }).expect(201)
    ).body;
    await call('patch', `/knowledge/documents/${french.id}`)
      .send({ translationOfId: documentId })
      .expect(200);
    await call('patch', `/knowledge/documents/${french.id}`)
      .send({ translationOfId: french.id })
      .expect(400);
    await call('post', `/knowledge/documents/${french.id}/reindex`).expect(202);
  });

  it('keeps other dealerships out', async () => {
    await call('get', `/knowledge/sources/${sourceId}`, 'admin-b').expect(404);
    await call('delete', `/knowledge/documents/${documentId}`, 'admin-b').expect(404);
    await upload(sourceId, 'x.txt', 'x')
      .set('Authorization', `Bearer ${tokens.get('admin-b')}`)
      .expect(404);
  });

  it('deletes a document with its vectors and file, but not if the vector store is down', async () => {
    await vectorStores(A).upsert([
      {
        id: vectorId(documentId, 0),
        text: 'Open Monday to Friday',
        metadata: {
          dealershipId: A,
          documentId,
          sourceId,
          documentType: 'INTERNAL_DOCUMENT',
          title: 't',
          chunkIndex: 0,
        },
      },
    ]);
    failVectorDeletes = true;
    expect((await call('delete', `/knowledge/documents/${documentId}`).expect(503)).body.code).toBe(
      'KNOWLEDGE_UNAVAILABLE',
    );
    expect(await prisma.document.count({ where: { id: documentId } })).toBe(1);

    failVectorDeletes = false;
    await call('delete', `/knowledge/documents/${documentId}`).expect(204);
    expect(await prisma.document.count({ where: { id: documentId } })).toBe(0);
    expect(await vectorStores(A).search('Open Monday')).toEqual([]);
    expect(existsSync(join(root, A, documentId, 'Service_Policy.md'))).toBe(false);
    expect(
      await prisma.auditLog.count({
        where: { action: 'knowledge_document.deleted', entityId: documentId },
      }),
    ).toBe(1);
  });

  it('deletes a whole source', async () => {
    await call('delete', `/knowledge/sources/${sourceId}`).expect(204);
    expect(await prisma.document.count({ where: { knowledgeSourceId: sourceId } })).toBe(0);
    await call('get', `/knowledge/sources/${sourceId}`).expect(404);
  });
});

describe('POST /knowledge/search (integration)', () => {
  const vector = (dealershipId: string, documentId: string, text: string, language: string) => ({
    id: vectorId(documentId, 0),
    text,
    metadata: {
      dealershipId,
      documentId,
      sourceId: 'src',
      documentType: 'FAQ' as const,
      title: documentId,
      chunkIndex: 0,
      language,
    },
  });

  beforeAll(async () => {
    await vectorStores(A).upsert([
      vector(A, 'warranty-en', 'Every new vehicle has a five year powertrain warranty.', 'en'),
      vector(A, 'warranty-fr', 'Chaque véhicule neuf a une garantie de cinq ans.', 'fr-CA'),
    ]);
    await vectorStores(B).upsert([
      vector(B, 'warranty-b', 'Our powertrain warranty lasts ten years.', 'en'),
    ]);
  });

  it("returns the caller's dealership's chunks with scores and metadata", async () => {
    const { body } = await call('post', '/knowledge/search')
      .send({ query: 'powertrain warranty', topK: 5 })
      .expect(200);
    const ids = body.results.map(
      (r: { metadata: { documentId: string } }) => r.metadata.documentId,
    );
    expect(ids).toContain('warranty-en');
    expect(ids).not.toContain('warranty-b');
    expect(body.results[0]).toMatchObject({
      score: expect.any(Number),
      text: expect.any(String),
      metadata: { dealershipId: A, documentType: 'FAQ' },
    });
  });

  it('applies language and type filters, and validates the request', async () => {
    const { body } = await call('post', '/knowledge/search')
      .send({ query: 'garantie', languages: ['fr-CA'] })
      .expect(200);
    expect(
      body.results.map((r: { metadata: { language: string } }) => r.metadata.language),
    ).toEqual(['fr-CA']);
    const none = await call('post', '/knowledge/search')
      .send({ query: 'warranty', documentTypes: ['WEBSITE'] })
      .expect(200);
    expect(none.body.results).toEqual([]);
    await call('post', '/knowledge/search').send({ query: ' ' }).expect(400);
    await call('post', '/knowledge/search').send({ query: 'x', topK: 50 }).expect(400);
    await call('post', '/knowledge/search').send({ query: 'x', dealershipId: B }).expect(400);
  });

  it('is for knowledge managers only', async () => {
    await call('post', '/knowledge/search', 'manager').send({ query: 'warranty' }).expect(403);
  });
});
