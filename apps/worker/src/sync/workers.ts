import {
  DEFAULT_PROVIDER_RATE_LIMIT,
  integrationCredentialContext,
  PROVIDER_RATE_LIMITS,
  QUEUES,
  SYNC_EVERY_MS,
  SYNC_SCHEDULER,
} from '@dealership/config';
import type { SecretBox } from '@dealership/config/node';
import {
  runSync,
  type IntegrationConnection,
  type PrismaClient,
  type SyncSource,
} from '@dealership/database';
import { RateLimiter } from '@dealership/integrations';
import type { ExternalCustomer, ExternalVehicle, IntegrationSide } from '@dealership/types';
import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';

/**
 * The sync source for a connection, or undefined when the system needs no sync:
 * the mock is the local database, and gated partners have no client yet.
 */
export type SyncSourceFactory = (
  connection: IntegrationConnection,
  credentials: Record<string, string>,
) => SyncSource<ExternalCustomer | ExternalVehicle> | undefined;

export interface SyncWorkerOptions {
  sources?: SyncSourceFactory;
  box: SecretBox | null;
  /** Tests isolate their queues with a key prefix. */
  prefix?: string;
}

const QUEUE_FOR: Record<IntegrationSide, string> = {
  CRM: QUEUES.crmSync,
  DMS: QUEUES.inventorySync,
};

/**
 * `crm-sync` and `inventory-sync` (Stage 11.1): hourly, every connected CRM and
 * DMS that has a sync source is pulled within its rate limit. One dealership's
 * failure is stored on its connection (shown in Settings) and never stops the others.
 */
export async function startSyncWorkers(
  prisma: PrismaClient,
  connection: Redis,
  options: SyncWorkerOptions,
): Promise<Worker[]> {
  const prefix = options.prefix ? { prefix: options.prefix } : {};
  const limiters = new Map<string, RateLimiter>();
  const limiterFor = (provider: string) => {
    if (!limiters.has(provider))
      limiters.set(
        provider,
        new RateLimiter(
          PROVIDER_RATE_LIMITS[provider as keyof typeof PROVIDER_RATE_LIMITS] ??
            DEFAULT_PROVIDER_RATE_LIMIT,
        ),
      );
    return limiters.get(provider)!;
  };

  const credentialsOf = async (row: IntegrationConnection) => {
    if (!row.ciphertext || !row.keyId || !options.box) return {};
    const json = await options.box.open(
      { ciphertext: row.ciphertext, keyId: row.keyId },
      integrationCredentialContext(row.dealershipId, row.side, row.provider),
    );
    return JSON.parse(json) as Record<string, string>;
  };

  const syncSide = async (side: IntegrationSide) => {
    const rows = await prisma.integrationConnection.findMany({ where: { side } });
    let synced = 0;
    for (const row of rows) {
      try {
        const source = options.sources?.(row, await credentialsOf(row));
        if (!source) continue;
        const limiter = limiterFor(row.provider);
        await runSync(prisma, row.dealershipId, side, {
          ...source,
          acquire: () => limiter.acquire(),
        });
        synced += 1;
      } catch {
        // Stored on the connection by runSync; the next dealership still syncs.
      }
    }
    return synced;
  };

  const workers: Worker[] = [];
  for (const side of ['CRM', 'DMS'] as const) {
    const queue = new Queue(QUEUE_FOR[side], { connection, ...prefix });
    await queue.upsertJobScheduler(
      SYNC_SCHEDULER,
      { every: SYNC_EVERY_MS },
      { name: 'sync-all', data: {}, opts: { removeOnComplete: 100, removeOnFail: 500 } },
    );
    await queue.close();
    workers.push(
      new Worker(QUEUE_FOR[side], () => syncSide(side), { connection, concurrency: 1, ...prefix }),
    );
  }
  return workers;
}
