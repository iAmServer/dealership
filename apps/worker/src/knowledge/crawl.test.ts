import { createVectorStoreFactory, type FetchedPage } from '@dealership/ai';
import { createPrismaClient, refreshSourceStatus } from '@dealership/database';
import { LocalFileStorage } from '@dealership/integrations';
import type { KnowledgeIndexingJob } from '@dealership/types';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crawlSource, type CrawlDeps } from './crawl.processor.js';
import { embedDocument } from './embedding.processor.js';
import { indexDocument } from './indexing.processor.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const runId = randomUUID().slice(0, 8);
const A = `test-crawl-a-${runId}`;
const B = `test-crawl-b-${runId}`;
const SITE = 'https://rallye.example.com';
const root = await mkdtemp(join(tmpdir(), 'crawl-files-'));

/** The fake website the crawler sees; tests change it between crawls. */
let site: Record<string, string | number> = {};
const indexing: KnowledgeIndexingJob[] = [];
const deps: CrawlDeps = {
  prisma,
  storage: new LocalFileStorage(root),
  vectorStores: createVectorStoreFactory({}),
  enqueueEmbedding: async (job) => void (await embedDocument(deps, job)),
  enqueueIndexing: async (job) => void indexing.push(job),
  openFetcher: async () => ({
    fetchRobotsTxt: async () => 'User-agent: *\nDisallow: /private',
    fetchPage: async (url): Promise<FetchedPage> => {
      const entry = site[new URL(url).pathname] ?? 404;
      return typeof entry === 'number'
        ? { url, status: entry, contentType: 'text/html', html: '' }
        : { url, status: 200, contentType: 'text/html', html: entry };
    },
    close: async () => undefined,
  }),
  delayMs: 0,
};

const html = (lang: string, title: string, body: string, alternate?: [string, string]) =>
  `<html lang="${lang}"><head><title>${title}</title>${
    alternate ? `<link rel="alternate" hreflang="${alternate[0]}" href="${alternate[1]}">` : ''
  }</head><body><nav><a href="/en">Home</a> <a href="/en/service">Service</a> <a href="/en/financing">Financing</a> <a href="/private/x">Staff</a></nav><main>${body}</main></body></html>`;

const baseSite = () => ({
  '/en': html('en', 'Rallye Motors', 'Welcome to Rallye Motors in Moncton.', ['fr', '/fr']),
  '/fr': html('fr-CA', 'Rallye Motors', 'Bienvenue chez Rallye Motors à Moncton.', ['en', '/en']),
  '/en/service': html('en', 'Service', 'Our service department is open weekdays from 7:30.'),
  '/en/financing': html('en', 'Financing', 'We offer financing and leasing on every vehicle.'),
});

/** Runs the queued indexing jobs, as the worker would (embedding runs inline in these deps). */
async function drainIndexing() {
  while (indexing.length) await indexDocument(deps, indexing.shift()!);
}

const pages = (dealershipId: string, knowledgeSourceId: string) =>
  prisma.document.findMany({ where: { dealershipId, knowledgeSourceId }, orderBy: { url: 'asc' } });

async function addSource(dealershipId: string, config?: object) {
  const id = `src-${randomUUID().slice(0, 8)}`;
  await prisma.knowledgeSource.create({
    data: { id, dealershipId, type: 'WEBSITE', name: 'Website', url: `${SITE}/en`, config },
  });
  return id;
}

beforeAll(async () => {
  for (const id of [A, B])
    await prisma.dealership.create({ data: { id, name: id, slug: id, isDemo: true } });
});

beforeEach(() => {
  site = baseSite();
  indexing.length = 0;
});

afterAll(async () => {
  await prisma.knowledgeSource.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.dealership.deleteMany({ where: { id: { in: [A, B] } } });
  await prisma.$disconnect();
  await rm(root, { recursive: true, force: true });
});

