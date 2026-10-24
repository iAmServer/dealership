import { milliseconds } from 'date-fns';

/** BullMQ queue names (SPEC §30). */
export const QUEUES = {
  knowledgeIndexing: 'knowledge-indexing',
  embeddingGeneration: 'embedding-generation',
  websiteCrawl: 'website-crawl',
  analytics: 'analytics',
  notifications: 'notifications',
  followUp: 'follow-up',
  appointmentReminders: 'appointment-reminders',
  crmSync: 'crm-sync',
  inventorySync: 'inventory-sync',
  learningSignals: 'learning-signals',
} as const;

/** Daily metrics are rolled up this often (today's and yesterday's rows are rewritten). */
export const ANALYTICS_ROLLUP_EVERY_MS = milliseconds({ minutes: 15 });
export const ANALYTICS_ROLLUP_SCHEDULER = 'analytics-rollup';

const KEEP = { removeOnComplete: 1000, removeOnFail: 5000 } as const;

/** Extraction rarely fails transiently; embedding calls an external API, so it retries longer. */
export const INDEXING_JOB_OPTIONS = {
  ...KEEP,
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
} as const;
export const EMBEDDING_JOB_OPTIONS = {
  ...KEEP,
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
} as const;
/** A crawl that fails (browser crash, site down) is tried once more after a minute. */
export const CRAWL_JOB_OPTIONS = {
  ...KEEP,
  attempts: 2,
  backoff: { type: 'fixed', delay: milliseconds({ minutes: 1 }) },
} as const;

/** One repeatable crawl schedule per website source, and at most one queued crawl at a time. */
export const crawlJobKey = (sourceId: string) => `crawl:${sourceId}`;

/** Largest knowledge upload, checked by the API and, before sending, by the dashboard. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** A failed send is retried with backoff; the notification's id is the job id, so it's queued once. */
export const NOTIFICATION_JOB_OPTIONS = {
  ...KEEP,
  attempts: 4,
  backoff: { type: 'exponential', delay: milliseconds({ seconds: 30 }) },
} as const;

/** Scans for silent conversations and upcoming appointments this often (Stage 9.2). */
export const FOLLOW_UP_SCAN_EVERY_MS = milliseconds({ minutes: 15 });
export const FOLLOW_UP_SCAN_SCHEDULER = 'follow-up-scan';
export const REMINDER_SCAN_SCHEDULER = 'appointment-reminder-scan';
export const FOLLOW_UP_JOB_OPTIONS = {
  ...KEEP,
  attempts: 3,
  backoff: { type: 'exponential', delay: milliseconds({ minutes: 1 }) },
} as const;

/** Connected CRMs and DMSs are synced this often (Stage 11.1). */
export const SYNC_EVERY_MS = milliseconds({ hours: 1 });
export const SYNC_SCHEDULER = 'sync-all';

/** Outcomes and learning signals are collected this often, over a rolling window (Stage 13.1). */
export const LEARNING_SCAN_EVERY_MS = milliseconds({ minutes: 15 });
export const LEARNING_SCAN_SCHEDULER = 'learning-scan';
export const LEARNING_JOB_OPTIONS = {
  ...KEEP,
  attempts: 3,
  backoff: { type: 'exponential', delay: milliseconds({ minutes: 1 }) },
} as const;
