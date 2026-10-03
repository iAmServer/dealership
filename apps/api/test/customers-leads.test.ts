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
const A = `test-crm-a-${runId}`;
const B = `test-crm-b-${runId}`;
const email = (who: string) => `${who}-${runId}@crm-test.example.com`;
const id = (name: string) => `${name}-${runId}`;
const users: Record<string, string> = {};

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'post' | 'patch', path: string, who: string) =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  const roles = {
    manager: 'SALES_MANAGER',
    agent: 'SALES_AGENT',
    colleague: 'SALES_AGENT',
    finance: 'FINANCE_USER',
  } as const;
  for (const [who, role] of Object.entries(roles)) {
    users[who] = await createUser(prisma, { email: email(who), role, dealershipId: A });
  }
  await prisma.customer.createMany({
    data: [
      {
        id: id('ada'),
        dealershipId: A,
        firstName: 'Ada',
        lastName: 'Test',
        email: email('ada'),
        phone: '+15065550171',
      },
      { id: id('bob'), dealershipId: B, firstName: 'Bob', lastName: 'Other' },
    ],
  });
  await prisma.vehicle.create({
    data: {
      id: id('b-car'),
      dealershipId: B,
      vin: id('VINB'),
      year: 2026,
      make: 'Nissan',
      model: 'Rogue',
      condition: 'NEW',
    },
  });
  await prisma.lead.create({
    data: { id: id('b-lead'), dealershipId: B, customerId: id('bob'), source: 'PHONE' },
  });

  app = await createTestApp();
  for (const who of Object.keys(roles)) tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('customers (integration — needs PostgreSQL)', () => {
  it('looks customers up by email in any case, or by phone in any format', async () => {
    expect(
      (await call('get', `/customers/lookup?email=${email('ADA')}`, 'agent').expect(200)).body.id,
    ).toBe(id('ada'));
    expect(
      (await call('get', '/customers/lookup?phone=(506)%20555-0171', 'agent').expect(200)).body.id,
    ).toBe(id('ada'));
    await call('get', '/customers/lookup?phone=5065550000', 'agent').expect(404);
    await call('get', '/customers/lookup', 'agent').expect(400);
  });

  it('creates customers with normalized contact details', async () => {
    const { body } = await call('post', '/customers', 'manager')
      .send({
        firstName: 'Chloé',
        lastName: 'Test',
        email: ` ${email('Chloe')} `,
        phone: '506-555-0172',
        preferredLocale: 'fr-CA',
      })
      .expect(201);
    expect(body).toMatchObject({
      dealershipId: A,
      email: email('chloe'),
      phone: '+15065550172',
      preferredLocale: 'fr-CA',
    });
  });

  it('refuses duplicates by email or phone and names the existing customer', async () => {
    const byEmail = await call('post', '/customers', 'manager')
      .send({ firstName: 'X', lastName: 'Y', email: email('ada') })
      .expect(409);
    expect(byEmail.body).toMatchObject({
      code: 'CONFLICT',
      details: { existingCustomerId: id('ada') },
    });
    await call('post', '/customers', 'manager')
      .send({ firstName: 'X', lastName: 'Y', phone: '5065550171' })
      .expect(409);
    await call('post', '/customers', 'manager')
      .send({ firstName: 'X', lastName: 'Y', phone: '12345' })
      .expect(400);
  });

  it('updates customers, keeping the duplicate rule', async () => {
    const { body } = await call('patch', `/customers/${id('ada')}`, 'manager')
      .send({ preferredLocale: 'fr-CA', phone: null })
      .expect(200);
    expect(body).toMatchObject({ preferredLocale: 'fr-CA' });
    expect(body.phone).toBeUndefined();
    await call('patch', `/customers/${id('ada')}`, 'manager')
      .send({ email: email('chloe') })
      .expect(409);
    await call('patch', `/customers/${id('bob')}`, 'manager')
      .send({ firstName: 'Nope' })
      .expect(404);
  });

  it('needs customers:manage, and audits changes', async () => {
    await call('post', '/customers', 'agent').send({ firstName: 'X', lastName: 'Y' }).expect(403);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'customer.updated', entityId: id('ada') },
    });
    expect(audit).toMatchObject({
      actorUserId: users.manager,
      dealershipId: A,
      entityType: 'Customer',
    });
    expect(audit?.changes).toMatchObject({ preferredLocale: 'fr-CA' });
  });
});

