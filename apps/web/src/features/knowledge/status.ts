import type { CrawlStatus, IngestionStatus } from '@dealership/types';
import type { BadgeTone } from '@/components/ui/Badge';

export const INGESTION_STATUS_TONE: Record<IngestionStatus, BadgeTone> = {
  PENDING: 'neutral',
  PROCESSING: 'info',
  COMPLETED: 'positive',
  FAILED: 'negative',
};

export const CRAWL_STATUS_TONE: Record<CrawlStatus, BadgeTone> = {
  RUNNING: 'info',
  COMPLETED: 'positive',
  FAILED: 'negative',
};

/**
 * Poll while the worker is busy, so statuses update without a reload. A source is
 * PROCESSING from the moment a document is queued; PENDING means nothing is queued.
 */
export const pollWhileBusy = (status: IngestionStatus | undefined) =>
  status === 'PROCESSING' ? 3_000 : false;

/** Crawl skip reasons with a translation; anything else is shown as the raw error. */
export const CRAWL_ISSUE_REASONS = [
  'robots',
  'noindex',
  'not-html',
  'not-found',
  'http-error',
  'empty',
  'duplicate-content',
  'canonical',
  'outside-domains',
  'remove-failed',
] as const;

export type CrawlIssueReason = (typeof CRAWL_ISSUE_REASONS)[number];

export const isKnownReason = (reason: string): reason is CrawlIssueReason =>
  (CRAWL_ISSUE_REASONS as readonly string[]).includes(reason);
