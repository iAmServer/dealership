import { crawlWebsite, type CrawledPage, type CrawlEvent, type CrawlResult } from '@dealership/ai';
import { CRAWLER_USER_AGENT, resolveWebsiteConfig } from '@dealership/config';
import { refreshSourceStatus, type Prisma } from '@dealership/database';
import { documentStorageKey } from '@dealership/integrations';
import type { CrawlIssue, KnowledgeIndexingJob, WebsiteCrawlJob } from '@dealership/types';
import { randomUUID } from 'node:crypto';
import type { CrawlerFetcher } from './crawler/playwright-fetcher.js';
import type { KnowledgeDeps } from './deps.js';
import { subHours } from 'date-fns';

export interface CrawlDeps extends KnowledgeDeps {
  enqueueIndexing: (job: KnowledgeIndexingJob) => Promise<void>;
  openFetcher: () => Promise<CrawlerFetcher>;
  delayMs: number;
  sleep?: (ms: number) => Promise<void>;
}

interface ExistingPage {
  id: string;
  url: string;
  title: string;
  language: string | null;
  contentHash: string | null;
  status: string;
  storageKey: string | null;
}

/** What one crawl did; stored on its CrawlRun. */
interface Tally {
  pagesIndexed: number;
  pagesUnchanged: number;
  pagesSkipped: number;
  pagesFailed: number;
  pagesRemoved: number;
  issues: CrawlIssue[];
}

const MAX_ISSUES = 50;
/** A RUNNING crawl older than this was abandoned by a crashed worker. */
const STALE_RUN_HOURS = 2;

/**
 * Crawls a WEBSITE source (SPEC §23): stores each page's readable text as an
 * HTML document and queues it for indexing; unchanged pages are left alone,
 * pages gone from the site are removed (vectors first), and EN/FR versions of a
 * page are linked as translations.
 */
export async function crawlSource(
  deps: CrawlDeps,
  { dealershipId, sourceId, trigger }: WebsiteCrawlJob,
): Promise<'completed' | 'failed' | 'missing' | 'already-running'> {
  const source = await deps.prisma.knowledgeSource.findFirst({
    where: { id: sourceId, dealershipId, type: 'WEBSITE' },
  });
  if (!source?.url) return 'missing';
  if (await isAlreadyRunning(deps, dealershipId, sourceId)) return 'already-running';
  const resolved = resolveWebsiteConfig(source.url, {}, source.config);
  const run = await deps.prisma.crawlRun.create({
    data: { dealershipId, knowledgeSourceId: sourceId, trigger },
  });
  await deps.prisma.knowledgeSource.update({
    where: { id: sourceId },
    data: { status: 'PROCESSING', errorMessage: null },
  });

  try {
    if ('error' in resolved) throw new Error(resolved.error);
    const ctx = await crawlContext(deps, dealershipId, sourceId);
    const fetcher = await deps.openFetcher();
    let result: CrawlResult;
    try {
      const crawl = crawlWebsite(
        {
          ...resolved.config,
          userAgent: CRAWLER_USER_AGENT,
          delayMs: deps.delayMs,
          sleep: deps.sleep,
        },
        fetcher,
      );
      result = await consume(crawl, (event) => handleEvent(deps, ctx, event));
    } finally {
      await fetcher.close();
    }
    if (result.complete && ctx.crawled.size) await removeMissing(deps, ctx);
    await linkTranslations(deps, ctx);
    return await finishRun(deps, ctx, run.id, result.fetched);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Crawl failed';
    await deps.prisma.crawlRun.updateMany({
      where: { id: run.id },
      data: { status: 'FAILED', errorMessage: message, finishedAt: new Date() },
    });
    await markSourceFailed(deps, dealershipId, sourceId, message);
    throw error;
  }
}

async function isAlreadyRunning(deps: CrawlDeps, dealershipId: string, sourceId: string) {
  const staleBefore = subHours(new Date(), STALE_RUN_HOURS);
  await deps.prisma.crawlRun.updateMany({
    where: {
      dealershipId,
      knowledgeSourceId: sourceId,
      status: 'RUNNING',
      startedAt: { lt: staleBefore },
    },
    data: { status: 'FAILED', errorMessage: 'Abandoned', finishedAt: new Date() },
  });
  return (
    (await deps.prisma.crawlRun.count({
      where: { dealershipId, knowledgeSourceId: sourceId, status: 'RUNNING' },
    })) > 0
  );
}

type CrawlContext = Awaited<ReturnType<typeof crawlContext>>;

async function crawlContext(deps: CrawlDeps, dealershipId: string, sourceId: string) {
  const rows = await deps.prisma.document.findMany({
    where: { dealershipId, knowledgeSourceId: sourceId, url: { not: null } },
    select: {
      id: true,
      url: true,
      title: true,
      language: true,
      contentHash: true,
      status: true,
      storageKey: true,
    },
  });
  return {
    dealershipId,
    sourceId,
    existing: new Map(rows.map((row) => [row.url!, row as ExistingPage])),
    /** Pages found this crawl: url → document id, language and alternates. */
    crawled: new Map<string, { id: string; language?: string; alternates: string[] }>(),
    /** Pages that failed for a reason that may pass (timeouts, 5xx): never removed. */
    keep: new Set<string>(),
    tally: {
      pagesIndexed: 0,
      pagesUnchanged: 0,
      pagesSkipped: 0,
      pagesFailed: 0,
      pagesRemoved: 0,
      issues: [],
    } as Tally,
  };
}

async function consume<E, R>(
  generator: AsyncGenerator<E, R>,
  handle: (event: E) => Promise<void>,
): Promise<R> {
  for (;;) {
    const next = await generator.next();
    if (next.done) return next.value;
    await handle(next.value);
  }
}

