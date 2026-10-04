import {
  DEFAULT_LOCALE,
  followUpTemplate,
  formatDateTime,
  isLocale,
  renderTemplate,
  REPEATING_TRIGGERS,
} from '@dealership/config';
import type {
  FollowUpTemplates,
  FollowUpTrigger,
  FollowUpVariables,
  Locale,
} from '@dealership/types';
import { addMinutes, max, subDays, subMinutes } from 'date-fns';
import type { FollowUp, PrismaClient } from './generated/prisma/client.js';
import type { NotificationInput } from './notifications.js';

type Db = Pick<
  PrismaClient,
  'followUpRule' | 'followUp' | 'lead' | 'appointment' | 'conversation' | 'customer' | 'dealership'
>;

export interface FollowUpTriggerInput {
  trigger: FollowUpTrigger;
  /** The lead, appointment or conversation followed up on. */
  subjectId: string;
  customerId: string;
  /** What the delay counts from: the event (default now), or the appointment for a reminder. */
  at?: Date;
}

/**
 * Schedules the first attempt of a follow-up when the dealership's rule for that
 * trigger is on (Stage 9.2). A repeated trigger for the same subject is ignored
 * (unique per trigger, subject and attempt), so it is one message, not two.
 */
export async function triggerFollowUp(
  db: Db,
  dealershipId: string,
  input: FollowUpTriggerInput,
  now = new Date(),
): Promise<FollowUp | null> {
  const rule = await db.followUpRule.findUnique({
    where: { dealershipId_trigger: { dealershipId, trigger: input.trigger } },
  });
  if (!rule?.enabled) return null;
  const at = input.at ?? now;
  const due =
    input.trigger === 'APPOINTMENT_REMINDER'
      ? subMinutes(at, rule.delayMinutes)
      : addMinutes(at, rule.delayMinutes);
  return createAttempt(db, {
    dealershipId,
    trigger: input.trigger,
    subjectId: input.subjectId,
    customerId: input.customerId,
    attempt: 1,
    scheduledFor: max([due, now]),
  });
}

/** Inserts an attempt unless it exists (ON CONFLICT DO NOTHING); null when it already did. */
async function createAttempt(
  db: Pick<PrismaClient, 'followUp'>,
  data: Pick<
    FollowUp,
    'dealershipId' | 'trigger' | 'subjectId' | 'customerId' | 'attempt' | 'scheduledFor'
  >,
): Promise<FollowUp | null> {
  const { count } = await db.followUp.createMany({ data, skipDuplicates: true });
  if (!count) return null;
  return db.followUp.findUniqueOrThrow({
    where: {
      dealershipId_trigger_subjectId_attempt: {
        dealershipId: data.dealershipId,
        trigger: data.trigger,
        subjectId: data.subjectId,
        attempt: data.attempt,
      },
    },
  });
}

export interface FollowUpDeps {
  /** Queues the message (consent, quiet hours and rate limits apply when it is sent). */
  enqueueNotification(dealershipId: string, input: NotificationInput): Promise<string>;
  /** The follow-up agent: personalizes the rendered template, or returns it unchanged. */
  draft?(
    dealershipId: string,
    request: { locale: Locale; template: string; details: string[]; dealershipName: string },
  ): Promise<string>;
}

export type FollowUpOutcome =
  { status: 'SENT'; next?: FollowUp } | { status: 'SKIPPED'; reason: string } | { status: 'NOOP' };

/**
 * Runs a due attempt. Rules decide whether it goes out: the rule must still be on,
 * the subject still relevant (no reply, not won or cancelled), and a template must
 * exist in the customer's language. The LLM only words it. A repeating trigger
 * schedules its next attempt until `maxAttempts`.
 */
