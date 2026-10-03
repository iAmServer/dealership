import type { WebsiteSourceConfig } from '@dealership/types';
import { z } from 'zod';

export const CRAWLER_USER_AGENT = 'DealershipAIBot/1.0';
export const MAX_CRAWL_PAGES = 1000;
export const MAX_CRAWL_DEPTH = 10;

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
    'Enter a domain like example.com',
  );

const webUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'Use an http(s) URL');

/** Settings an admin may send; anything omitted keeps its current value or the default. */
export const websiteConfigInputSchema = z
  .object({
    allowedDomains: z.array(domain).min(1).max(10),
    startUrls: z.array(webUrl).min(1).max(20),
    maxDepth: z.number().int().min(0).max(MAX_CRAWL_DEPTH),
    maxPages: z.number().int().min(1).max(MAX_CRAWL_PAGES),
    recrawlIntervalHours: z.union([z.literal(0), z.number().int().min(6).max(720)]),
  })
  .partial()
  .strict();

export type WebsiteConfigInput = z.infer<typeof websiteConfigInputSchema>;

/** The site's registrable-looking host: `www.` is dropped so subdomains are allowed too. */
export const siteDomain = (url: string) =>
  new URL(url).hostname.toLowerCase().replace(/^www\./, '');

const hostAllowed = (url: string, domains: string[]) => {
  const host = new URL(url).hostname.toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
};

/**
 * Fills defaults for a WEBSITE source and checks the start URLs are on the
 * allowed domains. Stored values (`current`) win over defaults; `input` wins over both.
 */
export function resolveWebsiteConfig(
  url: string,
  input: WebsiteConfigInput = {},
  current: unknown = undefined,
): { config: WebsiteSourceConfig } | { error: string; path: string } {
  const stored = websiteConfigInputSchema.safeParse(current ?? {});
  const config: WebsiteSourceConfig = {
    allowedDomains: [siteDomain(url)],
    startUrls: [url],
    maxDepth: 3,
    maxPages: 200,
    recrawlIntervalHours: 168,
    ...(stored.success ? stored.data : {}),
    ...input,
  };
  const outside = config.startUrls.find((start) => !hostAllowed(start, config.allowedDomains));
  if (outside) return { error: `${outside} is not on an allowed domain`, path: 'config.startUrls' };
  return { config };
}
