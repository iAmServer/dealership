import type { NotificationProvider, SendEmailRequest, SendSMSRequest } from '@dealership/types';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createNotification,
  deliverNotification,
  grantImpliedConsent,
  handleInboundSms,
  setConsent,
} from '../src/notifications.js';
import { createDealership, testClient, withRollback } from './helpers.js';

const prisma = testClient();
afterAll(() => prisma.$disconnect());

// 14:00 in Moncton (UTC−3).
const AFTERNOON = new Date('2026-07-15T17:00:00Z');
type Tx = Parameters<Parameters<typeof withRollback>[1]>[0];

/** Records sends like the integrations' mock (which this package can't import). */
class FakeProvider implements NotificationProvider {
  readonly sent: SendSMSRequest[] = [];
  readonly emails: SendEmailRequest[] = [];
  failWith?: Error;
  async sendEmail(request: SendEmailRequest) {
    this.emails.push(request);
    return { providerMessageId: `email-${this.emails.length}` };
  }
  async sendSMS(request: SendSMSRequest) {
    if (this.failWith) throw this.failWith;
    this.sent.push(request);
    return { providerMessageId: `fake-${this.sent.length}` };
  }
}

async function setup(tx: Tx) {
  const smsNumber = `+1506${Math.floor(1e6 + Math.random() * 8e6)}`;
  const { id: dealershipId } = await createDealership(tx, `notify-${randomUUID()}`);
  await tx.dealership.update({ where: { id: dealershipId }, data: { smsNumber } });
  const customer = await tx.customer.create({
    data: { dealershipId, firstName: 'Léa', lastName: 'Gauvin', phone: '+15065550142' },
  });
  const queue = (key: string) =>
    createNotification(tx, dealershipId, {
      customerId: customer.id,
      channel: 'SMS',
      body: 'Your test drive is confirmed.',
      purpose: 'test',
      idempotencyKey: key,
    });
  return { dealershipId, customer, smsNumber, queue, provider: new FakeProvider() };
}