export async function runFollowUp(
  db: Db,
  deps: FollowUpDeps,
  followUpId: string,
  now = new Date(),
): Promise<FollowUpOutcome> {
  const followUp = await db.followUp.findUnique({ where: { id: followUpId } });
  if (!followUp || followUp.status !== 'SCHEDULED') return { status: 'NOOP' };
  const { dealershipId, trigger } = followUp;
  const rule = await db.followUpRule.findUnique({
    where: { dealershipId_trigger: { dealershipId, trigger } },
  });
  if (!rule?.enabled) return skip(db, followUp, 'RULE_DISABLED');
  const subject = await subjectState(db, followUp, now);
  if (!subject.relevant) return skip(db, followUp, subject.reason);

  const [customer, dealership] = await Promise.all([
    db.customer.findUniqueOrThrow({
      where: { dealershipId_id: { dealershipId, id: followUp.customerId } },
    }),
    db.dealership.findUniqueOrThrow({ where: { id: dealershipId } }),
  ]);
  const locale: Locale = isLocale(customer.preferredLocale)
    ? customer.preferredLocale
    : DEFAULT_LOCALE;
  const template = followUpTemplate(trigger, rule.templates as FollowUpTemplates | null, locale);
  if (!template) return skip(db, followUp, 'UNTRANSLATED_TEMPLATE');

  const variables: FollowUpVariables = {
    firstName: customer.firstName,
    dealershipName: dealership.name,
    vehicle: subject.vehicle ?? (locale === 'fr-CA' ? 'véhicule' : 'vehicle'),
    appointmentTime:
      subject.startsAt && formatDateTime(subject.startsAt, locale, dealership.timeZone),
  };
  const rendered = renderTemplate(template.body, variables);
  const body =
    rule.useAssistant && deps.draft
      ? await deps.draft(dealershipId, {
          locale,
          template: rendered,
          dealershipName: dealership.name,
          details: subject.vehicle ? [`vehicle: ${subject.vehicle}`] : [],
        })
      : rendered;
  const notificationId = await deps.enqueueNotification(dealershipId, {
    customerId: followUp.customerId,
    channel: rule.channel,
    subject: renderTemplate(template.subject, variables),
    body,
    purpose: `follow-up.${trigger}`,
    idempotencyKey: `follow-up:${followUp.id}`,
  });
  await db.followUp.updateMany({
    where: { id: followUp.id, status: 'SCHEDULED' },
    data: { status: 'SENT', notificationId },
  });
  if (!REPEATING_TRIGGERS.has(trigger) || followUp.attempt >= rule.maxAttempts)
    return { status: 'SENT' };
  const next = await createAttempt(db, {
    dealershipId,
    trigger,
    subjectId: followUp.subjectId,
    customerId: followUp.customerId,
    attempt: followUp.attempt + 1,
    scheduledFor: addMinutes(now, rule.delayMinutes),
  });
  return { status: 'SENT', next: next ?? undefined };
}

async function skip(db: Db, followUp: FollowUp, reason: string): Promise<FollowUpOutcome> {
  await db.followUp.updateMany({
    where: { id: followUp.id, status: 'SCHEDULED' },
    data: { status: 'SKIPPED', skipReason: reason },
  });
  return { status: 'SKIPPED', reason };
}

type SubjectState =
  { relevant: true; vehicle?: string; startsAt?: Date } | { relevant: false; reason: string };

const vehicleName = (v: { year: number; make: string; model: string } | null) =>
  v ? `${v.year} ${v.make} ${v.model}` : undefined;
const OPEN_LEAD = new Set(['NEW', 'CONTACTED']);

