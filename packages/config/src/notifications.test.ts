import { describe, expect, it } from 'vitest';
import {
  decideDelivery,
  impliedConsentExpiry,
  inboundKeyword,
  NOTIFICATIONS_PER_CUSTOMER_PER_DAY,
  quietHoursEnd,
} from './notifications.js';

const TZ = 'America/Moncton';
// 2026-07-15 14:00 in Moncton (UTC−3).
const afternoon = new Date('2026-07-15T17:00:00Z');
const consent = { status: 'EXPRESS' as const };
const decide = (overrides: Partial<Parameters<typeof decideDelivery>[0]> = {}) =>
  decideDelivery({
    channel: 'SMS',
    consent,
    now: afternoon,
    timeZone: TZ,
    sentLastDay: 0,
    ...overrides,
  });

describe('opt-out keywords', () => {
  it('honours STOP and ARRÊT in any case, with or without accents or punctuation', () => {
    for (const body of [
      'STOP',
      'stop',
      ' Stop. ',
      'ARRÊT',
      'arret',
      'Arrêt!',
      'UNSUBSCRIBE',
      'quit',
    ])
      expect(inboundKeyword(body)).toBe('OPT_OUT');
    expect(inboundKeyword('START')).toBe('OPT_IN');
    expect(inboundKeyword('unstop')).toBe('OPT_IN');
  });

  it('ignores ordinary messages that merely contain a keyword', () => {
    expect(inboundKeyword('Please stop by tomorrow')).toBeUndefined();
    expect(inboundKeyword('Is the car still available?')).toBeUndefined();
  });
});

describe('decideDelivery', () => {
  it('sends a message the customer asked for without consent, limits or quiet hours, unless they opted out', () => {
    const night = new Date('2026-07-16T02:00:00Z');
    expect(decide({ requested: true, consent: null, sentLastDay: 10, now: night })).toEqual({
      action: 'SEND',
    });
    expect(decide({ requested: true, consent: { status: 'REVOKED' } })).toEqual({
      action: 'BLOCK',
      reason: 'OPTED_OUT',
    });
  });

  it('sends with consent, outside quiet hours, under the rate limit', () => {
    expect(decide()).toEqual({ action: 'SEND' });
  });

  it('blocks without consent, after an opt-out, and once implied consent lapses', () => {
    expect(decide({ consent: null })).toEqual({ action: 'BLOCK', reason: 'NO_CONSENT' });
    expect(decide({ consent: { status: 'REVOKED' } })).toEqual({
      action: 'BLOCK',
      reason: 'OPTED_OUT',
    });
    const implied = { status: 'IMPLIED' as const, expiresAt: impliedConsentExpiry(afternoon) };
    expect(decide({ consent: implied })).toEqual({ action: 'SEND' });
    expect(
      decide({ consent: { status: 'IMPLIED', expiresAt: new Date('2026-07-01T00:00:00Z') } }),
    ).toEqual({ action: 'BLOCK', reason: 'CONSENT_EXPIRED' });
  });

  it('blocks a customer who already got the daily maximum', () => {
    expect(decide({ sentLastDay: NOTIFICATIONS_PER_CUSTOMER_PER_DAY })).toEqual({
      action: 'BLOCK',
      reason: 'RATE_LIMITED',
    });
  });

  it('holds SMS during quiet hours until 9:00 local, but not email', () => {
    // 22:30 local → 9:00 the next morning.
    const late = new Date('2026-07-16T01:30:00Z');
    expect(decide({ now: late })).toEqual({
      action: 'DEFER',
      until: new Date('2026-07-16T12:00:00Z'),
    });
    // 06:00 local → 9:00 the same morning.
    expect(quietHoursEnd(new Date('2026-07-15T09:00:00Z'), TZ)).toEqual(
      new Date('2026-07-15T12:00:00Z'),
    );
    expect(decide({ now: late, channel: 'EMAIL' })).toEqual({ action: 'SEND' });
  });
});