describe('notifications (integration — needs a migrated database)', () => {
  it('stores one message per idempotency key', async () => {
    await withRollback(prisma, async (tx) => {
      const { queue, dealershipId } = await setup(tx);
      const first = await queue('lead:1:new');
      const again = await queue('lead:1:new');
      expect(first.created).toBe(true);
      expect(again).toEqual({ notification: first.notification, created: false });
      expect(await tx.notification.count({ where: { dealershipId } })).toBe(1);
    });
  });

  it('sends only with consent, and a retried job sends once', async () => {
    await withRollback(prisma, async (tx) => {
      const { queue, provider, dealershipId, customer, smsNumber } = await setup(tx);
      const blocked = (await queue('a')).notification;
      expect(await deliverNotification(tx, provider, blocked.id, AFTERNOON)).toEqual({
        status: 'BLOCKED',
      });
      expect(await tx.notification.findUnique({ where: { id: blocked.id } })).toMatchObject({
        status: 'BLOCKED',
        blockReason: 'NO_CONSENT',
      });

      await grantImpliedConsent(tx, dealershipId, customer.id, 'SMS', 'WEB_CHAT', AFTERNOON);
      const sent = (await queue('b')).notification;
      expect(await deliverNotification(tx, provider, sent.id, AFTERNOON)).toEqual({
        status: 'SENT',
      });
      expect(await deliverNotification(tx, provider, sent.id, AFTERNOON)).toEqual({
        status: 'SKIPPED',
      });
      expect(provider.sent).toEqual([
        expect.objectContaining({ to: '+15065550142', from: smsNumber, idempotencyKey: 'b' }),
      ]);
    });
  });

  it('holds a message queued during quiet hours, and limits messages per day', async () => {
    await withRollback(prisma, async (tx) => {
      const { queue, provider, dealershipId, customer } = await setup(tx);
      await setConsent(tx, dealershipId, customer.id, 'SMS', 'EXPRESS', 'STAFF');
      const late = (await queue('late')).notification;
      // 23:00 local: waits until 9:00 the next morning.
      expect(
        await deliverNotification(tx, provider, late.id, new Date('2026-07-16T02:00:00Z')),
      ).toEqual({ status: 'DEFERRED', until: new Date('2026-07-16T12:00:00Z') });
      expect(provider.sent).toHaveLength(0);

      for (const key of ['1', '2', '3']) {
        const { notification } = await queue(key);
        await deliverNotification(tx, provider, notification.id, AFTERNOON);
      }
      const fourth = (await queue('4')).notification;
      expect(await deliverNotification(tx, provider, fourth.id, AFTERNOON)).toEqual({
        status: 'BLOCKED',
      });
      expect(provider.sent).toHaveLength(3);
    });
  });

  it('a provider failure is rethrown for a retry and leaves the message queued', async () => {
    await withRollback(prisma, async (tx) => {
      const { queue, provider, dealershipId, customer } = await setup(tx);
      await setConsent(tx, dealershipId, customer.id, 'SMS', 'EXPRESS', 'STAFF');
      const { notification } = await queue('x');
      provider.failWith = new Error('carrier down');
      await expect(deliverNotification(tx, provider, notification.id, AFTERNOON)).rejects.toThrow(
        'carrier down',
      );
      expect(await tx.notification.findUnique({ where: { id: notification.id } })).toMatchObject({
        status: 'QUEUED',
        attempts: 1,
      });
    });
  });

  it('STOP or ARRÊT opts the customer out at that dealership only; START opts back in', async () => {
    await withRollback(prisma, async (tx) => {
      const a = await setup(tx);
      const b = await setup(tx);
      for (const d of [a, b])
        await grantImpliedConsent(tx, d.dealershipId, d.customer.id, 'SMS', 'WEB_CHAT', AFTERNOON);

      expect(
        await handleInboundSms(tx, { from: '+1 (506) 555-0142', to: a.smsNumber, body: 'Arrêt' }),
      ).toEqual({ action: 'OPT_OUT', customers: 1 });
      const consent = (dealershipId: string) =>
        tx.customerConsent.findFirstOrThrow({ where: { dealershipId } });
      expect(await consent(a.dealershipId)).toMatchObject({
        status: 'REVOKED',
        source: 'INBOUND_SMS',
      });
      expect((await consent(b.dealershipId)).status).toBe('IMPLIED');
      // An opt-out is never overridden by a later inquiry.
      await grantImpliedConsent(tx, a.dealershipId, a.customer.id, 'SMS', 'WEB_CHAT', AFTERNOON);
      expect((await consent(a.dealershipId)).status).toBe('REVOKED');
      const { notification } = await a.queue('after-stop');
      await deliverNotification(tx, a.provider, notification.id, AFTERNOON);
      expect(a.provider.sent).toHaveLength(0);
      expect(
        await tx.auditLog.count({
          where: { dealershipId: a.dealershipId, action: 'consent.revoked' },
        }),
      ).toBe(1);

      expect(
        await handleInboundSms(tx, { from: '+15065550142', to: a.smsNumber, body: 'START' }),
      ).toEqual({ action: 'OPT_IN', customers: 1 });
      expect((await consent(a.dealershipId)).status).toBe('EXPRESS');
      expect(
        await handleInboundSms(tx, {
          from: '+15065550142',
          to: a.smsNumber,
          body: 'stop by later?',
        }),
      ).toEqual({ action: 'IGNORED', customers: 0 });
    });
  });

  it('sends a message the customer asked for without consent, unless they opted out', async () => {
    await withRollback(prisma, async (tx) => {
      const { dealershipId, customer, provider } = await setup(tx);
      const requested = (key: string) =>
        createNotification(tx, dealershipId, {
          customerId: customer.id,
          channel: 'SMS',
          body: 'Your credit application: https://apply.example/acme',
          purpose: 'credit-check.link',
          idempotencyKey: key,
          requested: true,
        });
      // No consent row, and it's 23:00 local: the customer is waiting for it.
      const night = new Date('2026-07-16T02:00:00Z');
      const first = (await requested('credit-check:1')).notification;
      expect(await deliverNotification(tx, provider, first.id, night)).toEqual({ status: 'SENT' });

      await setConsent(tx, dealershipId, customer.id, 'SMS', 'REVOKED', 'INBOUND_SMS');
      const second = (await requested('credit-check:2')).notification;
      expect(await deliverNotification(tx, provider, second.id, AFTERNOON)).toEqual({
        status: 'BLOCKED',
      });
      expect(await tx.notification.findUnique({ where: { id: second.id } })).toMatchObject({
        blockReason: 'OPTED_OUT',
      });
    });
  });

  it('sends an internal message to the dealership’s own system without customer consent', async () => {
    await withRollback(prisma, async (tx) => {
      const { dealershipId, customer, provider } = await setup(tx);
      const { notification, created } = await createNotification(tx, dealershipId, {
        customerId: customer.id,
        channel: 'EMAIL',
        subject: 'ADF lead',
        body: '<adf/>',
        purpose: 'lead.adf',
        idempotencyKey: 'adf:lead-1:1',
        internal: { to: 'leads@crm.example' },
        attachments: [{ filename: 'lead.xml', contentType: 'application/xml', content: '<adf/>' }],
      });
      expect(created).toBe(true);
      // No consent exists, and it's 23:00 local: an internal message still goes out.
      expect(
        await deliverNotification(tx, provider, notification.id, new Date('2026-07-16T02:00:00Z')),
      ).toEqual({ status: 'SENT' });
      expect(provider.emails).toEqual([
        expect.objectContaining({
          to: 'leads@crm.example',
          subject: 'ADF lead',
          attachments: [expect.objectContaining({ filename: 'lead.xml' })],
        }),
      ]);
    });
  });
});
