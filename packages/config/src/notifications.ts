import { TZDate } from '@date-fns/tz';
import { addMonths, isAfter } from 'date-fns';
import type { ConsentStatus, DeliveryDecision, NotificationChannel } from '@dealership/types';
import { addDays, localDate, zonedTime } from './time-zone.js';

/** Local hours when no SMS goes out (21:00–09:00); a message queued then waits until morning. */
export const QUIET_HOURS = { start: 21 * 60, end: 9 * 60 } as const;

/** At most this many messages to one customer on one channel per rolling day. */
export const NOTIFICATIONS_PER_CUSTOMER_PER_DAY = 3;

/** CASL: an inquiry implies consent to be contacted for 6 months. */
export const IMPLIED_CONSENT_MONTHS = 6;

export const impliedConsentExpiry = (from: Date): Date => addMonths(from, IMPLIED_CONSENT_MONTHS);

/** Single-word replies carriers and CASL expect us to honour, in English and French. */
const OPT_OUT = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'ARRET']);
const OPT_IN = new Set(['START', 'UNSTOP']);

/** STOP/ARRÊT (any case, accents or trailing punctuation) opts out; START opts back in. */
export function inboundKeyword(body: string): 'OPT_OUT' | 'OPT_IN' | undefined {
  const word = body
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{L}]/gu, '')
    .toUpperCase();
  if (OPT_OUT.has(word)) return 'OPT_OUT';
  if (OPT_IN.has(word)) return 'OPT_IN';
  return undefined;
}

/** When quiet hours end if `now` falls inside them (dealership-local), else undefined. */
export function quietHoursEnd(
  now: Date,
  timeZone: string,
  quiet: { start: number; end: number } = QUIET_HOURS,
): Date | undefined {
  const local = new TZDate(now, timeZone);
  const minutes = local.getHours() * 60 + local.getMinutes();
  const overnight = quiet.start > quiet.end;
  const inside = overnight
    ? minutes >= quiet.start || minutes < quiet.end
    : minutes >= quiet.start && minutes < quiet.end;
  if (!inside) return undefined;
  const today = localDate(now, timeZone);
  const endDay = overnight && minutes >= quiet.start ? addDays(today, 1) : today;
  return zonedTime(endDay, quiet.end, timeZone);
}

export interface DeliveryContext {
  channel: NotificationChannel;
  consent: { status: ConsentStatus; expiresAt?: Date | null } | null;
  now: Date;
  timeZone: string;
  /** Messages already sent to this customer on this channel in the last day. */
  sentLastDay: number;
  /**
   * The customer asked for this message in the conversation (e.g. their credit
   * application link): only an opt-out stops it (Stage 5.3).
   */
  requested?: boolean;
}

/**
 * Whether a queued message may go out now (Stage 9.1). Consent first (none, revoked
 * or lapsed blocks), then the per-customer rate limit, then quiet hours for SMS.
 */
export function decideDelivery(context: DeliveryContext): DeliveryDecision {
  const { consent, now } = context;
  if (context.requested)
    return consent?.status === 'REVOKED'
      ? { action: 'BLOCK', reason: 'OPTED_OUT' }
      : { action: 'SEND' };
  if (!consent) return { action: 'BLOCK', reason: 'NO_CONSENT' };
  if (consent.status === 'REVOKED') return { action: 'BLOCK', reason: 'OPTED_OUT' };
  if (consent.status === 'IMPLIED' && consent.expiresAt && !isAfter(consent.expiresAt, now))
    return { action: 'BLOCK', reason: 'CONSENT_EXPIRED' };
  if (context.sentLastDay >= NOTIFICATIONS_PER_CUSTOMER_PER_DAY)
    return { action: 'BLOCK', reason: 'RATE_LIMITED' };
  const until = context.channel === 'SMS' ? quietHoursEnd(now, context.timeZone) : undefined;
  return until ? { action: 'DEFER', until } : { action: 'SEND' };
}
