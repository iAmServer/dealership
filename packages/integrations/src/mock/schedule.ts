import type { AppointmentType } from '@dealership/types';
import type { OpeningHours, ScheduleRules } from './availability.js';

export type Department = 'SALES' | 'SERVICE';

/** Which department's hours apply to each appointment type. */
export const APPOINTMENT_DEPARTMENT: Record<AppointmentType, Department> = {
  SALES_VISIT: 'SALES',
  TEST_DRIVE: 'SALES',
  SERVICE: 'SERVICE',
};

const WEEKDAYS_9_TO_5: Partial<Record<number, OpeningHours>> = Object.fromEntries(
  [1, 2, 3, 4, 5].map((day) => [day, { opensAt: 9 * 60, closesAt: 17 * 60 }]),
);

/** Used when a dealership has not configured scheduling (Stage 2.3 settings). */
export function defaultScheduleRules(timeZone: string): ScheduleRules {
  return {
    timeZone,
    types: {
      SERVICE: { durationMinutes: 90, capacity: 2, stepMinutes: 30, hours: WEEKDAYS_9_TO_5 },
      TEST_DRIVE: { durationMinutes: 30, capacity: 2, stepMinutes: 30, hours: WEEKDAYS_9_TO_5 },
      SALES_VISIT: { durationMinutes: 60, capacity: 3, stepMinutes: 30, hours: WEEKDAYS_9_TO_5 },
    },
  };
}
