import { decideDelivery, impliedConsentExpiry, inboundKeyword } from '@dealership/config';
import type {
  ConsentSource,
  DeliveryDecision,
  NotificationChannel,
  NotificationProvider,
  SendEmailRequest,
} from '@dealership/types';
import { isAfter, subDays } from 'date-fns';
import type { Notification, PrismaClient } from './generated/prisma/client.js';

type Db = Pick<
  PrismaClient,
  'notification' | 'customerConsent' | 'customer' | 'dealership' | 'auditLog'
>;

export interface NotificationInput {
  /** The customer it's for (or about, for an internal message). */
  customerId?: string;
  channel: NotificationChannel;
  body: string;
  subject?: string;
  /** e.g. `follow-up.new-lead`. */
  purpose: string;
  /** The same key never produces a second message (e.g. `lead:<id>:new-lead:1`). */
  idempotencyKey: string;
  /**
   * To the dealership's own systems at `to` (e.g. an ADF/XML lead to its CRM): no
   * customer consent, quiet hours or limits apply (Stage 11.6).
   */
  internal?: { to: string };
  /**
   * The customer asked for it in the conversation (e.g. their credit application
   * link): only an opt-out stops it (Stage 5.3).
   */
  requested?: boolean;
  attachments?: { filename: string; contentType: string; content: string }[];
}

/**
 * Stores a message to send, once per idempotency key (Stage 9.1). Returns the
 * existing one for a repeated key, with `created: false`, so callers queue it once.
 */
export async function createNotification(
  db: Db,
  dealershipId: string,
  input: NotificationInput,
): Promise<{ notification: Notification; created: boolean }> {
  const existing = await db.notification.findUnique({
    where: { dealershipId_idempotencyKey: { dealershipId, idempotencyKey: input.idempotencyKey } },
  });
  if (existing) return { notification: existing, created: false };
  const { internal, attachments, ...fields } = input;
  const to = internal ? internal.to : await customerAddress(db, dealershipId, input);
  try {
    const notification = await db.notification.create({
      data: {
        dealershipId,
        ...fields,
        internal: !!internal,
        ...(attachments && { attachments }),
        to: to ?? '',
        // Nowhere to send it: kept, so the attempt is visible, but never queued.
        ...(!to && { status: 'BLOCKED', blockReason: 'NO_ADDRESS' }),
      },
    });
    return { notification, created: !!to };
  } catch (error) {
    // A concurrent trigger with the same key won the race.
    if ((error as { code?: string }).code !== 'P2002') throw error;
    const notification = await db.notification.findUniqueOrThrow({
      where: {
        dealershipId_idempotencyKey: { dealershipId, idempotencyKey: input.idempotencyKey },
      },
    });
    return { notification, created: false };
  }
}

async function customerAddress(db: Db, dealershipId: string, input: NotificationInput) {
  if (!input.customerId) return null;
  const customer = await db.customer.findUniqueOrThrow({
    where: { dealershipId_id: { dealershipId, id: input.customerId } },
  });
  return input.channel === 'SMS' ? customer.phone : customer.email;
}

export type DeliveryOutcome =
  { status: 'SENT' | 'BLOCKED' | 'SKIPPED' } | { status: 'DEFERRED'; until: Date };

/**
 * Sends one queued message if the policy allows it (consent, rate limit, quiet
 * hours). A provider error is rethrown so the queue retries it; anything else is
 * settled here. Already settled messages are skipped, so a retried job sends once.
 */
export async function deliverNotification(
  db: Db,
  provider: NotificationProvider,
  notificationId: string,
  now = new Date(),
): Promise<DeliveryOutcome> {
  const notification = await db.notification.findUnique({ where: { id: notificationId } });
  if (!notification || notification.status !== 'QUEUED') return { status: 'SKIPPED' };
  const { dealershipId, customerId, channel } = notification;
  const [dealership, consent, sentLastDay] = await Promise.all([
    db.dealership.findUniqueOrThrow({ where: { id: dealershipId } }),
    customerId
      ? db.customerConsent.findUnique({
          where: { dealershipId_customerId_channel: { dealershipId, customerId, channel } },
        })
      : null,
    db.notification.count({
      where: {
        dealershipId,
        customerId,
        channel,
        internal: false,
        status: 'SENT',
        sentAt: { gt: subDays(now, 1) },
      },
    }),
  ]);
  const decision: DeliveryDecision = notification.internal
    ? { action: 'SEND' }
    : decideDelivery({
        channel,
        consent,
        now,
        timeZone: dealership.timeZone,
        sentLastDay,
        requested: notification.requested,
      });
  if (decision.action === 'BLOCK') {
    await settle(db, notificationId, { status: 'BLOCKED', blockReason: decision.reason });
    return { status: 'BLOCKED' };
  }
  if (decision.action === 'DEFER') {
    await db.notification.update({
      where: { id: notificationId },
      data: { scheduledFor: decision.until },
    });
    return { status: 'DEFERRED', until: decision.until };
  }
  await db.notification.update({
    where: { id: notificationId },
    data: { attempts: { increment: 1 } },
  });
  const { providerMessageId } = await send(provider, notification, dealership);
  await settle(db, notificationId, { status: 'SENT', providerMessageId, sentAt: now });
  return { status: 'SENT' };
}

