import { zonedInstant } from '@dealership/integrations';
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
const A = `test-book-a-${runId}`;
const B = `test-book-b-${runId}`;
const TZ = 'America/Moncton';
const email = (who: string) => `${who}-${runId}@booking-test.example.com`;
const id = (name: string) => `${name}-${runId}`;

/** The next given ISO weekday at least a week ahead, at a local time, as an ISO instant. */
function upcoming(isoWeekday: number, hour: number, minute = 0): string {
  const base = new Date(Date.now() + 8 * 24 * 3600_000);
  for (let offset = 0; offset < 7; offset++) {
    const day = new Date(base.getTime() + offset * 24 * 3600_000);
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: TZ,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
      })
        .formatToParts(day)
        .map((p) => [p.type, p.value]),
    );
    if (
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday!) + 1 ===
      isoWeekday
    ) {
      return zonedInstant(
        { year: +parts.year!, month: +parts.month!, day: +parts.day! },
        hour * 60 + minute,
        TZ,
      ).toISOString();
    }
  }
  throw new Error('unreachable');
}

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'post' | 'put', path: string, who: string) =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  const roles = {
    admin: 'DEALERSHIP_ADMIN',
    service: 'SERVICE_MANAGER',
    agent: 'SALES_AGENT',
    salesManager: 'SALES_MANAGER',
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
  await prisma.customerVehicle.createMany({
    data: [
      {
        id: id('ada-car'),
        dealershipId: A,
        customerId: id('ada'),
        vin: id('OWN1'),
        year: 2019,
        make: 'Nissan',
        model: 'Sentra',
      },
      {
        id: id('cy-car'),
        dealershipId: A,
        customerId: id('cy'),
        vin: id('OWN2'),
        year: 2020,
        make: 'Nissan',
        model: 'Kicks',
      },
    ],
  });
  const car = {
    dealershipId: A,
    year: 2026,
    make: 'Nissan',
    model: 'Rogue',
    condition: 'NEW' as const,
  };
  await prisma.vehicle.createMany({
    data: [
      { ...car, id: id('rogue'), vin: id('V1'), status: 'AVAILABLE' },
      { ...car, id: id('sold'), vin: id('V2'), status: 'SOLD' },
    ],
  });
  await prisma.appointment.create({
    data: {
      id: id('b-appt'),
      dealershipId: B,
      customerId: id('bob'),
      type: 'SERVICE',
      startsAt: new Date(upcoming(2, 10)),
      endsAt: new Date(upcoming(2, 11)),
    },
  });

  app = await createTestApp();
  for (const who of Object.keys(roles)) tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

const SETTINGS = {
  hours: {
    SALES: [1, 2, 3, 4, 5]
      .map((weekday) => ({ weekday, opensAt: '09:00', closesAt: '20:00' }))
      .concat({ weekday: 6, opensAt: '09:00', closesAt: '17:00' }),
    SERVICE: [1, 2, 3, 4, 5]
      .map((weekday) => ({ weekday, opensAt: '07:30', closesAt: '17:30' }))
      .concat({ weekday: 6, opensAt: '08:00', closesAt: '12:00' }),
  },
  appointmentTypes: {
    SALES_VISIT: { durationMinutes: 60, capacity: 3, stepMinutes: 30 },
    TEST_DRIVE: { durationMinutes: 30, capacity: 2, stepMinutes: 30 },
    SERVICE: { durationMinutes: 60, capacity: 1, stepMinutes: 60 },
  },
};

describe('scheduling settings (integration — needs PostgreSQL)', () => {
  it('starts from the defaults', async () => {
    const { body } = await call('get', '/scheduling/settings', 'agent').expect(200);
    expect(body).toMatchObject({
      isDefault: true,
      appointmentTypes: { SERVICE: { durationMinutes: 90 } },
    });
  });

  it('lets admins replace the settings, which availability then follows', async () => {
    const { body } = await call('put', '/scheduling/settings', 'admin').send(SETTINGS).expect(200);
    expect(body.isDefault).toBe(false);
    expect(body.hours.SERVICE).toContainEqual({ weekday: 6, opensAt: '08:00', closesAt: '12:00' });
    const saturday = await call(
      'get',
      `/appointments/availability?type=SERVICE&from=${upcoming(6, 0)}&to=${upcoming(6, 23)}`,
      'service',
    ).expect(200);
    expect(saturday.body.map((slot: { startsAt: string }) => slot.startsAt)).toEqual([
      upcoming(6, 8),
      upcoming(6, 9),
      upcoming(6, 10),
      upcoming(6, 11),
    ]);
  });

  it('validates settings and needs dealership:manage', async () => {
    const bad = structuredClone(SETTINGS);
    bad.hours.SALES[0] = { weekday: 1, opensAt: '18:00', closesAt: '09:00' };
    await call('put', '/scheduling/settings', 'admin').send(bad).expect(400);
    const duplicate = structuredClone(SETTINGS);
    duplicate.hours.SERVICE.push({ weekday: 1, opensAt: '10:00', closesAt: '11:00' });
    await call('put', '/scheduling/settings', 'admin').send(duplicate).expect(400);
    await call('put', '/scheduling/settings', 'salesManager').send(SETTINGS).expect(403);
  });
});

describe('booking (integration — needs PostgreSQL)', () => {
  it('lets sales agents book test drives of available vehicles, and nothing else', async () => {
    const { body } = await call('post', '/appointments', 'agent')
      .send({
        customerId: id('ada'),
        type: 'TEST_DRIVE',
        vehicleId: id('rogue'),
        startsAt: upcoming(1, 18),
      })
      .expect(201);
    expect(body).toMatchObject({
      type: 'TEST_DRIVE',
      status: 'SCHEDULED',
      vehicle: { id: id('rogue') },
      customer: { id: id('ada') },
    });
    await call('post', '/appointments', 'agent')
      .send({ customerId: id('ada'), type: 'SERVICE', startsAt: upcoming(1, 9) })
      .expect(403);
    const sold = await call('post', '/appointments', 'agent')
      .send({
        customerId: id('ada'),
        type: 'TEST_DRIVE',
        vehicleId: id('sold'),
        startsAt: upcoming(1, 18),
      })
      .expect(409);
    expect(sold.body.code).toBe('CONFLICT');
    await call('post', '/appointments', 'agent')
      .send({ customerId: id('ada'), type: 'TEST_DRIVE', startsAt: upcoming(1, 18) })
      .expect(400);
  });

  it('books service only for the customer’s own vehicle, inside opening hours', async () => {
    await call('post', '/appointments', 'service')
      .send({
        customerId: id('ada'),
        type: 'SERVICE',
        customerVehicleId: id('cy-car'),
        startsAt: upcoming(2, 8, 30),
      })
      .expect(400);
    await call('post', '/appointments', 'service')
      .send({ customerId: id('ada'), type: 'SERVICE', startsAt: upcoming(2, 18) })
      .expect(409);
    const { body } = await call('post', '/appointments', 'service')
      .send({
        customerId: id('ada'),
        type: 'SERVICE',
        customerVehicleId: id('ada-car'),
        startsAt: upcoming(2, 8, 30),
      })
      .expect(201);
    expect(body.vehicle).toMatchObject({ id: id('ada-car'), model: 'Sentra' });
  });

  it('never double-books: concurrent requests for the last places get exactly the capacity', async () => {
    const startsAt = upcoming(3, 14);
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        call('post', '/appointments', 'agent').send({
          customerId: id('cy'),
          type: 'TEST_DRIVE',
          vehicleId: id('rogue'),
          startsAt,
        }),
      ),
    );
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 201, 409, 409, 409]);
    expect(
      await prisma.appointment.count({
        where: { dealershipId: A, startsAt: new Date(startsAt), status: 'SCHEDULED' },
      }),
    ).toBe(2);
  });

  it('reschedules and cancels, with an audit trail', async () => {
    const { body: booked } = await call('post', '/appointments', 'service')
      .send({
        customerId: id('cy'),
        type: 'SERVICE',
        customerVehicleId: id('cy-car'),
        startsAt: upcoming(4, 9, 30),
      })
      .expect(201);
    const moved = await call('post', `/appointments/${booked.id}/reschedule`, 'service')
      .send({ startsAt: upcoming(4, 10, 30) })
      .expect(200);
    expect(moved.body.startsAt).toBe(upcoming(4, 10, 30));
    const cancelled = await call('post', `/appointments/${booked.id}/cancel`, 'service')
      .send({ reason: 'Customer called' })
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(
      (
        await call('post', `/appointments/${booked.id}/reschedule`, 'service')
          .send({ startsAt: upcoming(4, 11, 30) })
          .expect(409)
      ).body.code,
    ).toBe('CONFLICT');
    const actions = await prisma.auditLog.findMany({
      where: { entityId: booked.id },
      select: { action: true },
    });
    expect(actions.map((a) => a.action).sort()).toEqual([
      'appointment.cancelled',
      'appointment.created',
      'appointment.rescheduled',
    ]);
  });

  it('keeps other dealerships’ appointments out of reach', async () => {
    await call('post', `/appointments/${id('b-appt')}/cancel`, 'service')
      .send({})
      .expect(404);
    await call('post', '/appointments', 'service')
      .send({ customerId: id('bob'), type: 'SERVICE', startsAt: upcoming(2, 9) })
      .expect(404);
  });
});
