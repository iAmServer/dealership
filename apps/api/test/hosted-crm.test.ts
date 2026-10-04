import { apiEnvSchema, parseEnv } from '@dealership/config/node';
import {
  CRM_CONTRACT,
  HUBSPOT_FIXTURES as F,
  HubSpotClient,
  MirroredCrmProvider,
  MockDealershipProvider,
  RateLimiter,
  defaultScheduleRules,
  type CrmFixture,
} from '@dealership/integrations';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/api-env.js';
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
const A = `test-crm-a-${runId}`;
const B = `test-crm-b-${runId}`;
const id = (name: string) => `${name}-${runId}`;
const KNOWN = 'chloe.leblanc@example.com';

/**
 * HubSpot as these tests see it: answers shaped by the recorded responses. It knows
 * Chloé (contact 51); everyone else is created as contact 77; deals count from 9001.
 */
function fakeHubSpot(options: { down?: boolean } = {}) {
  const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  let deal = 9000;
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname;
    const method = init.method ?? 'GET';
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method, path, body });
    if (options.down) return new Response('{"status":"error"}', { status: 503 });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    if (path.endsWith('/contacts/search')) {
      const asked = JSON.stringify(body);
      return json(asked.includes(KNOWN) ? F.contactSearch : F.contactSearchEmpty);
    }
    if (method === 'POST' && path.endsWith('/objects/contacts')) return json(F.contactCreated, 201);
    if (method === 'POST' && path.endsWith('/objects/deals'))
      return json({ ...F.dealCreated, id: String(++deal) }, 201);
    if (method === 'PATCH') return json(F.dealCreated);
    if (path.endsWith('/objects/notes')) return json({ id: '1' }, 201);
    return json(F.contactsPage);
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

function mirrored(dealershipId: string, hubspot = fakeHubSpot()) {
  const client = new HubSpotClient(
    'pat-test',
    { vehicleField: 'vehicle_of_interest' },
    {
      fetch: hubspot.fetch,
      limiter: new RateLimiter(1000),
      retryDelayMs: 0,
    },
  );
  const local = new MockDealershipProvider(
    prisma,
    dealershipId,
    defaultScheduleRules('America/Moncton'),
  );
  return { crm: new MirroredCrmProvider(local, client, prisma), hubspot };
}

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.customer.createMany({
    data: [
      {
        id: id('noah'),
        dealershipId: A,
        firstName: 'Noah',
        lastName: 'Cormier',
        email: `noah-${runId}@example.com`,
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
  await prisma.vehicle.create({
    data: {
      id: id('rogue'),
      dealershipId: A,
      vin: id('VIN').slice(0, 17),
      year: 2026,
      make: 'Nissan',
      model: 'Rogue',
      trim: 'SV',
      condition: 'NEW',
    },
  });
});

afterAll(async () => {
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('provider contract: HubSpot mirrored over the local records', () => {
  const fixture: CrmFixture = {
    knownEmail: `noah-${runId}@example.com`,
    otherDealershipEmail: `bob-${runId}@example.com`,
    customerId: id('noah'),
  };
  for (const contract of CRM_CONTRACT)
    it(contract.name, async () => contract.run(mirrored(A).crm, fixture));
});

describe('HubSpot as the system of record (integration — needs PostgreSQL)', () => {
  it('imports a contact HubSpot knows on lookup, mapped so it is never imported twice', async () => {
    const { crm } = mirrored(A);
    const found = await crm.findCustomer({ email: KNOWN });
    expect(found).toMatchObject({ dealershipId: A, firstName: 'Chloé', email: KNOWN });
    await crm.findCustomer({ email: KNOWN });
    expect(
      await prisma.customer.findMany({ where: { dealershipId: A, externalId: '51' } }),
    ).toEqual([expect.objectContaining({ source: 'HUBSPOT', preferredLocale: 'fr-CA' })]);
    // Another dealership's lookup imports into that dealership only.
    await mirrored(B).crm.findCustomer({ email: KNOWN });
    expect(
      await prisma.customer.count({ where: { externalId: '51', dealershipId: { in: [A, B] } } }),
    ).toBe(2);
  });

  it('creates the contact and deal, maps them locally, and pushes later changes and notes', async () => {
    const { crm, hubspot } = mirrored(A);
    const lead = await crm.createLead({
      customerId: id('noah'),
      source: 'WEB_CHAT',
      vehicleId: id('rogue'),
    });
    const stored = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(stored).toMatchObject({ dataSource: 'HUBSPOT', externalId: '9001', status: 'NEW' });
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: id('noah') } })).toMatchObject({
      source: 'HUBSPOT',
      externalId: '77',
    });
    const dealBody = hubspot.calls.find((c) => c.path.endsWith('/objects/deals'))!.body!;
    expect(dealBody.properties).toMatchObject({
      dealstage: 'appointmentscheduled',
      vehicle_of_interest: '2026 Nissan Rogue SV',
    });

    await crm.updateLead(lead.id, { status: 'CONTACTED', notes: 'Called back, wants Saturday.' });
    expect(hubspot.calls.slice(-2).map((c) => [c.method, c.path])).toEqual([
      ['PATCH', '/crm/v3/objects/deals/9001'],
      ['POST', '/crm/v3/objects/notes'],
    ]);
    // The next lead for the same customer reuses the mapped contact: no new contact.
    const contactsCreated = () =>
      hubspot.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/objects/contacts'))
        .length;
    const before = contactsCreated();
    await crm.createLead({ customerId: id('noah'), source: 'PHONE' });
    expect(contactsCreated()).toBe(before);
  });

  it('when HubSpot is down, refuses the lead (UNAVAILABLE) without creating anything locally', async () => {
    const { crm } = mirrored(A, fakeHubSpot({ down: true }));
    const leads = () => prisma.lead.count({ where: { dealershipId: A } });
    const before = await leads();
    await expect(
      crm.createLead({ customerId: id('noah'), source: 'WEB_CHAT' }),
    ).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(await leads()).toBe(before);
  });
});

