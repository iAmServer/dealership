import { apiEnvSchema, parseEnv } from '@dealership/config/node';
import { KeyloopDealershipProvider, MockDealershipProvider } from '@dealership/integrations';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/api-env.js';
import { DealershipProviderFactory } from '../src/integrations/dealership-provider.factory.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const mockDealership = `test-factory-mock-${runId}`;
const keyloopDealership = `test-factory-keyloop-${runId}`;

async function factoryWith(
  keyloopEnabled: boolean,
): Promise<[INestApplication, DealershipProviderFactory]> {
  const app = await createTestApp((builder) =>
    builder
      .overrideProvider(API_ENV)
      .useValue(
        parseEnv(apiEnvSchema, { ...process.env, KEYLOOP_ENABLED: String(keyloopEnabled) }),
      ),
  );
  return [app, app.get(DealershipProviderFactory)];
}

beforeAll(async () => {
  await createDealership(prisma, mockDealership);
  await createDealership(prisma, keyloopDealership);
  await prisma.dealership.update({
    where: { id: keyloopDealership },
    data: { provider: 'KEYLOOP' },
  });
});

afterAll(async () => {
  await cleanup(prisma, [mockDealership, keyloopDealership], []);
  await prisma.$disconnect();
});

describe('DealershipProviderFactory (integration — needs PostgreSQL)', () => {
  it('returns a mock provider bound to the dealership', async () => {
    const [app, factory] = await factoryWith(false);
    try {
      expect((await factory.forDealership(mockDealership)).dealershipId).toBe(mockDealership);
      for (const side of ['CRM', 'DMS'] as const)
        expect(await factory.forSide(mockDealership, side)).toBeInstanceOf(MockDealershipProvider);
    } finally {
      await app.close();
    }
  });

  it('refuses a Keyloop dealership while Keyloop is disabled, instead of serving mock data', async () => {
    const [app, factory] = await factoryWith(false);
    try {
      await expect(factory.forDealership(keyloopDealership)).rejects.toMatchObject({
        code: 'UNAVAILABLE',
      });
    } finally {
      await app.close();
    }
  });

  it('returns the Keyloop provider once enabled', async () => {
    const [app, factory] = await factoryWith(true);
    try {
      expect(await factory.forSide(keyloopDealership, 'DMS')).toBeInstanceOf(
        KeyloopDealershipProvider,
      );
      expect((await factory.forDealership(keyloopDealership)).dealershipId).toBe(keyloopDealership);
    } finally {
      await app.close();
    }
  });

  it('rejects unknown dealerships', async () => {
    const [app, factory] = await factoryWith(false);
    try {
      await expect(factory.forDealership(`missing-${runId}`)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    } finally {
      await app.close();
    }
  });
});
