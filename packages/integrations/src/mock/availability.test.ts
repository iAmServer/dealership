import { describe, expect, it } from 'vitest';
import { findOpenSlots, searchWindowTooLong, zonedInstant } from './availability.js';
import { defaultScheduleRules } from './schedule.js';

const rules = defaultScheduleRules('America/Moncton');
const at = (iso: string) => new Date(iso);

describe('zonedInstant', () => {
  it('converts Moncton wall-clock time on both sides of the DST change', () => {
    // ADT (UTC-3) until 1 November 2026, then AST (UTC-4).
    expect(
      zonedInstant({ year: 2026, month: 10, day: 30 }, 9 * 60, 'America/Moncton').toISOString(),
    ).toBe('2026-10-30T12:00:00.000Z');
    expect(
      zonedInstant({ year: 2026, month: 11, day: 2 }, 9 * 60, 'America/Moncton').toISOString(),
    ).toBe('2026-11-02T13:00:00.000Z');
  });
});

describe('findOpenSlots', () => {
  it('offers slots only on open days during opening hours', () => {
    // Friday 2026-10-09 through Monday 2026-10-12 (local).
    const slots = findOpenSlots(
      rules,
      { type: 'TEST_DRIVE', from: at('2026-10-09T03:00:00Z'), to: at('2026-10-13T03:00:00Z') },
      [],
    );
    const localDays = new Set(
      slots.map((s) =>
        new Date(s.startsAt).toLocaleDateString('en-CA', { timeZone: 'America/Moncton' }),
      ),
    );
    expect([...localDays]).toEqual(['2026-10-09', '2026-10-12']);
    expect(slots[0]).toEqual({
      type: 'TEST_DRIVE',
      startsAt: '2026-10-09T12:00:00.000Z',
      endsAt: '2026-10-09T12:30:00.000Z',
    });
    // Last 30-minute test drive starts at 16:30 local.
    expect(slots.filter((s) => s.startsAt.startsWith('2026-10-09')).at(-1)?.startsAt).toBe(
      '2026-10-09T19:30:00.000Z',
    );
  });

  it('uses the type’s default duration unless one is given', () => {
    const day = { from: at('2026-10-09T03:00:00Z'), to: at('2026-10-10T03:00:00Z') };
    const service = findOpenSlots(rules, { type: 'SERVICE', ...day }, []);
    expect(service.at(-1)?.startsAt).toBe('2026-10-09T18:30:00.000Z'); // 15:30 + 90 min = 17:00
    const long = findOpenSlots(rules, { type: 'SERVICE', ...day, durationMinutes: 240 }, []);
    expect(long.at(-1)?.startsAt).toBe('2026-10-09T16:00:00.000Z'); // 13:00 + 4 h = 17:00
  });

  it('closes a slot once its capacity is booked', () => {
    const search = {
      type: 'TEST_DRIVE' as const,
      from: at('2026-10-09T12:00:00Z'),
      to: at('2026-10-09T13:00:00Z'),
    };
    const nineAm = { startsAt: at('2026-10-09T12:00:00Z'), endsAt: at('2026-10-09T12:30:00Z') };
    expect(findOpenSlots(rules, search, [nineAm]).map((s) => s.startsAt)).toContain(
      '2026-10-09T12:00:00.000Z',
    );
    expect(findOpenSlots(rules, search, [nineAm, nineAm]).map((s) => s.startsAt)).toEqual([
      '2026-10-09T12:30:00.000Z',
    ]);
  });

  it('only returns slots fully inside the search window', () => {
    const slots = findOpenSlots(
      rules,
      { type: 'SALES_VISIT', from: at('2026-10-09T12:15:00Z'), to: at('2026-10-09T14:00:00Z') },
      [],
    );
    expect(slots.map((s) => s.startsAt)).toEqual([
      '2026-10-09T12:30:00.000Z',
      '2026-10-09T13:00:00.000Z',
    ]);
  });
});

describe('findOpenSlots with per-day hours', () => {
  it('uses each weekday’s own hours and treats missing days as closed', () => {
    const custom = defaultScheduleRules('America/Moncton');
    custom.types.SERVICE = {
      durationMinutes: 60,
      capacity: 1,
      stepMinutes: 60,
      hours: {
        5: { opensAt: 7 * 60 + 30, closesAt: 10 * 60 + 30 },
        6: { opensAt: 8 * 60, closesAt: 10 * 60 },
      },
    };
    // Friday 9 to Sunday 11 October 2026.
    const slots = findOpenSlots(
      custom,
      { type: 'SERVICE', from: at('2026-10-09T03:00:00Z'), to: at('2026-10-12T03:00:00Z') },
      [],
    );
    expect(slots.map((s) => s.startsAt)).toEqual([
      '2026-10-09T10:30:00.000Z', // Fri 07:30
      '2026-10-09T11:30:00.000Z', // Fri 08:30
      '2026-10-09T12:30:00.000Z', // Fri 09:30
      '2026-10-10T11:00:00.000Z', // Sat 08:00
      '2026-10-10T12:00:00.000Z', // Sat 09:00
    ]);
  });
});

describe('searchWindowTooLong', () => {
  it('allows up to 14 days', () => {
    expect(searchWindowTooLong(at('2026-10-01T00:00:00Z'), at('2026-10-15T00:00:00Z'))).toBe(false);
    expect(searchWindowTooLong(at('2026-10-01T00:00:00Z'), at('2026-10-15T00:00:01Z'))).toBe(true);
  });
});
