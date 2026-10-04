import type {
  ExternalCustomer,
  ExternalVehicle,
  IntegrationSide,
  SyncPage,
} from '@dealership/types';
import type { DataSource, PrismaClient } from './generated/prisma/client.js';

type Db = Pick<PrismaClient, 'customer' | 'vehicle' | 'integrationConnection'>;

/**
 * Imports one synced customer (Stage 11.1). It is found by its external id, or,
 * the first time, matched to an existing local customer by email or phone and
 * mapped, so it is never imported twice. The system of record wins: its fields
 * overwrite local values.
 */
export async function upsertSyncedCustomer(
  db: Pick<PrismaClient, 'customer'>,
  dealershipId: string,
  source: DataSource,
  record: ExternalCustomer,
): Promise<'created' | 'updated'> {
  const fields = {
    firstName: record.firstName,
    lastName: record.lastName,
    email: record.email?.toLowerCase() ?? null,
    phone: record.phone ?? null,
    ...(record.preferredLocale && { preferredLocale: record.preferredLocale }),
  };
  const mapped = await db.customer.findUnique({
    where: {
      dealershipId_source_externalId: { dealershipId, source, externalId: record.externalId },
    },
  });
  const local =
    mapped ??
    (await db.customer.findFirst({
      where: {
        dealershipId,
        externalId: null,
        OR: [
          ...(fields.email ? [{ email: fields.email }] : []),
          ...(fields.phone ? [{ phone: fields.phone }] : []),
        ],
      },
    }));
  if (local) {
    await db.customer.update({
      where: { id: local.id },
      data: { ...fields, source, externalId: record.externalId },
    });
    return 'updated';
  }
  await db.customer.create({
    data: { dealershipId, ...fields, source, externalId: record.externalId },
  });
  return 'created';
}

/** As `upsertSyncedCustomer`, for inventory: matched by external id, then by VIN. */
export async function upsertSyncedVehicle(
  db: Pick<PrismaClient, 'vehicle'>,
  dealershipId: string,
  source: DataSource,
  record: ExternalVehicle,
): Promise<'created' | 'updated'> {
  const { externalId, ...fields } = record;
  const data = {
    ...fields,
    stockNumber: fields.stockNumber ?? null,
    trim: fields.trim ?? null,
    price: fields.price ?? null,
    mileage: fields.mileage ?? null,
    source,
    externalId,
  };
  const local =
    (await db.vehicle.findUnique({
      where: { dealershipId_source_externalId: { dealershipId, source, externalId } },
    })) ??
    (await db.vehicle.findUnique({
      where: { dealershipId_vin: { dealershipId, vin: fields.vin } },
    }));
  if (local) {
    await db.vehicle.update({ where: { id: local.id }, data });
    return 'updated';
  }
  await db.vehicle.create({ data: { dealershipId, ...data } });
  return 'created';
}

export interface SyncSource<T> {
  provider: DataSource;
  fetchPage(cursor?: string): Promise<SyncPage<T>>;
  /** Waits for the provider's rate limit before each page. */
  acquire?(): Promise<void>;
}

export interface SyncResult {
  created: number;
  updated: number;
  pages: number;
}

/**
 * Pulls every page since the last cursor and upserts it (idempotent: rerunning a
 * page changes nothing). Progress is saved per page, so a failure resumes where
 * it stopped; the failure is stored on the connection for the dashboard and rethrown.
 */
export async function runSync<T extends ExternalCustomer | ExternalVehicle>(
  db: Db,
  dealershipId: string,
  side: IntegrationSide,
  source: SyncSource<T>,
  now: () => Date = () => new Date(),
): Promise<SyncResult> {
  const where = { dealershipId_side: { dealershipId, side } };
  const connection = await db.integrationConnection.findUniqueOrThrow({ where });
  const result: SyncResult = { created: 0, updated: 0, pages: 0 };
  // Resumes from the page the last sync ended on (re-reading it is harmless).
  let cursor = connection.syncCursor ?? undefined;
  try {
    for (;;) {
      await source.acquire?.();
      const page = await source.fetchPage(cursor);
      for (const record of page.records) {
        const outcome =
          side === 'CRM'
            ? await upsertSyncedCustomer(
                db,
                dealershipId,
                source.provider,
                record as ExternalCustomer,
              )
            : await upsertSyncedVehicle(
                db,
                dealershipId,
                source.provider,
                record as ExternalVehicle,
              );
        result[outcome] += 1;
      }
      result.pages += 1;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
      await db.integrationConnection.update({ where, data: { syncCursor: cursor } });
    }
    await db.integrationConnection.update({
      where,
      data: { lastSyncAt: now(), lastError: null },
    });
    return result;
  } catch (error) {
    await db.integrationConnection.update({
      where,
      data: {
        status: 'ERROR',
        lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      },
    });
    throw error;
  }
}
