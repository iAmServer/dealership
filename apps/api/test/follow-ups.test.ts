import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { addDays } from 'date-fns';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SalesToolsService } from '../src/ai/sales-tools.service.js';
import { FOLLOW_UP_QUEUE } from '../src/follow-ups/follow-ups.tokens.js';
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
const A = `test-follow-a-${runId}`;
const B = `test-follow-b-${runId}`;
const email = (who: string) => `${who}-${runId}@follow-test.example.com`;

let app: INestApplication;
const tokens = new Map<string, string>();
const as = (who: string) => ({ Authorization: `Bearer ${tokens.get(who)}` });
const http = () => request(app.getHttpServer());
let customerId: string;

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  ({ id: customerId } = await prisma.customer.create({
    data: { dealershipId: A, firstName: 'Noé', lastName: 'Arsenault', phone: '+15065550133' },
  }));
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('manager'), role: 'SALES_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  app = await createTestApp();
  for (const who of ['admin', 'manager', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app
    .get<Queue>(FOLLOW_UP_QUEUE)
    .obliterate({ force: true })
    .catch(() => undefined);
  await app?.close();
  await prisma.followUp.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('follow-up rules (integration — needs PostgreSQL and Redis)', () => {
  it('lists every trigger, off by default, with templates in both languages', async () => {
    const { body } = await http().get('/follow-ups/rules').set(as('admin')).expect(200);
    expect(body.map((r: { trigger: string }) => r.trigger)).toEqual([
      'NEW_LEAD',
      'TEST_DRIVE_COMPLETED',
      'QUOTE_REQUESTED',
      'NO_RESPONSE',
      'APPOINTMENT_REMINDER',
    ]);
    expect(body[0]).toMatchObject({ enabled: false, delayMinutes: 60, templates: null });
    expect(Object.keys(body[0].defaults)).toEqual(['en', 'fr-CA']);
    await http().get('/follow-ups/rules').set(as('manager')).expect(403);
  });

  it('turns a rule on with custom templates, refusing unknown placeholders', async () => {
    const path = '/follow-ups/rules/NEW_LEAD';
    const bad = await http()
      .put(path)
      .set(as('admin'))
      .send({ templates: { en: { subject: 'Hi', body: 'Only {price} today' } } })
      .expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    const { body } = await http()
      .put(path)
      .set(as('admin'))
      .send({
        enabled: true,
        delayMinutes: 0,
        templates: {
          en: { subject: 'Hi', body: 'Hi {firstName}! Reply STOP to opt out.' },
          'fr-CA': { subject: 'Bonjour', body: 'Bonjour {firstName}! Répondez ARRÊT.' },
        },
      })
      .expect(200);
    expect(body[0]).toMatchObject({ enabled: true, delayMinutes: 0, maxAttempts: 2 });
    expect(
      await prisma.auditLog.count({
        where: { dealershipId: A, action: 'follow_up_rule.updated', entityId: 'NEW_LEAD' },
      }),
    ).toBe(1);
    // Another dealership's rules are its own.
    const other = await http().get('/follow-ups/rules').set(as('admin-b')).expect(200);
    expect(other.body[0].enabled).toBe(false);
    await http()
      .put('/follow-ups/rules/BIRTHDAY')
      .set(as('admin'))
      .send({ enabled: true })
      .expect(400);
  });

  it('a new lead schedules one follow-up and queues it', async () => {
    const { body: lead } = await http()
      .post('/leads')
      .set(as('admin'))
      .send({ customerId, source: 'PHONE' })
      .expect(201);
    const followUps = await prisma.followUp.findMany({ where: { dealershipId: A } });
    expect(followUps).toEqual([
      expect.objectContaining({ trigger: 'NEW_LEAD', subjectId: lead.id, attempt: 1 }),
    ]);
    const job = await app.get<Queue>(FOLLOW_UP_QUEUE).getJob(followUps[0]!.id);
    expect(job?.data).toEqual({ followUpId: followUps[0]!.id });
  });

  it('the assistant records implied consent and a quote request', async () => {
    await http()
      .put('/follow-ups/rules/QUOTE_REQUESTED')
      .set(as('admin'))
      .send({ enabled: true })
      .expect(200);
    const sales = app.get(SalesToolsService);
    const captured = await sales.capture(
      { dealershipId: A, conversationId: `conv-${runId}`, locale: 'fr-CA' },
      {
        firstName: 'Inès',
        lastName: 'Thériault',
        phone: '+15065550134',
        email: `ines-${runId}@example.com`,
        wantsQuote: true,
      },
    );
    const consents = await prisma.customerConsent.findMany({
      where: { dealershipId: A, customerId: captured.customerId },
      orderBy: { channel: 'asc' },
    });
    expect(consents).toEqual([
      expect.objectContaining({ channel: 'SMS', status: 'IMPLIED', source: 'WEB_CHAT' }),
      expect.objectContaining({ channel: 'EMAIL', status: 'IMPLIED' }),
    ]);
    expect(consents[0]!.expiresAt! > addDays(new Date(), 170)).toBe(true);
    expect(
      await prisma.followUp.findFirst({
        where: { dealershipId: A, trigger: 'QUOTE_REQUESTED', subjectId: captured.leadId },
      }),
    ).not.toBeNull();
  });

  it('lists recent messages for admins', async () => {
    await prisma.notification.create({
      data: {
        dealershipId: A,
        customerId,
        channel: 'SMS',
        to: '+15065550133',
        body: 'Hi',
        purpose: 'follow-up.NEW_LEAD',
        idempotencyKey: `manual-${runId}`,
        status: 'BLOCKED',
        blockReason: 'NO_CONSENT',
      },
    });
    const { body } = await http().get('/notifications').set(as('admin')).expect(200);
    expect(body).toContainEqual(
      expect.objectContaining({
        purpose: 'follow-up.NEW_LEAD',
        status: 'BLOCKED',
        blockReason: 'NO_CONSENT',
        customerName: 'Noé Arsenault',
      }),
    );
    expect((await http().get('/notifications').set(as('admin-b')).expect(200)).body).toEqual([]);
  });
});
