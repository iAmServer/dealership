import { apiEnvSchema, parseEnv } from '@dealership/config/node';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/api-env.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { NOTIFICATIONS_QUEUE } from '../src/notifications/notifications.tokens.js';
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
const A = `test-notify-a-${runId}`;
const B = `test-notify-b-${runId}`;
const email = (who: string) => `${who}-${runId}@notify-test.example.com`;
const SECRET = `inbound-secret-${runId}`;
const SMS_NUMBER = `+1555${runId.replace(/\D/g, '').slice(-7).padStart(7, '0')}`;
const PHONE = '+15065550177';

let app: INestApplication;
let customerId: string;
const tokens = new Map<string, string>();
const http = () => request(app.getHttpServer());
const as = (who: string) => ({ Authorization: `Bearer ${tokens.get(who)}` });

async function startApp(env: Record<string, string>) {
  return createTestApp((builder) =>
    builder.overrideProvider(API_ENV).useValue(parseEnv(apiEnvSchema, { ...process.env, ...env })),
  );
}

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.dealership.update({ where: { id: A }, data: { smsNumber: SMS_NUMBER } });
  ({ id: customerId } = await prisma.customer.create({
    data: { dealershipId: A, firstName: 'Zoé', lastName: 'Cormier', phone: PHONE },
  }));
  await createUser(prisma, { email: email('manager'), role: 'SERVICE_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('finance'), role: 'FINANCE_USER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  app = await startApp({ INBOUND_SMS_SECRET: SECRET, TWILIO_AUTH_TOKEN: '', PUBLIC_API_URL: '' });
  for (const who of ['manager', 'finance', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app
    .get<Queue>(NOTIFICATIONS_QUEUE)
    .obliterate({ force: true })
    .catch(() => undefined);
  await app?.close();
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('consent and notifications (integration — needs PostgreSQL and Redis)', () => {
  it('shows no consent until staff record it, with an audit entry', async () => {
    const path = `/customers/${customerId}/consent`;
    expect((await http().get(path).set(as('finance')).expect(200)).body).toEqual([
      { channel: 'SMS', status: 'NONE' },
      { channel: 'EMAIL', status: 'NONE' },
    ]);
    await http().put(`${path}/SMS`).set(as('finance')).send({ status: 'EXPRESS' }).expect(403);
    const saved = await http()
      .put(`${path}/SMS`)
      .set(as('manager'))
      .send({ status: 'EXPRESS' })
      .expect(200);
    expect(saved.body[0]).toMatchObject({ channel: 'SMS', status: 'EXPRESS', source: 'STAFF' });
    await http().put(`${path}/FAX`).set(as('manager')).send({ status: 'EXPRESS' }).expect(400);
    expect(
      await prisma.auditLog.count({ where: { dealershipId: A, action: 'consent.updated' } }),
    ).toBe(1);
    // Another dealership's customer doesn't exist for B.
    await http().get(path).set(as('admin-b')).expect(404);
    await http().put(`${path}/SMS`).set(as('admin-b')).send({ status: 'REVOKED' }).expect(404);
  });

  it('queues a message once per idempotency key', async () => {
    const notifications = app.get(NotificationsService);
    const input = {
      customerId,
      channel: 'SMS' as const,
      body: 'Your appointment is tomorrow at 10:00.',
      purpose: 'appointment.reminder',
      idempotencyKey: `appt-${runId}:reminder`,
    };
    const first = await notifications.enqueue(A, input);
    expect(await notifications.enqueue(A, input)).toBe(first);
    const queue = app.get<Queue>(NOTIFICATIONS_QUEUE);
    expect((await queue.getJob(first))?.data).toEqual({ notificationId: first });
    expect(await prisma.notification.count({ where: { dealershipId: A } })).toBe(1);
  });

  it('opts the sender out on STOP/ARRÊT, only with the inbound secret', async () => {
    const inbound = (body: Record<string, string>, secret?: string) => {
      const call = http().post('/notifications/inbound/sms').type('form').send(body);
      return secret ? call.set('X-Inbound-Secret', secret) : call;
    };
    const stop = { From: PHONE, To: SMS_NUMBER, Body: 'ARRÊT' };
    await inbound(stop).expect(403);
    await inbound(stop, 'wrong-secret').expect(403);
    const response = await inbound(stop, SECRET).expect(200);
    expect(response.text).toBe('<Response/>');
    expect(
      await prisma.customerConsent.findFirstOrThrow({ where: { dealershipId: A, customerId } }),
    ).toMatchObject({ channel: 'SMS', status: 'REVOKED', source: 'INBOUND_SMS' });
  });
});

describe('inbound SMS from Twilio (integration)', () => {
  it('accepts only a valid Twilio signature, and is off when nothing is configured', async () => {
    const twilio = await startApp({
      TWILIO_AUTH_TOKEN: 'twilio-token',
      PUBLIC_API_URL: 'https://api.example.com',
      INBOUND_SMS_SECRET: '',
    });
    const off = await startApp({
      TWILIO_AUTH_TOKEN: '',
      PUBLIC_API_URL: '',
      INBOUND_SMS_SECRET: '',
    });
    try {
      const params = { Body: 'START', From: PHONE, To: SMS_NUMBER };
      const signature = createHmac('sha1', 'twilio-token')
        .update(
          `https://api.example.com/notifications/inbound/sms` +
            `Body${params.Body}From${params.From}To${params.To}`,
        )
        .digest('base64');
      const post = (target: INestApplication) =>
        request(target.getHttpServer())
          .post('/notifications/inbound/sms')
          .type('form')
          .send(params);
      await post(twilio).set('X-Twilio-Signature', 'bm90LXZhbGlk').expect(403);
      await post(twilio).set('X-Twilio-Signature', signature).expect(200);
      expect(
        (await prisma.customerConsent.findFirstOrThrow({ where: { dealershipId: A, customerId } }))
          .status,
      ).toBe('EXPRESS');
      await post(off).set('X-Inbound-Secret', SECRET).expect(404);
    } finally {
      await twilio.close();
      await off.close();
    }
  });
});
