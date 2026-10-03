import type { FetchedPage, PageFetcher } from '@dealership/ai';
import { chromium, type Browser, type BrowserContext, type Route } from 'playwright-core';
import type { HostGuard } from './host-guard.js';

export interface CrawlerFetcher extends PageFetcher {
  close(): Promise<void>;
}

export interface FetcherOptions {
  userAgent: string;
  guard: HostGuard;
  /** Per page load. */
  timeoutMs?: number;
}

const MAX_ROBOTS_BYTES = 500_000;
/** Not needed to read a page; skipping them makes crawls much faster. */
const SKIPPED_RESOURCES = new Set(['image', 'media', 'font']);

/** Every request the page makes goes through the host guard, not just the page itself. */
async function guardRoute(route: Route, guard: HostGuard): Promise<void> {
  const request = route.request();
  if (SKIPPED_RESOURCES.has(request.resourceType())) return route.abort();
  const url = new URL(request.url());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return route.abort();
  try {
    await guard(url.hostname);
  } catch {
    return route.abort('blockedbyclient');
  }
  return route.continue();
}

async function loadPage(
  context: BrowserContext,
  url: string,
  timeout: number,
): Promise<FetchedPage> {
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    if (!response) throw new Error('No response');
    const contentType = (await response.headerValue('content-type')) ?? '';
    const result = { url: page.url(), status: response.status(), contentType, html: '' };
    if (!/html/i.test(contentType)) return result;
    // Let client-rendered sites fill in their content, without waiting forever on chatty ones.
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    return { ...result, html: await page.content() };
  } catch (error) {
    // Files such as PDFs start a download instead of rendering.
    if (error instanceof Error && /Download is starting/i.test(error.message))
      return { url, status: 200, contentType: 'application/octet-stream', html: '' };
    throw error;
  } finally {
    await page.close();
  }
}

async function fetchRobots(origin: string, options: FetcherOptions): Promise<string | null> {
  await options.guard(new URL(origin).hostname);
  const response = await fetch(`${origin}/robots.txt`, {
    headers: { 'user-agent': options.userAgent },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status >= 500) throw new Error(`robots.txt answered ${response.status}`);
  if (!response.ok) return null;
  return (await response.text()).slice(0, MAX_ROBOTS_BYTES);
}

/** Renders pages in headless Chromium (SPEC §23: JS-rendered sites). One browser per crawl. */
export async function openPlaywrightFetcher(options: FetcherOptions): Promise<CrawlerFetcher> {
  const browser: Browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      userAgent: options.userAgent,
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    await context.route('**/*', (route) => guardRoute(route, options.guard));
    return {
      fetchPage: (url) => loadPage(context, url, options.timeoutMs ?? 30_000),
      fetchRobotsTxt: (origin) => fetchRobots(origin, options),
      close: () => browser.close(),
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