describe('website crawl (integration — needs PostgreSQL)', () => {
  it('stores both language versions as HTML documents, links them, and indexes them', async () => {
    const sourceId = await addSource(A);
    expect(await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'created' })).toBe(
      'completed',
    );
    expect(indexing).toHaveLength(4);
    await drainIndexing();

    const docs = await pages(A, sourceId);
    expect(docs.map((d) => [d.url, d.language, d.format, d.status])).toEqual([
      [`${SITE}/en`, 'en', 'HTML', 'COMPLETED'],
      [`${SITE}/en/financing`, 'en', 'HTML', 'COMPLETED'],
      [`${SITE}/en/service`, 'en', 'HTML', 'COMPLETED'],
      [`${SITE}/fr`, 'fr-CA', 'HTML', 'COMPLETED'],
    ]);
    const english = docs.find((d) => d.url === `${SITE}/en`)!;
    expect(docs.find((d) => d.url === `${SITE}/fr`)?.translationOfId).toBe(english.id);

    const [hit] = await deps.vectorStores(A).search('service department weekdays');
    expect(hit?.metadata).toMatchObject({ documentType: 'WEBSITE', url: `${SITE}/en/service` });
    expect(await deps.vectorStores(B).search('service department weekdays')).toEqual([]);

    const run = await prisma.crawlRun.findFirstOrThrow({ where: { knowledgeSourceId: sourceId } });
    expect(run).toMatchObject({
      status: 'COMPLETED',
      trigger: 'created',
      pagesFetched: 4,
      pagesIndexed: 4,
      pagesSkipped: 1,
      issues: [{ url: `${SITE}/private/x`, reason: 'robots' }],
    });
    expect(
      await prisma.knowledgeSource.findUniqueOrThrow({ where: { id: sourceId } }),
    ).toMatchObject({ status: 'COMPLETED', documentCount: 4 });
  });

  it('leaves unchanged pages alone, re-indexes changed ones, and removes pages that are gone', async () => {
    const sourceId = await addSource(A);
    await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'created' });
    await drainIndexing();
    const financing = (await pages(A, sourceId)).find((d) => d.url === `${SITE}/en/financing`)!;

    site['/en/service'] = html('en', 'Service', 'Our service department now opens at 7:00.');
    delete site['/en/financing'];
    await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'scheduled' });
    expect(indexing.map((job) => job.documentId)).toHaveLength(1);
    await drainIndexing();

    const docs = await pages(A, sourceId);
    expect(docs.map((d) => d.url)).toEqual([`${SITE}/en`, `${SITE}/en/service`, `${SITE}/fr`]);
    const results = await deps.vectorStores(A).search('financing leasing', { topK: 20 });
    expect(results.some((r) => r.metadata.documentId === financing.id)).toBe(false);
    const latest = await prisma.crawlRun.findFirstOrThrow({
      where: { knowledgeSourceId: sourceId, trigger: 'scheduled' },
    });
    expect(latest).toMatchObject({ pagesIndexed: 1, pagesUnchanged: 2, pagesRemoved: 1 });
  });

  it('keeps pages that failed for a reason that may pass, and removes nothing after a partial crawl', async () => {
    const sourceId = await addSource(A);
    await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'created' });
    site['/en/service'] = 503;
    await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'manual' });
    expect(await pages(A, sourceId)).toHaveLength(4);

    await prisma.knowledgeSource.update({
      where: { id: sourceId },
      data: { config: { maxPages: 1 } },
    });
    site = { '/en': baseSite()['/en'] };
    await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'manual' });
    expect(await pages(A, sourceId)).toHaveLength(4);
  });

  it('fails the run and the source when no page can be indexed', async () => {
    const sourceId = await addSource(A);
    site = { '/en': 500 };
    expect(await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'created' })).toBe(
      'failed',
    );
    expect(
      await prisma.knowledgeSource.findUniqueOrThrow({ where: { id: sourceId } }),
    ).toMatchObject({
      status: 'FAILED',
      errorMessage: `No pages could be indexed (${SITE}/en: http-error)`,
    });
  });

  it('ignores jobs for another dealership, and does not run the same source twice at once', async () => {
    const sourceId = await addSource(A);
    expect(await crawlSource(deps, { dealershipId: B, sourceId, trigger: 'manual' })).toBe(
      'missing',
    );
    await prisma.crawlRun.create({
      data: { dealershipId: A, knowledgeSourceId: sourceId, trigger: 'manual' },
    });
    expect(await crawlSource(deps, { dealershipId: A, sourceId, trigger: 'scheduled' })).toBe(
      'already-running',
    );
    expect(await pages(A, sourceId)).toEqual([]);
    // Pages finishing indexing mid-crawl don't make the source look done.
    await refreshSourceStatus(prisma, A, sourceId);
    expect(
      await prisma.knowledgeSource.findUniqueOrThrow({ where: { id: sourceId } }),
    ).toMatchObject({ status: 'PROCESSING' });
  });

  it('records a failed run when the browser cannot start, and rethrows for a retry', async () => {
    const sourceId = await addSource(A);
    const broken = { ...deps, openFetcher: () => Promise.reject(new Error('Chromium missing')) };
    await expect(
      crawlSource(broken, { dealershipId: A, sourceId, trigger: 'manual' }),
    ).rejects.toThrow('Chromium missing');
    expect(
      await prisma.crawlRun.findFirstOrThrow({ where: { knowledgeSourceId: sourceId } }),
    ).toMatchObject({ status: 'FAILED', errorMessage: 'Chromium missing' });
  });
});
