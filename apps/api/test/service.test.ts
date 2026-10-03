import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
const A = `test-svc-a-${runId}`;
const B = `test-svc-b-${runId}`;
const email = (who: string) => `${who}-${runId}@service-test.example.com`;
const id = (name: string) => `${name}-${runId}`;

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'post' | 'patch', path: string, who = 'manager') =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  const roles = {
    manager: 'SERVICE_MANAGER',
    advisor: 'SERVICE_ADVISOR',
    sales: 'SALES_AGENT',
  } as const;
  for (const [who, role] of Object.entries(roles))
    await createUser(prisma, { email: email(who), role, dealershipId: A });
  await prisma.customer.createMany({
    data: [
      { id: id('ada'), dealershipId: A, firstName: 'Ada', lastName: 'Test' },
      { id: id('cy'), dealershipId: A, firstName: 'Cy', lastName: 'Test' },
      { id: id('bob'), dealershipId: B, firstName: 'Bob', lastName: 'Other' },
    ],
  });
  const car = { make: 'Nissan', year: 2019 };
  await prisma.customerVehicle.createMany({
    data: [
      {
        ...car,
        id: id('ada-sentra'),
        dealershipId: A,
        customerId: id('ada'),
        vin: id('V1'),
        model: 'Sentra',
      },
      {
        ...car,
        id: id('ada-rogue'),
        dealershipId: A,
        customerId: id('ada'),
        vin: id('V2'),
        model: 'Rogue',
      },
      {
        ...car,
        id: id('cy-kicks'),
        dealershipId: A,
        customerId: id('cy'),
        vin: id('V3'),
        model: 'Kicks',
      },
      {
        ...car,
        id: id('bob-car'),
        dealershipId: B,
        customerId: id('bob'),
        vin: id('V4'),
        model: 'Altima',
      },
    ],
  });
  const record = (vehicle: string, customer: string, date: string, description: string) => ({
    dealershipId: A,
    customerVehicleId: id(vehicle),
    customerId: id(customer),
    serviceDate: new Date(date),
    description,
  });
  await prisma.serviceRecord.createMany({
    data: [
      record('ada-sentra', 'ada', '2026-01-10', 'Oil change'),
      record('ada-rogue', 'ada', '2026-05-02', 'Tire rotation'),
      record('ada-sentra', 'ada', '2026-08-20', 'Brake inspection'),
    ],
  });
  await prisma.serviceRequest.create({
    data: { id: id('b-request'), dealershipId: B, customerId: id('bob'), description: 'Noise' },
  });

  app = await createTestApp();
  for (const who of Object.keys(roles)) tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('service requests (integration — needs PostgreSQL)', () => {
  let requestId = '';

  it('creates a request with structured symptoms for the customer’s vehicle', async () => {
    const { body } = await call('post', '/service-requests')
      .send({
        customerId: id('ada'),
        customerVehicleId: id('ada-sentra'),
        category: 'Brakes',
        description: 'Grinding noise when braking',
        symptoms: { noise: 'grinding', when: 'braking', since: '2 weeks' },
      })
      .expect(201);
    requestId = body.id;
    expect(body).toMatchObject({
      status: 'OPEN',
      category: 'Brakes',
      symptoms: { noise: 'grinding' },
      vehicle: { model: 'Sentra' },
      customer: { firstName: 'Ada' },
    });
  });

  it('validates ownership, tenancy, size and permission', async () => {
    const base = { customerId: id('ada'), description: 'Check engine light' };
    await call('post', '/service-requests')
      .send({ ...base, customerVehicleId: id('cy-kicks') })
      .expect(400);
    await call('post', '/service-requests')
      .send({ ...base, customerId: id('bob') })
      .expect(404);
    await call('post', '/service-requests')
      .send({ ...base, symptoms: { notes: 'x'.repeat(9000) } })
      .expect(400);
    await call('post', '/service-requests', 'advisor').send(base).expect(403);
  });

  it('lists and filters, readable by service advisors', async () => {
    const { body } = await call(
      'get',
      `/service-requests?status=OPEN&customerId=${id('ada')}`,
      'advisor',
    ).expect(200);
    expect(body.items.map((r: { id: string }) => r.id)).toEqual([requestId]);
    await call('get', `/service-requests/${id('b-request')}`, 'advisor').expect(404);
    await call('get', '/service-requests', 'sales').expect(403);
  });

  it('follows the status lifecycle', async () => {
    const skip = await call('patch', `/service-requests/${requestId}`)
      .send({ status: 'COMPLETED' })
      .expect(409);
    expect(skip.body.code).toBe('SERVICE_REQUEST_INVALID_TRANSITION');
    for (const status of ['IN_PROGRESS', 'AWAITING_CUSTOMER', 'IN_PROGRESS', 'COMPLETED']) {
      await call('patch', `/service-requests/${requestId}`).send({ status }).expect(200);
    }
    await call('patch', `/service-requests/${requestId}`).send({ status: 'CANCELLED' }).expect(409);
    const { body } = await call('patch', `/service-requests/${requestId}`)
      .send({ category: null })
      .expect(200);
    expect(body.category).toBeUndefined();
    expect(
      await prisma.auditLog.count({
        where: { action: 'service_request.updated', entityId: requestId },
      }),
    ).toBe(5);
  });
});

describe('service history (integration — needs PostgreSQL)', () => {
  const descriptions = (records: { description: string }[]) => records.map((r) => r.description);

  it('returns a vehicle’s history, newest first', async () => {
    const { body } = await call(
      'get',
      `/service-history?customerVehicleId=${id('ada-sentra')}`,
      'advisor',
    ).expect(200);
    expect(descriptions(body)).toEqual(['Brake inspection', 'Oil change']);
  });

  it('merges all of a customer’s vehicles, newest first', async () => {
    const { body } = await call(
      'get',
      `/service-history?customerId=${id('ada')}`,
      'advisor',
    ).expect(200);
    expect(descriptions(body)).toEqual(['Brake inspection', 'Tire rotation', 'Oil change']);
    expect(
      (await call('get', `/service-history?customerId=${id('cy')}`, 'advisor').expect(200)).body,
    ).toEqual([]);
  });

  it('needs exactly one filter, stays in the dealership and needs service:read', async () => {
    await call('get', '/service-history', 'advisor').expect(400);
    await call(
      'get',
      `/service-history?customerId=${id('ada')}&customerVehicleId=${id('ada-rogue')}`,
      'advisor',
    ).expect(400);
    await call('get', `/service-history?customerVehicleId=${id('bob-car')}`, 'advisor').expect(404);
    await call('get', `/service-history?customerId=${id('ada')}`, 'sales').expect(403);
  });
});