/** Whether following up still makes sense: the customer hasn't moved on or been helped. */
async function subjectState(db: Db, followUp: FollowUp, now: Date): Promise<SubjectState> {
  const { dealershipId, subjectId } = followUp;
  switch (followUp.trigger) {
    case 'NEW_LEAD':
    case 'QUOTE_REQUESTED': {
      const lead = await db.lead.findFirst({
        where: { id: subjectId, dealershipId },
        include: { vehicle: true },
      });
      if (!lead) return { relevant: false, reason: 'SUBJECT_GONE' };
      if (!OPEN_LEAD.has(lead.status)) return { relevant: false, reason: 'LEAD_PROGRESSED' };
      return { relevant: true, vehicle: vehicleName(lead.vehicle) };
    }
    case 'TEST_DRIVE_COMPLETED': {
      const appointment = await db.appointment.findFirst({
        where: { id: subjectId, dealershipId },
        include: { vehicle: true, lead: true },
      });
      if (!appointment || appointment.status !== 'COMPLETED')
        return { relevant: false, reason: 'SUBJECT_GONE' };
      if (appointment.lead && ['WON', 'LOST'].includes(appointment.lead.status))
        return { relevant: false, reason: 'LEAD_PROGRESSED' };
      return { relevant: true, vehicle: vehicleName(appointment.vehicle) };
    }
    case 'APPOINTMENT_REMINDER': {
      const appointment = await db.appointment.findFirst({
        where: { id: subjectId, dealershipId },
      });
      if (!appointment || !['SCHEDULED', 'CONFIRMED'].includes(appointment.status))
        return { relevant: false, reason: 'APPOINTMENT_CANCELLED' };
      if (appointment.startsAt <= now) return { relevant: false, reason: 'APPOINTMENT_PASSED' };
      return { relevant: true, startsAt: appointment.startsAt };
    }
    case 'NO_RESPONSE': {
      const conversation = await db.conversation.findFirst({
        where: { id: subjectId, dealershipId },
        include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
      if (!conversation || conversation.status !== 'ACTIVE')
        return { relevant: false, reason: 'CONVERSATION_CLOSED' };
      if (conversation.messages[0]?.role !== 'ASSISTANT')
        return { relevant: false, reason: 'CUSTOMER_REPLIED' };
      return { relevant: true };
    }
  }
}

/** How far back a silent conversation still gets a NO_RESPONSE follow-up. */
const SILENCE_LOOKBACK_DAYS = 7;

/**
 * Starts follow-ups no event triggers (run by the `follow-up` and
 * `appointment-reminders` queues): conversations where the assistant spoke last
 * and the customer went quiet, and appointments coming up within the reminder delay.
 */
export async function scanForFollowUps(
  db: Db,
  trigger: 'NO_RESPONSE' | 'APPOINTMENT_REMINDER',
  now = new Date(),
): Promise<FollowUp[]> {
  const rules = await db.followUpRule.findMany({ where: { trigger, enabled: true } });
  const started: FollowUp[] = [];
  for (const rule of rules) {
    const candidates =
      trigger === 'NO_RESPONSE'
        ? await silentConversations(db, rule.dealershipId, rule.delayMinutes, now)
        : await upcomingAppointments(db, rule.dealershipId, rule.delayMinutes, now);
    for (const candidate of candidates) {
      const followUp = await triggerFollowUp(db, rule.dealershipId, { trigger, ...candidate }, now);
      if (followUp) started.push(followUp);
    }
  }
  return started;
}

async function silentConversations(db: Db, dealershipId: string, delay: number, now: Date) {
  const rows = await db.conversation.findMany({
    where: {
      dealershipId,
      status: 'ACTIVE',
      customerId: { not: null },
      lastMessageAt: { lte: subMinutes(now, delay), gte: subDays(now, SILENCE_LOOKBACK_DAYS) },
    },
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  return rows
    .filter((row) => row.messages[0]?.role === 'ASSISTANT')
    .map((row) => ({
      subjectId: row.id,
      customerId: row.customerId!,
      at: row.lastMessageAt ?? now,
    }));
}

async function upcomingAppointments(db: Db, dealershipId: string, delay: number, now: Date) {
  const rows = await db.appointment.findMany({
    where: {
      dealershipId,
      status: { in: ['SCHEDULED', 'CONFIRMED'] },
      startsAt: { gt: now, lte: addMinutes(now, delay) },
    },
    select: { id: true, customerId: true, startsAt: true },
  });
  return rows.map((row) => ({ subjectId: row.id, customerId: row.customerId, at: row.startsAt }));
}

/** Due attempts, for the queue to run (also catches any whose delayed job was lost). */
export function dueFollowUps(db: Pick<PrismaClient, 'followUp'>, now = new Date()) {
  return db.followUp.findMany({
    where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
    select: { id: true },
    take: 500,
  });
}