describe('lead lifecycle (integration — needs PostgreSQL)', () => {
  let leadId = '';

  it('lets an agent create a lead assigned to themselves, with history', async () => {
    const { body } = await call('post', '/leads', 'agent')
      .send({ customerId: id('ada'), source: 'WEB_CHAT', assignedUserId: users.agent })
      .expect(201);
    leadId = body.id;
    expect(body).toMatchObject({ status: 'NEW', assignedUser: { id: users.agent } });
    const history = (await call('get', `/leads/${leadId}/activity`, 'agent').expect(200)).body;
    expect(history.map((entry: { type: string }) => entry.type).sort()).toEqual([
      'ASSIGNED',
      'CREATED',
    ]);
  });

  it('only lets managers assign leads to someone else, and only to active sales staff', async () => {
    await call('patch', `/leads/${leadId}`, 'colleague')
      .send({ assignedUserId: users.colleague })
      .expect(403);
    await call('post', '/leads', 'agent')
      .send({ customerId: id('ada'), source: 'PHONE', assignedUserId: users.colleague })
      .expect(403);
    const notSales = await call('patch', `/leads/${leadId}`, 'manager')
      .send({ assignedUserId: users.finance })
      .expect(400);
    expect(notSales.body.code).toBe('VALIDATION_FAILED');
    const { body } = await call('patch', `/leads/${leadId}`, 'manager')
      .send({ assignedUserId: users.colleague })
      .expect(200);
    expect(body.assignedUser.id).toBe(users.colleague);
  });

  it('enforces the status lifecycle', async () => {
    const skip = await call('patch', `/leads/${leadId}`, 'manager')
      .send({ status: 'WON' })
      .expect(409);
    expect(skip.body.code).toBe('LEAD_INVALID_TRANSITION');
    for (const status of ['CONTACTED', 'QUALIFIED', 'WON']) {
      await call('patch', `/leads/${leadId}`, 'manager').send({ status }).expect(200);
    }
    await call('patch', `/leads/${leadId}`, 'manager').send({ status: 'LOST' }).expect(409);
  });

  it('records notes and every change, newest first, with who made it', async () => {
    const { body: note } = await call('post', `/leads/${leadId}/notes`, 'colleague')
      .send({ note: 'Asked about winter tires' })
      .expect(201);
    expect(note).toMatchObject({
      type: 'NOTE_ADDED',
      note: 'Asked about winter tires',
      actor: { id: users.colleague },
    });
    const history = (await call('get', `/leads/${leadId}/activity`, 'manager').expect(200)).body;
    expect(history[0].type).toBe('NOTE_ADDED');
    expect(
      history
        .filter((e: { type: string }) => e.type === 'STATUS_CHANGED')
        .map((e: { toValue: string }) => e.toValue),
    ).toEqual(['WON', 'QUALIFIED', 'CONTACTED']);
    expect(
      await prisma.auditLog.count({ where: { action: 'lead.updated', entityId: leadId } }),
    ).toBeGreaterThanOrEqual(4);
  });

  it('keeps other dealerships’ leads, customers and vehicles out of reach', async () => {
    await call('get', `/leads/${id('b-lead')}/activity`, 'manager').expect(404);
    await call('patch', `/leads/${id('b-lead')}`, 'manager')
      .send({ status: 'CONTACTED' })
      .expect(404);
    await call('post', `/leads/${id('b-lead')}/notes`, 'manager')
      .send({ note: 'x' })
      .expect(404);
    await call('post', '/leads', 'manager')
      .send({ customerId: id('bob'), source: 'PHONE' })
      .expect(404);
    await call('post', '/leads', 'manager')
      .send({ customerId: id('ada'), source: 'PHONE', vehicleId: id('b-car') })
      .expect(404);
  });

  it('is read-only for finance users', async () => {
    await call('get', `/leads/${leadId}/activity`, 'finance').expect(200);
    await call('post', `/leads/${leadId}/notes`, 'finance').send({ note: 'x' }).expect(403);
  });
});
