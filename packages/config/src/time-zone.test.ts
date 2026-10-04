import { describe, expect, it } from 'vitest';
import { addDays, localDate, localMidnight } from './time-zone.js';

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
