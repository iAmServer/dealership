import type { NotificationProvider, SendSMSRequest } from '@dealership/types';
import { addMinutes } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../src/generated/prisma/client.js';
import { afterAll, describe, expect, it } from 'vitest';
import {
  runFollowUp,
  scanForFollowUps,
  triggerFollowUp,
  type FollowUpDeps,
} from '../src/follow-ups.js';
import {
  createNotification,
  deliverNotification,
  grantImpliedConsent,
  setConsent,
} from '../src/notifications.js';
import { createDealership, testClient, withRollback } from './helpers.js';

const prisma = testClient();
afterAll(() => prisma.$disconnect());

type Tx = Parameters<Parameters<typeof withRollback>[1]>[0];
// 14:00 in Moncton (UTC−3): outside quiet hours.
const NOW = new Date('2026-07-15T17:00:00Z');
const later = (minutes: number) => addMinutes(NOW, minutes);

class FakeProvider implements NotificationProvider {
  readonly sent: SendSMSRequest[] = [];
  async sendSMS(request: SendSMSRequest) {
    this.sent.push(request);
    return { providerMessageId: `fake-${this.sent.length}` };
  }
}

/** Queues and immediately delivers, like the API and the worker together. */
function deps(tx: Tx, provider: FakeProvider, at: Date): FollowUpDeps {
  return {
    enqueueNotification: async (dealershipId, input) => {
      const { notification } = await createNotification(tx, dealershipId, input);
      await deliverNotification(tx, provider, notification.id, at);
      return notification.id;
    },
  };
}

async function setup(tx: Tx, locale = 'en') {
  const { id: dealershipId } = await createDealership(tx, `follow-${randomUUID()}`);
  await tx.dealership.update({
    where: { id: dealershipId },
    data: { name: 'Rallye Nissan', smsNumber: `+1555${Math.floor(1e6 + Math.random() * 8e6)}` },
  });
  const customer = await tx.customer.create({
    data: {
      dealershipId,
      firstName: 'Léa',
      lastName: 'Gauvin',
      phone: '+15065550142',
      preferredLocale: locale,
    },
  });
  await grantImpliedConsent(tx, dealershipId, customer.id, 'SMS', 'WEB_CHAT', NOW);
  const lead = await tx.lead.create({
    data: { dealershipId, customerId: customer.id, source: 'WEB_CHAT' },
  });
  const rule = (trigger: 'NEW_LEAD' | 'APPOINTMENT_REMINDER' | 'NO_RESPONSE', data = {}) =>
    tx.followUpRule.create({
      data: { dealershipId, trigger, enabled: true, delayMinutes: 60, maxAttempts: 2, ...data },
    });
  return { dealershipId, customer, lead, rule, provider: new FakeProvider() };
}

