import { crawlJobKey, QUEUES } from '@dealership/config';
import type { WebsiteCrawlJob } from '@dealership/types';
import type { INestApplication } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CRAWL_QUEUE, KNOWLEDGE_QUEUE } from '../src/knowledge/knowledge.tokens.js';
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
const A = `test-web-a-${runId}`;
const B = `test-web-b-${runId}`;
const email = (who: string) => `${who}-${runId}@website-test.example.com`;
const SITE = 'https://www.rallye.example.com/en';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});
/** Private prefixes, so a running worker never picks up these test jobs. */
const crawlQueue = new Queue<WebsiteCrawlJob>(QUEUES.websiteCrawl, {
  connection: redis,
  prefix: `test-${runId}`,
});
const indexingQueue = new Queue(QUEUES.knowledgeIndexing, {
  connection: redis,
  prefix: `test-${runId}`,
});

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, who = 'admin') =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);
/** Crawls waiting to run now (the schedule keeps its own delayed job). */
const queuedCrawls = async () =>
  (await crawlQueue.getJobs(['waiting', 'prioritized'])).map((job) => job.data);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('manager'), role: 'SALES_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(CRAWL_QUEUE)
      .useValue(crawlQueue)
      .overrideProvider(KNOWLEDGE_QUEUE)
      .useValue(indexingQueue),
  );
  for (const who of ['admin', 'manager', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  for (const queue of [crawlQueue, indexingQueue]) {
    await queue.obliterate({ force: true });
    await queue.close();
  }
  await redis.quit();
  await prisma.knowledgeSource.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('website sources (integration — needs PostgreSQL and Redis)', () => {
  let sourceId = '';

  it('creates a website source with default crawl settings, queues a crawl and schedules re-crawls', async () => {
    const { body } = await call('post', '/knowledge/sources')
      .send({ type: 'WEBSITE', name: 'Website', url: SITE, config: { maxPages: 50 } })
      .expect(201);
    sourceId = body.id;
    expect(body).toMatchObject({ type: 'WEBSITE', url: SITE, status: 'PENDING' });
    expect(await queuedCrawls()).toEqual([{ dealershipId: A, sourceId, trigger: 'created' }]);

    const scheduler = await crawlQueue.getJobScheduler(crawlJobKey(sourceId));
    expect(scheduler).toMatchObject({ every: 168 * 3600_000 });
    // The first scheduled crawl is one interval away, not on top of the initial crawl.
    expect(scheduler?.next).toBeGreaterThan(Date.now() + 167 * 3600_000);

    const detail = await call('get', `/knowledge/sources/${sourceId}`, 'manager').expect(200);
    expect(detail.body).toMatchObject({
      config: {
        allowedDomains: ['rallye.example.com'],
        startUrls: [SITE],
        maxDepth: 3,
        maxPages: 50,
        recrawlIntervalHours: 168,
      },
      crawls: [],
    });
  });

  it('validates website settings', async () => {
    const create = (body: object) => call('post', '/knowledge/sources').send(body).expect(400);
    await create({ type: 'WEBSITE', name: 'No URL' });
    await create({ type: 'WEBSITE', name: 'FTP', url: 'ftp://rallye.example.com' });
    await create({ type: 'WEBSITE', name: 'Big', url: SITE, config: { maxPages: 100000 } });
    const outside = await create({
      type: 'WEBSITE',
      name: 'Elsewhere',
      url: SITE,
      config: { startUrls: ['https://elsewhere.example.org/'] },
    });
    expect(outside.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'config.startUrls' }],
    });
  });

  it('queues at most one manual crawl at a time', async () => {
    await crawlQueue.drain();
    await call('post', `/knowledge/sources/${sourceId}/crawl`).expect(202, { queued: true });
    await call('post', `/knowledge/sources/${sourceId}/crawl`).expect(202);
    expect(await queuedCrawls()).toEqual([{ dealershipId: A, sourceId, trigger: 'manual' }]);
    await call('post', `/knowledge/sources/${sourceId}/crawl`, 'manager').expect(403);
  });

  it('changes settings and the schedule, and turns re-crawls off with 0', async () => {
    const { body } = await call('patch', `/knowledge/sources/${sourceId}`)
      .send({ name: 'Rallye website', config: { recrawlIntervalHours: 24 } })
      .expect(200);
    expect(body.name).toBe('Rallye website');
    expect(await crawlQueue.getJobScheduler(crawlJobKey(sourceId))).toMatchObject({
      every: 24 * 3600_000,
    });
    const detail = await call('get', `/knowledge/sources/${sourceId}`).expect(200);
    expect(detail.body.config).toMatchObject({ maxPages: 50, recrawlIntervalHours: 24 });

    await call('patch', `/knowledge/sources/${sourceId}`)
      .send({ config: { recrawlIntervalHours: 0 } })
      .expect(200);
    expect(await crawlQueue.getJobScheduler(crawlJobKey(sourceId))).toBeUndefined();
  });

  it('shows recent crawls on the source', async () => {
    await prisma.crawlRun.create({
      data: {
        dealershipId: A,
        knowledgeSourceId: sourceId,
        trigger: 'manual',
        status: 'COMPLETED',
        pagesFetched: 3,
        pagesIndexed: 2,
        pagesSkipped: 1,
        issues: [{ url: `${SITE}/private`, reason: 'robots' }],
        finishedAt: new Date(),
      },
    });
    const { body } = await call('get', `/knowledge/sources/${sourceId}`).expect(200);
    expect(body.crawls).toEqual([
      expect.objectContaining({
        trigger: 'manual',
        status: 'COMPLETED',
        pagesIndexed: 2,
        issues: [{ url: `${SITE}/private`, reason: 'robots' }],
      }),
    ]);
  });

  it('rejects crawl settings and crawls on other source types', async () => {
    const { body } = await call('post', '/knowledge/sources')
      .send({ type: 'FAQ', name: 'FAQ' })
      .expect(201);
    await call('patch', `/knowledge/sources/${body.id}`)
      .send({ config: { maxDepth: 1 } })
      .expect(400);
    await call('post', `/knowledge/sources/${body.id}/crawl`).expect(400);
  });

  it("hides another dealership's website source", async () => {
    await call('post', `/knowledge/sources/${sourceId}/crawl`, 'admin-b').expect(404);
    await call('patch', `/knowledge/sources/${sourceId}`, 'admin-b')
      .send({ name: 'Mine now' })
      .expect(404);
    await call('delete', `/knowledge/sources/${sourceId}`, 'admin-b').expect(404);
  });

  it('removes the schedule when the source is deleted', async () => {
    await call('patch', `/knowledge/sources/${sourceId}`)
      .send({ config: { recrawlIntervalHours: 12 } })
      .expect(200);
    await call('delete', `/knowledge/sources/${sourceId}`).expect(204);
    expect(await crawlQueue.getJobScheduler(crawlJobKey(sourceId))).toBeUndefined();
    expect(await prisma.crawlRun.count({ where: { knowledgeSourceId: sourceId } })).toBe(0);
  });
});
