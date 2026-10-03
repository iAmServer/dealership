import { createHash } from 'node:crypto';
import { detectLanguage, type DetectedLanguage } from '../language/detect-language.js';
import { extractPage } from './extract.js';
import { DISALLOW_ALL, parseRobots, type RobotsRules } from './robots.js';
import { isAllowedHost, normalizeUrl } from './url.js';

export interface FetchedPage {
  /** After redirects. */
  url: string;
  status: number;
  contentType: string;
  html: string;
}

/** How pages are loaded. The worker renders with Playwright; tests use a fake. */
export interface PageFetcher {
  fetchPage(url: string): Promise<FetchedPage>;
  /** `null` when the site has no robots.txt. Throws when it can't be read (then nothing is crawled). */
  fetchRobotsTxt(origin: string): Promise<string | null>;
}

export interface CrawlOptions {
  startUrls: string[];
  allowedDomains: string[];
  /** Link hops from a start URL. Language alternates don't count as a hop. */
  maxDepth: number;
  /** Pages fetched, successful or not. */
  maxPages: number;
  userAgent: string;
  /** Pause between requests; raised to the site's Crawl-delay (up to 10 s). */
  delayMs: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface CrawledPage {
  url: string;
  title: string;
  language?: DetectedLanguage;
  text: string;
  contentHash: string;
  depth: number;
  /** Other-language versions found via `hreflang`, crawled too. */
  alternates: string[];
}

export type SkipReason =
  | 'robots'
  | 'noindex'
  | 'not-html'
  | 'not-found'
  | 'http-error'
  | 'empty'
  | 'duplicate-content'
  | 'canonical'
  | 'outside-domains';

export interface CrawlResult {
  fetched: number;
  /** Every reachable page was visited; false when the page limit stopped the crawl. */
  complete: boolean;
}

export type CrawlEvent =
  | { type: 'page'; page: CrawledPage }
  | { type: 'skipped'; url: string; reason: SkipReason }
  | { type: 'error'; url: string; message: string };

const MAX_CRAWL_DELAY_MS = 10_000;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Breadth-first crawl of a dealership website (SPEC §23): stays on the allowed
 * domains, respects robots.txt and meta robots, follows canonical URLs, fetches
 * each normalized URL once, drops duplicate content, and stops at the depth and
 * page limits. Pages are yielded one by one so the caller can store them as it goes.
 */
export async function* crawlWebsite(
  options: CrawlOptions,
  fetcher: PageFetcher,
): AsyncGenerator<CrawlEvent, CrawlResult> {
  const sleep = options.sleep ?? defaultSleep;
  const robotsByOrigin = new Map<string, RobotsRules>();
  const seen = new Set<string>();
  const hashes = new Set<string>();
  const queue: { url: string; depth: number }[] = [];
  let fetched = 0;

  const enqueue = (url: string | undefined, depth: number, front = false) => {
    if (!url || seen.has(url) || !isAllowedHost(url, options.allowedDomains)) return;
    seen.add(url);
    if (front) queue.unshift({ url, depth });
    else queue.push({ url, depth });
  };

  const robotsFor = async (url: string): Promise<RobotsRules> => {
    const { origin } = new URL(url);
    let rules = robotsByOrigin.get(origin);
    if (!rules) {
      rules = await fetcher
        .fetchRobotsTxt(origin)
        .then((text) => parseRobots(text, options.userAgent))
        .catch(() => DISALLOW_ALL);
      robotsByOrigin.set(origin, rules);
    }
    return rules;
  };

  for (const start of options.startUrls) {
    const url = normalizeUrl(start);
    if (url && !isAllowedHost(url, options.allowedDomains))
      yield { type: 'skipped', url, reason: 'outside-domains' };
    enqueue(url, 0);
  }

  while (queue.length && fetched < options.maxPages) {
    const { url, depth } = queue.shift()!;
    const robots = await robotsFor(url);
    if (!robots.isAllowed(url)) {
      yield { type: 'skipped', url, reason: 'robots' };
      continue;
    }
    if (fetched > 0)
      await sleep(
        Math.max(options.delayMs, Math.min((robots.crawlDelay ?? 0) * 1000, MAX_CRAWL_DELAY_MS)),
      );
    fetched++;

    let response: FetchedPage;
    try {
      response = await fetcher.fetchPage(url);
    } catch (error) {
      yield { type: 'error', url, message: error instanceof Error ? error.message : String(error) };
      continue;
    }

    // A redirect can land on a page already crawled, or off the allowed domains.
    const finalUrl = normalizeUrl(response.url) ?? url;
    if (finalUrl !== url) {
      if (!isAllowedHost(finalUrl, options.allowedDomains)) {
        yield { type: 'skipped', url, reason: 'outside-domains' };
        continue;
      }
      if (seen.has(finalUrl)) {
        yield { type: 'skipped', url, reason: 'canonical' };
        continue;
      }
      seen.add(finalUrl);
    }
    if (response.status >= 400) {
      const gone = response.status === 404 || response.status === 410;
      yield { type: 'skipped', url: finalUrl, reason: gone ? 'not-found' : 'http-error' };
      continue;
    }
    if (!/html/i.test(response.contentType)) {
      yield { type: 'skipped', url: finalUrl, reason: 'not-html' };
      continue;
    }

    const page = extractPage(response.html, finalUrl);
    if (!page.nofollow && depth < options.maxDepth)
      for (const link of page.links) enqueue(link, depth + 1);
    // Both language versions are always crawled, whatever the depth (SPEC §46).
    for (const alternate of page.alternates) enqueue(alternate, depth, true);

    if (page.canonical && page.canonical !== finalUrl) {
      enqueue(page.canonical, depth, true);
      yield { type: 'skipped', url: finalUrl, reason: 'canonical' };
      continue;
    }
    if (page.noindex) {
      yield { type: 'skipped', url: finalUrl, reason: 'noindex' };
      continue;
    }
    if (!page.text) {
      yield { type: 'skipped', url: finalUrl, reason: 'empty' };
      continue;
    }
    const contentHash = createHash('sha256').update(page.text).digest('hex');
    if (hashes.has(contentHash)) {
      yield { type: 'skipped', url: finalUrl, reason: 'duplicate-content' };
      continue;
    }
    hashes.add(contentHash);

    yield {
      type: 'page',
      page: {
        url: finalUrl,
        title: page.title || new URL(finalUrl).pathname,
        language: page.language ?? detectLanguage(page.text),
        text: page.text,
        contentHash,
        depth,
        alternates: page.alternates,
      },
    };
  }
  return { fetched, complete: queue.length === 0 };
}
