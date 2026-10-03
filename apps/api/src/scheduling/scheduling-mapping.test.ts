import { describe, expect, it } from 'vitest';
import { toClock, toMinutes, toScheduleRules, toSettings } from './scheduling-mapping.js';

describe('scheduling mapping', () => {
  it('converts clock times', () => {
    expect(toMinutes('07:30')).toBe(450);
    expect(toClock(450)).toBe('07:30');
  });

  it('applies department hours to their appointment types and keeps defaults elsewhere', () => {
    const rules = toScheduleRules(
      {
        hours: [{ department: 'SERVICE', weekday: 6, opensAtMinute: 480, closesAtMinute: 720 }],
        types: [{ type: 'SERVICE', durationMinutes: 60, capacity: 4, stepMinutes: 15 }],
      },
      'America/Moncton',
    );
    expect(rules.types.SERVICE).toEqual({
      durationMinutes: 60,
      capacity: 4,
      stepMinutes: 15,
      hours: { 6: { opensAt: 480, closesAt: 720 } },
    });
    // Sales hours were not configured, so test drives keep the weekday default.
    expect(Object.keys(rules.types.TEST_DRIVE.hours)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('round-trips through the settings shape', () => {
    const settings = toSettings(toScheduleRules({ hours: [], types: [] }, 'America/Moncton'), true);
    expect(settings.isDefault).toBe(true);
    expect(settings.hours.SALES[0]).toEqual({ weekday: 1, opensAt: '09:00', closesAt: '17:00' });
    expect(settings.appointmentTypes.TEST_DRIVE).toEqual({
      durationMinutes: 30,
      capacity: 2,
      stepMinutes: 30,
    });
  });
});
