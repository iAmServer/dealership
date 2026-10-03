import { describe, expect, it } from 'vitest';
import {
  crawlWebsite,
  type CrawlEvent,
  type CrawlOptions,
  type CrawlResult,
  type PageFetcher,
} from './crawl.js';
import { extractPage } from './extract.js';
import { parseRobots } from './robots.js';
import { isAllowedHost, normalizeUrl } from './url.js';

describe('normalizeUrl', () => {
  it('gives one spelling per page', () => {
    expect(normalizeUrl('HTTPS://WWW.Example.com:443/Service/?utm_source=x&b=2&a=1#hours')).toBe(
      'https://www.example.com/Service?a=1&b=2',
    );
    expect(normalizeUrl('/fr//service/', 'https://example.com/en/')).toBe(
      'https://example.com/fr/service',
    );
    expect(normalizeUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('rejects non-web links', () => {
    for (const href of ['mailto:a@b.c', 'tel:+15065550100', 'javascript:void(0)', 'http://'])
      expect(normalizeUrl(href, 'https://example.com')).toBeUndefined();
  });
});

describe('isAllowedHost', () => {
  it('allows the domain and its subdomains only', () => {
    const allowed = ['rallye.example.com'];
    expect(isAllowedHost('https://rallye.example.com/a', allowed)).toBe(true);
    expect(isAllowedHost('https://www.rallye.example.com/a', allowed)).toBe(true);
    expect(isAllowedHost('https://evilrallye.example.com/a', allowed)).toBe(false);
    expect(isAllowedHost('https://rallye.example.com.evil.net/a', allowed)).toBe(false);
  });
});

describe('parseRobots', () => {
  const robots = `
    User-agent: *
    Disallow: /admin
    Disallow: /*.pdf$
    Allow: /admin/public
    Crawl-delay: 2

    User-agent: DealershipBot
    Disallow: /private
  `;

  it('applies the longest matching rule, with wildcards', () => {
    const rules = parseRobots(robots, 'SomeBot/1.0');
    expect(rules.isAllowed('https://x.com/admin/users')).toBe(false);
    expect(rules.isAllowed('https://x.com/admin/public/hours')).toBe(true);
    expect(rules.isAllowed('https://x.com/brochure.pdf')).toBe(false);
    expect(rules.isAllowed('https://x.com/brochure.pdf?v=2')).toBe(true);
    expect(rules.isAllowed('https://x.com/service')).toBe(true);
    expect(rules.crawlDelay).toBe(2);
  });

  it('uses the group naming the crawler instead of *', () => {
    const rules = parseRobots(robots, 'DealershipBot/1.0 (+https://example.com)');
    expect(rules.isAllowed('https://x.com/admin')).toBe(true);
    expect(rules.isAllowed('https://x.com/private/a')).toBe(false);
  });

  it('allows everything without a robots.txt', () => {
    expect(parseRobots(null, 'Bot').isAllowed('https://x.com/anything')).toBe(true);
  });
});

describe('extractPage', () => {
  const html = `<!doctype html>
    <html lang="fr-CA"><head>
      <title>Heures du service | Rallye</title>
      <link rel="alternate" hreflang="en" href="/en/service-hours">
      <link rel="alternate" hreflang="fr" href="/fr/heures-du-service">
    </head><body>
      <header><nav><a href="/fr/inventaire">Inventaire</a></nav></header>
      <div class="cookie-banner">Nous utilisons des témoins</div>
      <main>
        <h1>Heures du service</h1>
        <p>Ouvert du lundi au vendredi.</p>
        <table><tr><td>Lundi</td><td>7 h à 18 h</td></tr></table>
        <a href="/fr/rendez-vous?utm_campaign=x">Prendre rendez-vous</a>
        <a href="/fr/promo" rel="nofollow">Promo</a>
        <script>tracking()</script>
      </main>
      <footer>© Rallye</footer>
    </body></html>`;

  it('keeps the readable content and drops navigation, footers, banners and scripts', () => {
    const page = extractPage(html, 'https://rallye.example.com/fr/heures-du-service');
    expect(page.title).toBe('Heures du service | Rallye');
    expect(page.language).toBe('fr-CA');
    expect(page.text).toBe(
      'Heures du service\n\nOuvert du lundi au vendredi.\n\nLundi | 7 h à 18 h\n\nPrendre rendez-vous\nPromo',
    );
    expect(page.text).not.toMatch(/Inventaire|témoins|©|tracking/);
  });

  it('collects links from the whole page, including navigation, but not nofollow', () => {
    const page = extractPage(html, 'https://rallye.example.com/fr/heures-du-service');
    expect(page.links).toEqual([
      'https://rallye.example.com/fr/inventaire',
      'https://rallye.example.com/fr/rendez-vous',
    ]);
    expect(page.alternates).toEqual(['https://rallye.example.com/en/service-hours']);
  });

  it('reads meta robots and canonical', () => {
    const page = extractPage(
      '<html><head><meta name="robots" content="noindex, nofollow"><link rel="canonical" href="/a"></head><body><p>x</p></body></html>',
      'https://x.com/a?sort=price',
    );
    expect(page).toMatchObject({ noindex: true, nofollow: true, canonical: 'https://x.com/a' });
  });
});

/** A fake website: path → [html, status?, contentType?] */
function fakeSite(
  pages: Record<string, string | [string, number?, string?]>,
  robots: string | null | Error = null,
) {
  const requested: string[] = [];
  const fetcher: PageFetcher = {
    async fetchRobotsTxt() {
      if (robots instanceof Error) throw robots;
      return robots;
    },
    async fetchPage(url) {
      requested.push(url);
      const path = new URL(url).pathname;
      const entry = pages[path];
      if (entry === undefined) return { url, status: 404, contentType: 'text/html', html: '' };
      const [html, status = 200, contentType = 'text/html; charset=utf-8'] =
        typeof entry === 'string' ? [entry] : entry;
      if (status === 301) return this.fetchPage(new URL(html, url).toString());
      return { url, status, contentType, html };
    },
  };
  return { fetcher, requested };
}

const page = (lang: string, body: string, head = '') =>
  `<html lang="${lang}"><head><title>${body.slice(0, 20)}</title>${head}</head><body><main>${body}</main></body></html>`;

const options = (overrides: Partial<CrawlOptions> = {}): CrawlOptions => ({
  startUrls: ['https://rallye.example.com/en'],
  allowedDomains: ['rallye.example.com'],
  maxDepth: 3,
  maxPages: 50,
  userAgent: 'DealershipBot/1.0',
  delayMs: 0,
  sleep: async () => {},
  ...overrides,
});

async function run(generator: AsyncGenerator<CrawlEvent, CrawlResult>) {
  const events: CrawlEvent[] = [];
  for (;;) {
    const next = await generator.next();
    if (next.done) return { events, result: next.value };
    events.push(next.value);
  }
}

const collect = async (generator: AsyncGenerator<CrawlEvent, CrawlResult>) =>
  (await run(generator)).events;

const pages = (events: CrawlEvent[]) =>
  events.flatMap((e) => (e.type === 'page' ? [[e.page.url, e.page.language]] : []));
const skipped = (events: CrawlEvent[]) =>
  events.flatMap((e) => (e.type === 'skipped' ? [[e.url, e.reason]] : []));

describe('crawlWebsite', () => {
  it('crawls both languages, stays on the allowed domains and fetches each page once', async () => {
    const { fetcher, requested } = fakeSite({
      '/en': page(
        'en',
        'Welcome to our dealership. <a href="/en/service">Service</a> <a href="/en/service/">Again</a> <a href="https://other.example.org/x">Partner</a>',
        '<link rel="alternate" hreflang="fr-CA" href="/fr">',
      ),
      '/en/service': page('en', 'Our service department is open weekdays. <a href="/en">Home</a>'),
      '/fr': page('fr', 'Bienvenue chez notre concessionnaire.'),
    });
    const events = await collect(crawlWebsite(options(), fetcher));
    expect(pages(events)).toEqual([
      ['https://rallye.example.com/en', 'en'],
      ['https://rallye.example.com/fr', 'fr-CA'],
      ['https://rallye.example.com/en/service', 'en'],
    ]);
    expect(requested).toHaveLength(3);
    expect(requested.some((url) => url.includes('other.example.org'))).toBe(false);
  });

  it('respects robots.txt, noindex, canonical, content type and HTTP errors', async () => {
    const home =
      ['/en/admin', '/en/hidden', '/en/print', '/en/brochure', '/en/gone', '/en/copy']
        .map((href) => `<a href="${href}">x</a>`)
        .join(' ') + ' The home page of the dealership.';
    const { fetcher } = fakeSite(
      {
        '/en': page('en', home),
        '/en/hidden': page('en', 'Hidden', '<meta name="robots" content="noindex">'),
        '/en/print': page('en', 'Printable', '<link rel="canonical" href="/en">'),
        '/en/brochure': ['%PDF-1.7', 200, 'application/pdf'],
        '/en/copy': page('en', home),
      },
      'User-agent: *\nDisallow: /en/admin',
    );
    const events = await collect(crawlWebsite(options(), fetcher));
    expect(pages(events)).toEqual([['https://rallye.example.com/en', 'en']]);
    expect(Object.fromEntries(skipped(events))).toEqual({
      'https://rallye.example.com/en/admin': 'robots',
      'https://rallye.example.com/en/hidden': 'noindex',
      'https://rallye.example.com/en/print': 'canonical',
      'https://rallye.example.com/en/brochure': 'not-html',
      'https://rallye.example.com/en/gone': 'not-found',
      'https://rallye.example.com/en/copy': 'duplicate-content',
    });
  });

  it('stops at the depth and page limits, and loops do not run forever', async () => {
    // An endless chain: /p/1 → /p/2 → … and every page links back home.
    const chain = new Proxy({} as Record<string, string>, {
      get: (_, path: string) => {
        const n = Number(path.split('/').pop()) || 0;
        return page(
          'en',
          `Page number ${n} of the site. <a href="/p/${n + 1}">next</a> <a href="/p/0">home</a>`,
        );
      },
    });
    const start = ['https://rallye.example.com/p/0'];
    const byDepth = await collect(
      crawlWebsite(options({ startUrls: start, maxDepth: 2 }), fakeSite(chain).fetcher),
    );
    expect(pages(byDepth).map(([url]) => url)).toEqual([
      'https://rallye.example.com/p/0',
      'https://rallye.example.com/p/1',
      'https://rallye.example.com/p/2',
    ]);
    const byCount = fakeSite(chain);
    const limited = crawlWebsite(
      options({ startUrls: start, maxDepth: 100, maxPages: 5 }),
      byCount.fetcher,
    );
    const { events, result } = await run(limited);
    expect(pages(events)).toHaveLength(5);
    expect(result).toEqual({ fetched: 5, complete: false });
    expect(byCount.requested).toHaveLength(5);
  });

  it('crawls nothing when robots.txt cannot be read, and skips start URLs on other domains', async () => {
    const { fetcher, requested } = fakeSite({ '/en': page('en', 'Home') }, new Error('timeout'));
    const events = await collect(
      crawlWebsite(
        options({ startUrls: ['https://rallye.example.com/en', 'https://evil.example.net/'] }),
        fetcher,
      ),
    );
    expect(requested).toEqual([]);
    expect(skipped(events)).toEqual([
      ['https://evil.example.net/', 'outside-domains'],
      ['https://rallye.example.com/en', 'robots'],
    ]);
  });

  it('follows redirects but not off the allowed domains', async () => {
    const { fetcher } = fakeSite({
      '/en': page('en', 'Home of the dealership. <a href="/old">old</a> <a href="/out">out</a>'),
      '/old': ['/en/new', 301],
      '/en/new': page('en', 'The new page of the dealership website.'),
      '/out': ['https://elsewhere.example.net/', 301],
    });
    const events = await collect(crawlWebsite(options(), fetcher));
    expect(pages(events).map(([url]) => url)).toContain('https://rallye.example.com/en/new');
    expect(skipped(events)).toContainEqual(['https://rallye.example.com/out', 'outside-domains']);
  });

  it('waits between requests, honouring Crawl-delay', async () => {
    const waits: number[] = [];
    const { fetcher } = fakeSite(
      {
        '/en': page('en', 'Home <a href="/en/a">a</a>'),
        '/en/a': page('en', 'Page a of the site'),
      },
      'User-agent: *\nCrawl-delay: 3',
    );
    await collect(
      crawlWebsite(options({ delayMs: 500, sleep: async (ms) => void waits.push(ms) }), fetcher),
    );
    expect(waits).toEqual([3000]);
  });
});