describe('Settings → Integrations with HubSpot (integration — needs PostgreSQL)', () => {
  let app: INestApplication;
  let token: string;
  beforeAll(async () => {
    await createUser(prisma, {
      email: `admin-${runId}@crm-test.example.com`,
      role: 'DEALERSHIP_ADMIN',
      dealershipId: B,
    });
    app = await createTestApp((builder) =>
      builder.overrideProvider(API_ENV).useValue(
        parseEnv(apiEnvSchema, {
          ...process.env,
          SECRETS_MASTER_KEYS: `k1:${randomBytes(32).toString('base64')}`,
        }),
      ),
    );
    token = await accessTokenFor(app, `admin-${runId}@crm-test.example.com`);
  });
  afterAll(() => app?.close());

  it('saves the token and a per-dealership field mapping, refusing unsafe names', async () => {
    const put = (body: object) =>
      request(app.getHttpServer())
        .put('/integrations/CRM')
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    await put({
      provider: 'HUBSPOT',
      credentials: { accessToken: 'pat-x' },
      fieldMapping: { vehicleField: "x'); DROP" },
    }).expect(400);
    const { body } = await put({
      provider: 'HUBSPOT',
      credentials: { accessToken: 'pat-na1-secret' },
      fieldMapping: { leadStatus: { NEW: 'lead_in' }, vehicleField: 'vehicle_of_interest' },
    }).expect(200);
    expect(body.connections.CRM).toMatchObject({
      provider: 'HUBSPOT',
      savedFields: ['accessToken'],
      fieldMapping: { leadStatus: { NEW: 'lead_in' }, vehicleField: 'vehicle_of_interest' },
    });
    expect(JSON.stringify(body)).not.toContain('pat-na1-secret');
    // HubSpot can't be reached from here (or refuses the fake token): the test reports it.
    const tested = await request(app.getHttpServer())
      .post('/integrations/CRM/test')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(tested.body.connections.CRM.status).toBe('ERROR');
    expect(tested.body.connections.CRM.lastError).toMatch(/HubSpot/);
  });
});
