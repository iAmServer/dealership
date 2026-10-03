import { describe, expect, it } from 'vitest';
import { resolveWebsiteConfig, websiteConfigInputSchema } from './crawl.js';

describe('resolveWebsiteConfig', () => {
  it('defaults to the site domain (subdomains included), the URL, depth 3, 200 pages, weekly', () => {
    expect(resolveWebsiteConfig('https://www.rallye.example.com/en')).toEqual({
      config: {
        allowedDomains: ['rallye.example.com'],
        startUrls: ['https://www.rallye.example.com/en'],
        maxDepth: 3,
        maxPages: 200,
        recrawlIntervalHours: 168,
      },
    });
  });

  it('keeps stored settings and applies only what the admin changes', () => {
    const stored = { maxPages: 50, startUrls: ['https://rallye.example.com/fr'] };
    const result = resolveWebsiteConfig('https://rallye.example.com', { maxDepth: 1 }, stored);
    expect(result).toMatchObject({
      config: { maxPages: 50, maxDepth: 1, startUrls: ['https://rallye.example.com/fr'] },
    });
  });

  it('rejects start URLs outside the allowed domains', () => {
    expect(
      resolveWebsiteConfig('https://rallye.example.com', {
        startUrls: ['https://elsewhere.example.org/'],
      }),
    ).toEqual({
      error: 'https://elsewhere.example.org/ is not on an allowed domain',
      path: 'config.startUrls',
    });
  });

  it('validates limits and domains', () => {
    for (const bad of [
      { maxPages: 5000 },
      { maxDepth: -1 },
      { recrawlIntervalHours: 1 },
      { allowedDomains: ['http://x.com'] },
      { startUrls: ['ftp://x.com'] },
      { unknown: true },
    ])
      expect(websiteConfigInputSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(websiteConfigInputSchema.safeParse({ recrawlIntervalHours: 0 }).success).toBe(true);
  });
});
