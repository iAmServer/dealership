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
const A = `test-read-a-${runId}`;
const B = `test-read-b-${runId}`;
const email = (who: string) => `${who}-${runId}@read-test.example.com`;
const id = (name: string) => `${name}-${runId}`;

let app: INestApplication;
const tokens = new Map<string, string>();
const get = (path: string, who = 'admin') =>
  request(app.getHttpServer())
    .get(path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

async function seed(): Promise<void> {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  const salesId = await createUser(prisma, {
    email: email('admin'),
    role: 'DEALERSHIP_ADMIN',
    dealershipId: A,
  });
  await createUser(prisma, { email: email('finance'), role: 'FINANCE_USER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });

  const vehicle = { make: 'Nissan', condition: 'NEW' as const, features: [] };
  await prisma.vehicle.createMany({
    data: [
      {
        ...vehicle,
        id: id('rogue'),
        dealershipId: A,
        vin: id('VIN1'),
        stockNumber: id('RN1'),
        year: 2026,
        model: 'Rogue',
        status: 'AVAILABLE',
        price: 33_998,
      },
      {
        ...vehicle,
        id: id('kicks'),
        dealershipId: A,
        vin: id('VIN2'),
        year: 2025,
        model: 'Kicks',
        status: 'SOLD',
      },
      {
        ...vehicle,
        id: id('civic'),
        dealershipId: A,
        vin: id('VIN3'),
        year: 2019,
        make: 'Honda',
        model: 'Civic',
        condition: 'USED',
        status: 'AVAILABLE',
      },
      {
        ...vehicle,
        id: id('b-rogue'),
        dealershipId: B,
        vin: id('VIN4'),
        year: 2026,
        model: 'Rogue',
        status: 'AVAILABLE',
      },
    ],
  });
  await prisma.customer.createMany({
    data: [
      {
        id: id('ada'),
        dealershipId: A,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: email('ada'),
        phone: '+15065550181',
      },
      {
        id: id('chloé'),
        dealershipId: A,
        firstName: 'Chloé',
        lastName: 'Arsenault',
        preferredLocale: 'fr-CA',
      },
      { id: id('bob'), dealershipId: B, firstName: 'Bob', lastName: 'Other' },
    ],
  });
  await prisma.customerVehicle.create({
    data: {
      id: id('ada-car'),
      dealershipId: A,
      customerId: id('ada'),
      vin: id('OWN1'),
      year: 2018,
      make: 'Nissan',
      model: 'Sentra',
    },
  });
  await prisma.lead.createMany({
    data: [
      {
        id: id('lead-1'),
        dealershipId: A,
        customerId: id('ada'),
        vehicleId: id('rogue'),
        assignedUserId: salesId,
        source: 'WEB_CHAT',
        status: 'NEW',
      },
      {
        id: id('lead-2'),
        dealershipId: A,
        customerId: id('chloé'),
        source: 'PHONE',
        status: 'WON',
      },
      { id: id('lead-b'), dealershipId: B, customerId: id('bob'), source: 'PHONE' },
    ],
  });
  await prisma.appointment.createMany({
    data: [
      {
        id: id('appt-1'),
        dealershipId: A,
        customerId: id('ada'),
        type: 'TEST_DRIVE',
        vehicleId: id('rogue'),
        startsAt: new Date('2026-11-02T13:00:00Z'),
        endsAt: new Date('2026-11-02T13:30:00Z'),
      },
      {
        id: id('appt-2'),
        dealershipId: A,
        customerId: id('ada'),
        type: 'SERVICE',
        customerVehicleId: id('ada-car'),
        startsAt: new Date('2026-09-01T13:00:00Z'),
        endsAt: new Date('2026-09-01T14:30:00Z'),
        status: 'COMPLETED',
      },
      {
        id: id('appt-b'),
        dealershipId: B,
        customerId: id('bob'),
        type: 'SERVICE',
        startsAt: new Date('2026-11-02T13:00:00Z'),
        endsAt: new Date('2026-11-02T14:30:00Z'),
      },
    ],
  });
}

beforeAll(async () => {
  await seed();
  app = await createTestApp();
  for (const who of ['admin', 'finance']) tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

const ids = (body: { items: { id: string }[] }) => body.items.map((item) => item.id);

describe('read APIs (integration — needs PostgreSQL)', () => {
  it('lists only the caller’s dealership, with totals', async () => {
    const vehicles = await get('/vehicles').expect(200);
    expect(vehicles.body).toMatchObject({ total: 3, page: 1, pageSize: 25 });
    expect(ids(vehicles.body)).not.toContain(id('b-rogue'));
    expect((await get('/customers').expect(200)).body.total).toBe(2);
    expect((await get('/leads').expect(200)).body.total).toBe(2);
    expect((await get('/appointments').expect(200)).body.total).toBe(2);
  });

  it('paginates', async () => {
    const second = await get('/vehicles?pageSize=2&page=2').expect(200);
    expect(second.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(second.body.items).toHaveLength(1);
  });

  it('filters and searches', async () => {
    expect(ids((await get('/vehicles?status=AVAILABLE&condition=NEW').expect(200)).body)).toEqual([
      id('rogue'),
    ]);
    expect(ids((await get(`/vehicles?search=${id('RN1')}`).expect(200)).body)).toEqual([
      id('rogue'),
    ]);
    expect(ids((await get('/customers?search=arsen').expect(200)).body)).toEqual([id('chloé')]);
    expect(ids((await get('/customers?search=555-0181').expect(200)).body)).toEqual([id('ada')]);
    expect(ids((await get('/leads?status=WON').expect(200)).body)).toEqual([id('lead-2')]);
    expect(ids((await get('/appointments?from=2026-10-01T00:00:00Z').expect(200)).body)).toEqual([
      id('appt-1'),
    ]);
    expect(ids((await get('/appointments?type=SERVICE').expect(200)).body)).toEqual([id('appt-2')]);
  });

  it('includes the people and vehicles a record refers to', async () => {
    const lead = (await get(`/leads/${id('lead-1')}`).expect(200)).body;
    expect(lead).toMatchObject({
      customer: { id: id('ada'), firstName: 'Ada' },
      vehicle: { id: id('rogue'), model: 'Rogue', year: 2026 },
      assignedUser: { firstName: 'Test' },
    });
    const service = (await get(`/appointments/${id('appt-2')}`).expect(200)).body;
    expect(service.vehicle).toMatchObject({ id: id('ada-car'), model: 'Sentra' });
    const customer = (await get(`/customers/${id('ada')}`).expect(200)).body;
    expect(customer.vehicles).toEqual([
      expect.objectContaining({ id: id('ada-car'), vin: id('OWN1') }),
    ]);
    expect((await get(`/vehicles/${id('rogue')}`).expect(200)).body).toMatchObject({
      price: 33_998,
    });
  });

  it('returns 404 for another dealership’s records', async () => {
    for (const path of [
      `/vehicles/${id('b-rogue')}`,
      `/customers/${id('bob')}`,
      `/leads/${id('lead-b')}`,
      `/appointments/${id('appt-b')}`,
    ]) {
      const response = await get(path).expect(404);
      expect(response.body.code).toBe('NOT_FOUND');
    }
  });

  it('validates query parameters', async () => {
    expect((await get('/vehicles?pageSize=1000').expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await get('/leads?status=MAYBE').expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await get('/appointments?from=yesterday').expect(400)).body.code).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('applies permissions per resource', async () => {
    await get('/vehicles', 'finance').expect(200);
    await get('/leads', 'finance').expect(200);
    expect((await get('/appointments', 'finance').expect(403)).body.code).toBe('AUTH_FORBIDDEN');
  });
});