describe('follow-ups (integration — needs a migrated database)', () => {
  it('does nothing while the rule is off, and a duplicate trigger is one follow-up', async () => {
    await withRollback(prisma, async (tx) => {
      const { dealershipId, customer, lead, rule } = await setup(tx);
      const trigger = () =>
        triggerFollowUp(
          tx,
          dealershipId,
          { trigger: 'NEW_LEAD', subjectId: lead.id, customerId: customer.id },
          NOW,
        );
      expect(await trigger()).toBeNull();
      await rule('NEW_LEAD');
      const first = await trigger();
      expect(first).toMatchObject({ attempt: 1, scheduledFor: later(60) });
      expect(await trigger()).toBeNull();
      expect(await tx.followUp.count({ where: { dealershipId } })).toBe(1);
    });
  });

  it('sends in the customer’s language, then schedules one more attempt while the lead is open', async () => {
    await withRollback(prisma, async (tx) => {
      const { dealershipId, customer, lead, rule, provider } = await setup(tx, 'fr-CA');
      await rule('NEW_LEAD');
      const first = await triggerFollowUp(
        tx,
        dealershipId,
        { trigger: 'NEW_LEAD', subjectId: lead.id, customerId: customer.id },
        NOW,
      );
      const outcome = await runFollowUp(tx, deps(tx, provider, later(60)), first!.id, later(60));
      expect(outcome).toMatchObject({ status: 'SENT', next: { attempt: 2 } });
      expect(provider.sent[0]!.body).toBe(
        'Bonjour Léa, merci d’avoir communiqué avec Rallye Nissan. Voulez-vous prendre rendez-vous pour une visite ou un essai routier? Répondez ARRÊT pour vous désabonner.',
      );
      // Running it again (a retried job) sends nothing more.
      expect(await runFollowUp(tx, deps(tx, provider, later(60)), first!.id)).toEqual({
        status: 'NOOP',
      });

      // Staff qualified the lead meanwhile: the second attempt is skipped; no third is planned.
      await tx.lead.update({ where: { id: lead.id }, data: { status: 'QUALIFIED' } });
      const second = outcome.status === 'SENT' ? outcome.next! : null;
      expect(await runFollowUp(tx, deps(tx, provider, later(120)), second!.id, later(120))).toEqual(
        { status: 'SKIPPED', reason: 'LEAD_PROGRESSED' },
      );
      expect(provider.sent).toHaveLength(1);
    });
  });

  it('an opted-out customer gets nothing, and an untranslated template blocks the send', async () => {
    await withRollback(prisma, async (tx) => {
      const { dealershipId, customer, lead, rule, provider } = await setup(tx, 'fr-CA');
      await rule('NEW_LEAD', {
        maxAttempts: 1,
        templates: { en: { subject: 'Hi', body: 'Hi {firstName}! Reply STOP to opt out.' } },
      });
      const run = async () => {
        const followUp = await triggerFollowUp(
          tx,
          dealershipId,
          { trigger: 'NEW_LEAD', subjectId: lead.id, customerId: customer.id },
          NOW,
        );
        return runFollowUp(tx, deps(tx, provider, later(60)), followUp!.id, later(60));
      };
      expect(await run()).toEqual({ status: 'SKIPPED', reason: 'UNTRANSLATED_TEMPLATE' });

      await tx.followUp.deleteMany({ where: { dealershipId } });
      // Back to the default templates, which exist in both languages.
      await tx.followUpRule.updateMany({
        where: { dealershipId },
        data: { templates: Prisma.DbNull },
      });
      await setConsent(tx, dealershipId, customer.id, 'SMS', 'REVOKED', 'INBOUND_SMS');
      expect(await run()).toMatchObject({ status: 'SENT' });
      expect(provider.sent).toHaveLength(0);
      expect(await tx.notification.findFirst({ where: { dealershipId } })).toMatchObject({
        status: 'BLOCKED',
        blockReason: 'OPTED_OUT',
      });
    });
  });

  it('reminds of upcoming appointments once, and follows up silent conversations', async () => {
    await withRollback(prisma, async (tx) => {
      const { dealershipId, customer, rule, provider } = await setup(tx);
      await rule('APPOINTMENT_REMINDER', { delayMinutes: 24 * 60, maxAttempts: 1 });
      await rule('NO_RESPONSE', { delayMinutes: 60, maxAttempts: 1 });
      const appointment = await tx.appointment.create({
        data: {
          dealershipId,
          customerId: customer.id,
          type: 'SERVICE',
          startsAt: later(20 * 60),
          endsAt: later(21 * 60),
        },
      });
      const conversation = await tx.conversation.create({
        data: {
          dealershipId,
          customerId: customer.id,
          channel: 'WEB_CHAT',
          lastMessageAt: later(-90),
        },
      });
      await tx.message.create({
        data: {
          dealershipId,
          conversationId: conversation.id,
          role: 'USER',
          content: 'Hi',
          createdAt: later(-91),
        },
      });
      await tx.message.create({
        data: {
          dealershipId,
          conversationId: conversation.id,
          role: 'ASSISTANT',
          content: 'Hello!',
          createdAt: later(-90),
        },
      });

      const reminders = await scanForFollowUps(tx, 'APPOINTMENT_REMINDER', NOW);
      expect(reminders).toEqual([
        expect.objectContaining({ subjectId: appointment.id, scheduledFor: NOW }),
      ]);
      expect(await scanForFollowUps(tx, 'APPOINTMENT_REMINDER', NOW)).toEqual([]);
      const silent = await scanForFollowUps(tx, 'NO_RESPONSE', NOW);
      expect(silent).toEqual([expect.objectContaining({ subjectId: conversation.id })]);

      await runFollowUp(tx, deps(tx, provider, NOW), reminders[0]!.id, NOW);
      expect(provider.sent[0]!.body).toContain('July 16 at 10:00 AM');
      // The customer answered before the follow-up ran: it's skipped.
      await tx.message.create({
        data: {
          dealershipId,
          conversationId: conversation.id,
          role: 'USER',
          content: 'Thanks',
          createdAt: NOW,
        },
      });
      expect(await runFollowUp(tx, deps(tx, provider, NOW), silent[0]!.id, NOW)).toEqual({
        status: 'SKIPPED',
        reason: 'CUSTOMER_REPLIED',
      });
    });
  }, 15_000);
});
