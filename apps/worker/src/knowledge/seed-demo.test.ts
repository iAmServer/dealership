import { createVectorStoreFactory } from '@dealership/ai';
import { createPrismaClient } from '@dealership/database';
import { LocalFileStorage } from '@dealership/integrations';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemoKnowledge } from './seed-demo.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const runId = randomUUID().slice(0, 8);
const DEMO = `test-seedkb-demo-${runId}`;
const REAL = `test-seedkb-real-${runId}`;
const root = await mkdtemp(join(tmpdir(), 'kb-seed-'));
const vectorStores = createVectorStoreFactory({});
const deps = { prisma, storage: new LocalFileStorage(root), vectorStores };
// Never touch the real seeded demo dealerships.
const seed = () => seedDemoKnowledge(deps, [DEMO, REAL]);

beforeAll(async () => {
  for (const [id, isDemo] of [
    [DEMO, true],
    [REAL, false],
  ] as const) {
    await prisma.dealership.create({ data: { id, name: id, slug: id, isDemo } });
    await prisma.knowledgeSource.createMany({
      data: [
        { id: `${id}-web`, dealershipId: id, type: 'WEBSITE', name: 'Website' },
        { id: `${id}-docs`, dealershipId: id, type: 'INTERNAL_DOCUMENT', name: 'Policies' },
      ],
    });
    await prisma.document.createMany({
      data: [
        {
          id: `${id}-doc-hours-fr`,
          dealershipId: id,
          knowledgeSourceId: `${id}-web`,
          title: 'Heures',
          language: 'fr-CA',
        },
        {
          id: `${id}-doc-returns-en`,
          dealershipId: id,
          knowledgeSourceId: `${id}-docs`,
          title: 'Returns',
          language: 'en',
        },
        {
          id: `${id}-doc-unknown`,
          dealershipId: id,
          knowledgeSourceId: `${id}-docs`,
          title: 'Other',
        },
      ],
    });
  }
});

afterAll(async () => {
  for (const id of [DEMO, REAL]) {
    await prisma.documentChunk.deleteMany({ where: { dealershipId: id } });
    await prisma.document.deleteMany({ where: { dealershipId: id } });
    await prisma.knowledgeSource.deleteMany({ where: { dealershipId: id } });
    await prisma.dealership.delete({ where: { id } });
  }
  await prisma.$disconnect();
  await rm(root, { recursive: true, force: true });
});

describe('seedDemoKnowledge', () => {
  it('indexes known demo documents only, and is searchable in the right language', async () => {
    const first = await seed();
    expect(first).toEqual({ indexed: 2, unchanged: 0 });

    const docs = await prisma.document.findMany({
      where: { dealershipId: { in: [DEMO, REAL] } },
      orderBy: { id: 'asc' },
    });
    const status = Object.fromEntries(docs.map((d) => [d.id, [d.status, d.format]]));
    expect(status[`${DEMO}-doc-hours-fr`]).toEqual(['COMPLETED', 'HTML']);
    expect(status[`${DEMO}-doc-returns-en`]).toEqual(['COMPLETED', 'TEXT']);
    expect(status[`${DEMO}-doc-unknown`]?.[0]).toBe('PENDING');
    expect(status[`${REAL}-doc-hours-fr`]?.[0]).toBe('PENDING');

    const chunks = await prisma.documentChunk.findMany({
      where: { documentId: `${DEMO}-doc-hours-fr` },
    });
    expect(chunks.every((c) => c.language === 'fr-CA')).toBe(true);

    const hits = await vectorStores(DEMO).search('heures du service samedi', { topK: 3 });
    expect(hits.some((h) => h.metadata.documentId === `${DEMO}-doc-hours-fr`)).toBe(true);
  });

  it('skips unchanged content on a second run', async () => {
    const second = await seed();
    expect(second).toEqual({ indexed: 0, unchanged: 2 });
  });
});
