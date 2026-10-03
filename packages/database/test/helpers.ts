import { createPrismaClient, type PrismaClient } from '../src/index.js';

type TransactionClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

class Rollback extends Error {}

export function testClient(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL must be set for database integration tests');
  return createPrismaClient(url);
}

/** Runs `fn` in a transaction that is always rolled back, so tests leave no data behind. */
export async function withRollback(
  prisma: PrismaClient,
  fn: (tx: TransactionClient) => Promise<void>,
  timeoutMs = 5_000,
): Promise<void> {
  try {
    await prisma.$transaction(
      async (tx) => {
        await fn(tx);
        throw new Rollback();
      },
      { timeout: timeoutMs },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

export async function createDealership(tx: TransactionClient, slug: string) {
  return tx.dealership.create({
    data: { name: `Test ${slug}`, slug: `test-${slug}`, isDemo: true },
  });
}
