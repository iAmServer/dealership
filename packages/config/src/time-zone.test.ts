import { describe, expect, it } from 'vitest';
import {
  addDays,
  localDate,
  localDaysBetween,
  localMidnight,
  zonedParts,
  zonedTime,
} from './time-zone.js';

describe('time zones', () => {
  it("finds a local day's start, including across a DST change", () => {
    expect(localMidnight('2026-07-01', 'America/Moncton').toISOString()).toBe(
      '2026-07-01T03:00:00.000Z',
    );
    expect(localMidnight('2026-01-15', 'America/Moncton').toISOString()).toBe(
      '2026-01-15T04:00:00.000Z',
    );
    // DST starts on 2026-03-08 at 2 a.m.; that day still begins at UTC−4.
    expect(localMidnight('2026-03-08', 'America/Moncton').toISOString()).toBe(
      '2026-03-08T04:00:00.000Z',
    );
  });

  it('reads the local date of an instant, and steps across months', () => {
    expect(localDate(new Date('2026-07-01T02:30:00Z'), 'America/Moncton')).toBe('2026-06-30');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('zoned wall-clock times', () => {
  it('keeps the wall-clock time on DST days', () => {
    // Fall back on 2026-11-01: 9:00 is UTC−3 before it and UTC−4 after.
    expect(zonedTime('2026-10-30', 9 * 60, 'America/Moncton').toISOString()).toBe(
      '2026-10-30T12:00:00.000Z',
    );
    expect(zonedTime('2026-11-02', 9 * 60, 'America/Moncton').toISOString()).toBe(
      '2026-11-02T13:00:00.000Z',
    );
    // Spring forward on 2026-03-08 at 2 a.m.: 9:00 that day is already UTC−3.
    expect(zonedTime('2026-03-08', 9 * 60, 'America/Moncton').toISOString()).toBe(
      '2026-03-08T12:00:00.000Z',
    );
  });

  it('reads an instant as the dealership sees it, and lists the local days of a range', () => {
    expect(zonedParts(new Date('2026-07-05T01:30:00Z'), 'America/Moncton')).toEqual({
      date: '2026-07-04',
      time: '22:30',
      weekday: 6,
      isoWeekday: 6,
    });
    expect(
      localDaysBetween(
        new Date('2026-06-30T12:00:00Z'),
        new Date('2026-07-02T02:00:00Z'),
        'America/Moncton',
      ),
    ).toEqual(['2026-06-30', '2026-07-01']);
  });
});
