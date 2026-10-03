import type { ScheduleRules } from './availability.js';

/**
 * Opening hours and capacity for the mock provider. Stage 2.3 replaces these
 * constants with per-dealership scheduling settings.
 */
export function mockScheduleRules(timeZone: string): ScheduleRules {
  return {
    timeZone,
    openDays: [1, 2, 3, 4, 5],
    openHour: 9,
    closeHour: 17,
    stepMinutes: 30,
    capacity: { SERVICE: 2, TEST_DRIVE: 2, SALES_VISIT: 3 },
    durationMinutes: { SERVICE: 90, TEST_DRIVE: 30, SALES_VISIT: 60 },
  };
}