async function send(
  provider: NotificationProvider,
  notification: Notification,
  dealership: { smsNumber: string | null; email: string | null },
) {
  const { to, body, idempotencyKey } = notification;
  if (notification.channel === 'SMS') {
    if (!dealership.smsNumber) throw new Error('The dealership has no SMS number');
    return provider.sendSMS({ to, from: dealership.smsNumber, body, idempotencyKey });
  }
  if (!provider.sendEmail) throw new Error('Email is not configured');
  return provider.sendEmail({
    to,
    from: dealership.email ?? undefined,
    subject: notification.subject ?? '',
    body,
    attachments: (notification.attachments as SendEmailRequest['attachments']) ?? undefined,
    idempotencyKey,
  });
}

/** Only a still-queued message changes, so a late retry can't overwrite a final state. */
async function settle(
  db: Db,
  id: string,
  data: Parameters<Db['notification']['update']>[0]['data'],
) {
  await db.notification.updateMany({ where: { id, status: 'QUEUED' }, data });
}

/** After the last retry: the provider kept failing. */
export async function failNotification(db: Db, notificationId: string, error: string) {
  await settle(db, notificationId, { status: 'FAILED', error: error.slice(0, 1000) });
}

/** Records express consent or an opt-out (staff, or an inbound START/STOP). */
export async function setConsent(
  db: Db,
  dealershipId: string,
  customerId: string,
  channel: NotificationChannel,
  status: 'EXPRESS' | 'REVOKED',
  source: ConsentSource,
) {
  return db.customerConsent.upsert({
    where: { dealershipId_customerId_channel: { dealershipId, customerId, channel } },
    create: { dealershipId, customerId, channel, status, source },
    update: { status, source, expiresAt: null },
  });
}

/**
 * An inquiry (a lead from the chat) implies consent for 6 months (CASL). It never
 * overrides an opt-out or express consent, and only extends an implied one.
 */
export async function grantImpliedConsent(
  db: Db,
  dealershipId: string,
  customerId: string,
  channel: NotificationChannel,
  source: ConsentSource,
  now = new Date(),
) {
  const where = { dealershipId_customerId_channel: { dealershipId, customerId, channel } };
  const current = await db.customerConsent.findUnique({ where });
  const expiresAt = impliedConsentExpiry(now);
  if (current && current.status !== 'IMPLIED') return current;
  if (current?.expiresAt && isAfter(current.expiresAt, expiresAt)) return current;
  return db.customerConsent.upsert({
    where,
    create: { dealershipId, customerId, channel, status: 'IMPLIED', source, expiresAt },
    update: { source, expiresAt },
  });
}

const digits = (phone: string) => phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

/**
 * A reply to a dealership's SMS number (Stage 9.1): STOP/ARRÊT revokes SMS consent
 * for every customer with that phone at that dealership; START restores it. Other
 * messages are ignored here. Each change is audited.
 */
export async function handleInboundSms(
  db: Db,
  message: { from: string; to: string; body: string },
): Promise<{ action: 'OPT_OUT' | 'OPT_IN' | 'IGNORED'; customers: number }> {
  const keyword = inboundKeyword(message.body);
  const dealership = await db.dealership.findUnique({ where: { smsNumber: message.to } });
  if (!keyword || !dealership) return { action: 'IGNORED', customers: 0 };
  const phone = digits(message.from);
  const candidates = await db.customer.findMany({
    where: { dealershipId: dealership.id, phone: { endsWith: phone.slice(-4) } },
    select: { id: true, phone: true },
  });
  const customers = candidates.filter((c) => c.phone && digits(c.phone) === phone);
  const status = keyword === 'OPT_OUT' ? 'REVOKED' : 'EXPRESS';
  for (const customer of customers) {
    await setConsent(db, dealership.id, customer.id, 'SMS', status, 'INBOUND_SMS');
    await db.auditLog.create({
      data: {
        dealershipId: dealership.id,
        actorType: 'SYSTEM',
        action: keyword === 'OPT_OUT' ? 'consent.revoked' : 'consent.granted',
        entityType: 'CustomerConsent',
        entityId: customer.id,
        changes: { channel: 'SMS', source: 'INBOUND_SMS' },
      },
    });
  }
  return { action: keyword, customers: customers.length };
}
