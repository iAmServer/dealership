import type { ToolExecutor } from '@dealership/ai';
import { integrationCredentialContext } from '@dealership/config';
import { apiEnvSchema, parseEnv, secretBoxFromEnv } from '@dealership/config/node';
import {
  CRM_CONTRACT,
  DMS_CONTRACT,
  INVENTORY_CONTRACT,
  type CrmFixture,
  type DmsFixture,
  type InventoryFixture,
} from '@dealership/integrations';
import type { INestApplication } from '@nestjs/common';
import { subDays } from 'date-fns';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOOL_EXECUTOR } from '../src/ai/ai.tokens.js';
import { API_ENV } from '../src/config/api-env.js';
import { DealershipProviderFactory } from '../src/integrations/dealership-provider.factory.js';
import { createTestApp } from './app.js';
import {
  accessTokenFor,
  cleanup,
  createDealership,
  createUser,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-integ-a-${runId}`;
const B = `test-integ-b-${runId}`;
const C = `test-integ-c-${runId}`;
const email = (who: string) => `${who}-${runId}@integ-test.example.com`;
const id = (name: string) => `${name}-${runId}`;
const env = parseEnv(apiEnvSchema, {
  ...process.env,
  SECRETS_MASTER_KEYS: `k1:${randomBytes(32).toString('base64')}`,
});
const SECRET = `hubspot-token-${runId}`;

let app: INestApplication;
const tokens = new Map<string, string>();
const http = () => request(app.getHttpServer());
const as = (who: string) => ({ Authorization: `Bearer ${tokens.get(who)}` });

beforeAll(async () => {
  for (const dealership of [A, B, C]) await createDealership(prisma, dealership);
  await prisma.customer.createMany({
    data: [
      {
        id: id('ada'),
        dealershipId: A,
        firstName: 'Ada',
        lastName: 'L',
        email: `ada-${runId}@example.com`,
      },
      {
        id: id('bob'),
        dealershipId: B,
        firstName: 'Bob',
        lastName: 'O',
        email: `bob-${runId}@example.com`,
      },
    ],
  });
  const vehicle = { year: 2026, make: 'Nissan', model: 'Rogue', condition: 'NEW' as const };
  await prisma.vehicle.createMany({
    data: [
      { ...vehicle, id: id('rogue'), dealershipId: A, vin: id('VINA').slice(0, 17), price: 32_998 },
      { ...vehicle, id: id('other'), dealershipId: B, vin: id('VINB').slice(0, 17) },
    ],
  });
  await prisma.customerVehicle.create({
    data: {
      id: id('ada-car'),
      dealershipId: A,
      customerId: id('ada'),
      vin: id('OWN'),
      year: 2018,
      make: 'Nissan',
      model: 'Sentra',
    },
  });
  for (const days of [30, 400])
    await prisma.serviceRecord.create({
      data: {
        dealershipId: A,
        customerId: id('ada'),
        customerVehicleId: id('ada-car'),
        serviceDate: subDays(new Date(), days),
        description: `Service ${days} days ago`,
      },
    });
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('admin-c'), role: 'DEALERSHIP_ADMIN', dealershipId: C });
  app = await createTestApp((builder) => builder.overrideProvider(API_ENV).useValue(env));
  for (const who of ['admin', 'admin-c']) tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.appointment.deleteMany({ where: { dealershipId: A } });
  await cleanup(prisma, [A, B, C], []);
  await prisma.$disconnect();
});

describe('provider contract: the mock, through the factory (integration — needs PostgreSQL)', () => {
  const provider = () => app.get(DealershipProviderFactory).forDealership(A);
  const crmFixture: CrmFixture = {
    knownEmail: `ada-${runId}@example.com`,
    otherDealershipEmail: `bob-${runId}@example.com`,
    customerId: id('ada'),
  };
  const inventoryFixture: InventoryFixture = {
    vehicleId: id('rogue'),
    otherDealershipVehicleId: id('other'),
  };
  const dmsFixture: DmsFixture = {
    serviceVehicleId: id('ada-car'),
    customerId: id('ada'),
    appointmentType: 'SERVICE',
  };
  for (const contract of CRM_CONTRACT)
    it(`CRM: ${contract.name}`, async () => contract.run(await provider(), crmFixture));
  for (const contract of INVENTORY_CONTRACT)
    it(`Inventory: ${contract.name}`, async () => contract.run(await provider(), inventoryFixture));
  for (const contract of DMS_CONTRACT)
    it(`DMS: ${contract.name}`, async () => contract.run(await provider(), dmsFixture));
});

describe('Settings → Integrations (integration — needs PostgreSQL)', () => {
  it('starts on the mock for every side, and tests the connection', async () => {
    const { body } = await http().get('/integrations').set(as('admin')).expect(200);
    expect(body.connections).toEqual({
      CRM: { side: 'CRM', provider: 'MOCK', status: 'NOT_TESTED', savedFields: [] },
      INVENTORY: { side: 'INVENTORY', provider: 'MOCK', status: 'NOT_TESTED', savedFields: [] },
      DMS: { side: 'DMS', provider: 'MOCK', status: 'NOT_TESTED', savedFields: [] },
    });
    expect(body.providers.map((p: { id: string }) => p.id)).toEqual([
      'MOCK',
      'HUBSPOT',
      'MERLIN',
      'SERTI',
    ]);
    expect(body.canStoreCredentials).toBe(true);
    const tested = await http().post('/integrations/CRM/test').set(as('admin')).expect(200);
    expect(tested.body.connections.CRM).toMatchObject({ status: 'CONNECTED' });
    expect(tested.body.connections.CRM.lastTestedAt).toBeTruthy();
  });

  it('refuses systems no longer integrated and a system on the wrong side', async () => {
    for (const provider of ['VINSOLUTIONS', 'KEYLOOP', 'SALESFORCE'])
      await http().put('/integrations/CRM').set(as('admin')).send({ provider }).expect(400);
    const wrongSide = await http()
      .put('/integrations/CRM')
      .set(as('admin'))
      .send({ provider: 'MERLIN' })
      .expect(400);
    expect(wrongSide.body.code).toBe('INTEGRATION_UNAVAILABLE');
    await http()
      .put('/integrations/INVENTORY')
      .set(as('admin'))
      .send({ provider: 'SERTI' })
      .expect(400);
    await http().put('/integrations/POS').set(as('admin')).send({ provider: 'MOCK' }).expect(400);
  });

  it('seals credentials, shows only which fields are saved, and audits without them', async () => {
    const missing = await http()
      .put('/integrations/CRM')
      .set(as('admin-c'))
      .send({ provider: 'HUBSPOT', credentials: {} })
      .expect(400);
    expect(missing.body.details).toEqual([
      expect.objectContaining({ path: 'credentials.accessToken' }),
    ]);
    const saved = await http()
      .put('/integrations/CRM')
      .set(as('admin-c'))
      .send({ provider: 'HUBSPOT', credentials: { accessToken: SECRET } })
      .expect(200);
    expect(saved.body.connections.CRM).toMatchObject({
      provider: 'HUBSPOT',
      status: 'NOT_TESTED',
      savedFields: ['accessToken'],
    });
    expect(JSON.stringify(saved.body)).not.toContain(SECRET);
    const row = await prisma.integrationConnection.findUniqueOrThrow({
      where: { dealershipId_side: { dealershipId: C, side: 'CRM' } },
    });
    expect(row.ciphertext).not.toContain(SECRET);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { dealershipId: C, action: 'integration.updated', entityId: 'CRM' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.changes).toEqual({ provider: 'HUBSPOT', credentials: '[REDACTED]' });

    // Sealed for C's CRM: it doesn't open for another dealership.
    const box = secretBoxFromEnv(env)!;
    const sealed = { ciphertext: row.ciphertext!, keyId: row.keyId! };
    expect(await box.open(sealed, integrationCredentialContext(C, 'CRM', 'HUBSPOT'))).toContain(
      SECRET,
    );
    await expect(
      box.open(sealed, integrationCredentialContext(A, 'CRM', 'HUBSPOT')),
    ).rejects.toThrow();
    // A's settings are its own.
    const other = await http().get('/integrations').set(as('admin')).expect(200);
    expect(other.body.connections.CRM.provider).toBe('MOCK');
  });

  it('connects Merlin and Serti (simulated): live inventory and Serti service history', async () => {
    for (const [side, provider] of [
      ['INVENTORY', 'MERLIN'],
      ['DMS', 'SERTI'],
    ] as const) {
      await http().put(`/integrations/${side}`).set(as('admin')).send({ provider }).expect(200);
      const tested = await http().post(`/integrations/${side}/test`).set(as('admin')).expect(200);
      expect(tested.body.connections[side]).toMatchObject({ provider, status: 'CONNECTED' });
    }
    const inventory = await http()
      .get('/inventory/search?model=Rogue')
      .set(as('admin'))
      .expect(200);
    expect(inventory.body.length).toBeGreaterThan(0);
    expect(inventory.body[0]).toMatchObject({ model: 'Rogue', source: 'MERLIN' });
  });

  it('a Merlin outage shows on the dashboard and turns the assistant’s tool call into UNAVAILABLE and a handoff', async () => {
    const { merlin } = app.get(DealershipProviderFactory).simulated;
    const working = { search: merlin.search, ping: merlin.ping };
    merlin.search = merlin.ping = async () => {
      throw new Error('connection refused');
    };
    try {
      const tested = await http().post('/integrations/INVENTORY/test').set(as('admin')).expect(200);
      expect(tested.body.connections.INVENTORY).toMatchObject({ status: 'ERROR' });
      expect(tested.body.connections.INVENTORY.lastError).toMatch(/Merlin is unavailable/);

      const session = app.get<ToolExecutor>(TOOL_EXECUTOR).session({
        dealershipId: A,
        conversationId: id('conv'),
        locale: 'en',
      });
      expect(await session.call('searchInventory', { model: 'Rogue' })).toEqual({
        tool: 'searchInventory',
        ok: false,
        errorCode: 'UNAVAILABLE',
      });
      expect(session.needsHuman).toBe(true);
      // The CRM side is still the mock: customer lookups keep working.
      const provider = await app.get(DealershipProviderFactory).forDealership(A);
      expect((await provider.findCustomer({ email: `ada-${runId}@example.com` }))?.id).toBe(
        id('ada'),
      );
    } finally {
      Object.assign(merlin, working);
    }
  });
});
