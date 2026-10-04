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
const A = `test-outcome-a-${runId}`;
const B = `test-outcome-b-${runId}`;
const id = (name: string) => `${name}-${runId}`;
const email = (who: string) => `${who}-${runId}@outcome-test.example.com`;

let app: INestApplication;
const tokens = new Map<string, string>();
const as = (who: string, method: 'get' | 'post', path: string) =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: email('service'), role: 'SERVICE_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('agent'), role: 'SALES_AGENT', dealershipId: A });
  await createUser(prisma, { email: email('other'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  await prisma.customer.createMany({
    data: [
      { id: id('ada'), dealershipId: A, firstName: 'Ada', lastName: 'Test' },
      { id: id('cy'), dealershipId: A, firstName: 'Cy', lastName: 'Test' },
    ],
  });
  const at = (days: number) => new Date(Date.now() + days * 24 * 3600_000);
  await prisma.appointment.createMany({
    data: [
      { id: id('a1'), customerId: id('ada'), startsAt: at(3), endsAt: at(3.05) },
      { id: id('a2'), customerId: id('cy'), startsAt: at(4), endsAt: at(4.05) },
    ].map((a) => ({ ...a, dealershipId: A, type: 'SERVICE' as const })),
  });
  await prisma.lead.createMany({
    data: [
      { id: id('l1'), dealershipId: A, customerId: id('ada'), source: 'PHONE' },
      { id: id('l2'), dealershipId: A, customerId: id('cy'), source: 'PHONE' },
    ],
  });
  app = await createTestApp();
  for (const who of ['service', 'agent', 'other'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.auditLog.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('appointment outcomes and customer filters (integration — needs PostgreSQL)', () => {
  it('confirms then completes an appointment, and never reopens it', async () => {
    const path = `/appointments/${id('a1')}/status`;
    expect(
      (await as('service', 'post', path).send({ status: 'CONFIRMED' }).expect(200)).body,
    ).toMatchObject({ status: 'CONFIRMED' });
    await as('service', 'post', path).send({ status: 'COMPLETED' }).expect(200);
    const again = await as('service', 'post', path).send({ status: 'NO_SHOW' }).expect(409);
    expect(again.body.code).toBe('CONFLICT');
    await as('service', 'post', path).send({ status: 'CANCELLED' }).expect(400);
    expect(
      await prisma.auditLog.count({
        where: { dealershipId: A, action: 'appointment.status_changed', entityId: id('a1') },
      }),
    ).toBe(2);
  });

  it('needs appointments:manage, and hides other dealerships', async () => {
    const path = `/appointments/${id('a2')}/status`;
    await as('agent', 'post', path).send({ status: 'CONFIRMED' }).expect(403);
    await as('other', 'post', path).send({ status: 'CONFIRMED' }).expect(404);
  });

  it("lists one customer's leads and appointments", async () => {
    const leads = await as('service', 'get', `/leads?customerId=${id('ada')}`).expect(403);
    expect(leads.body.code).toBe('AUTH_FORBIDDEN');
    const agentLeads = await as('agent', 'get', `/leads?customerId=${id('ada')}`).expect(200);
    expect(agentLeads.body.items.map((l: { id: string }) => l.id)).toEqual([id('l1')]);
    const appointments = await as('service', 'get', `/appointments?customerId=${id('cy')}`).expect(
      200,
    );
    expect(appointments.body.items.map((a: { id: string }) => a.id)).toEqual([id('a2')]);
  });
});