async function handleEvent(deps: CrawlDeps, ctx: CrawlContext, event: CrawlEvent): Promise<void> {
  const { tally } = ctx;
  if (event.type === 'page') {
    const stored = await storePage(deps, ctx, event.page);
    if (stored === 'unchanged') tally.pagesUnchanged++;
    else tally.pagesIndexed++;
    return;
  }
  if (event.type === 'error' || event.reason === 'http-error') ctx.keep.add(event.url);
  if (event.type === 'error') tally.pagesFailed++;
  else tally.pagesSkipped++;
  if (tally.issues.length < MAX_ISSUES)
    tally.issues.push({
      url: event.url,
      reason: event.type === 'error' ? event.message.slice(0, 200) : event.reason,
    });
}

const unchanged = (existing: ExistingPage | undefined, page: CrawledPage) =>
  existing?.status === 'COMPLETED' &&
  existing.contentHash === page.contentHash &&
  existing.title === page.title.slice(0, 200) &&
  existing.language === (page.language ?? null);

/** Saves the page text as the document's file and queues it; skips pages that haven't changed. */
async function storePage(
  deps: CrawlDeps,
  ctx: CrawlContext,
  page: CrawledPage,
): Promise<'unchanged' | 'queued'> {
  const existing = ctx.existing.get(page.url);
  const id = existing?.id ?? randomUUID();
  ctx.crawled.set(page.url, { id, language: page.language, alternates: page.alternates });
  if (unchanged(existing, page)) return 'unchanged';

  const { dealershipId, sourceId } = ctx;
  const data = new TextEncoder().encode(page.text);
  const storageKey = documentStorageKey(dealershipId, id, 'page.txt');
  await deps.storage.put(storageKey, data);
  const fields = {
    title: page.title.slice(0, 200),
    language: page.language ?? null,
    format: 'HTML',
    mimeType: 'text/plain',
    sizeBytes: data.byteLength,
    storageKey,
    // Cleared so a new title or language re-embeds even when the text is the same.
    contentHash: null,
    status: 'PENDING',
    errorMessage: null,
  } satisfies Prisma.DocumentUpdateInput;
  await deps.prisma.document.upsert({
    where: {
      dealershipId_knowledgeSourceId_url: {
        dealershipId,
        knowledgeSourceId: sourceId,
        url: page.url,
      },
    },
    create: { id, dealershipId, knowledgeSourceId: sourceId, url: page.url, ...fields },
    update: fields,
  });
  await deps.enqueueIndexing({ dealershipId, documentId: id });
  return 'queued';
}

/** Pages no longer on the site. Only after a complete crawl, so a page limit never deletes content. */
async function removeMissing(deps: CrawlDeps, ctx: CrawlContext): Promise<void> {
  const store = deps.vectorStores(ctx.dealershipId);
  for (const [url, page] of ctx.existing) {
    if (ctx.crawled.has(url) || ctx.keep.has(url)) continue;
    try {
      await store.deleteByDocument(page.id);
    } catch {
      // Kept for now; the next crawl tries again. Rows are never removed before their vectors.
      ctx.tally.issues.push({ url, reason: 'remove-failed' });
      continue;
    }
    await deps.prisma.document.updateMany({
      where: { dealershipId: ctx.dealershipId, translationOfId: page.id },
      data: { translationOfId: null },
    });
    await deps.prisma.document.deleteMany({
      where: { id: page.id, dealershipId: ctx.dealershipId },
    });
    if (page.storageKey) await deps.storage.delete(page.storageKey);
    ctx.tally.pagesRemoved++;
  }
}

/** A French page whose `hreflang` points at an English one becomes its translation (SPEC §46). */
async function linkTranslations(deps: CrawlDeps, ctx: CrawlContext): Promise<void> {
  for (const page of ctx.crawled.values()) {
    if (page.language !== 'fr-CA') continue;
    const english = page.alternates
      .map((url) => ctx.crawled.get(url))
      .find((alternate) => alternate?.language === 'en');
    if (!english) continue;
    await deps.prisma.document.updateMany({
      where: { id: page.id, dealershipId: ctx.dealershipId, translationOfId: null },
      data: { translationOfId: english.id },
    });
  }
}

async function finishRun(
  deps: CrawlDeps,
  ctx: CrawlContext,
  runId: string,
  pagesFetched: number,
): Promise<'completed' | 'failed'> {
  const { issues, ...counts } = ctx.tally;
  const failed = ctx.crawled.size === 0;
  const errorMessage = failed
    ? `No pages could be indexed${issues[0] ? ` (${issues[0].url}: ${issues[0].reason})` : ''}`
    : null;
  await deps.prisma.crawlRun.update({
    where: { id: runId },
    data: {
      ...counts,
      pagesFetched,
      issues: issues as unknown as Prisma.InputJsonValue,
      status: failed ? 'FAILED' : 'COMPLETED',
      errorMessage,
      finishedAt: new Date(),
    },
  });
  await refreshSourceStatus(deps.prisma, ctx.dealershipId, ctx.sourceId);
  if (errorMessage) await markSourceFailed(deps, ctx.dealershipId, ctx.sourceId, errorMessage);
  return failed ? 'failed' : 'completed';
}

async function markSourceFailed(
  deps: CrawlDeps,
  dealershipId: string,
  sourceId: string,
  message: string,
): Promise<void> {
  await deps.prisma.knowledgeSource.updateMany({
    where: { id: sourceId, dealershipId },
    data: { status: 'FAILED', errorMessage: message.slice(0, 500) },
  });
}
