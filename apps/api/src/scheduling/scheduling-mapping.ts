import {
  APPOINTMENT_DEPARTMENT,
  defaultScheduleRules,
  type OpeningHours,
  type ScheduleRules,
} from '@dealership/integrations';
import type { AppointmentType, ClockTime, Department, SchedulingSettings } from '@dealership/types';

const TYPES: AppointmentType[] = ['SALES_VISIT', 'TEST_DRIVE', 'SERVICE'];
const DEPARTMENTS: Department[] = ['SALES', 'SERVICE'];

export interface StoredSettings {
  hours: {
    department: Department;
    weekday: number;
    opensAtMinute: number;
    closesAtMinute: number;
  }[];
  types: {
    type: AppointmentType;
    durationMinutes: number;
    capacity: number;
    stepMinutes: number;
  }[];
}

export const toMinutes = (time: ClockTime): number => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours! * 60 + minutes!;
};

export const toClock = (minutes: number): ClockTime =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Stored rows → booking rules. Each part falls back to the defaults on its own. */
export function toScheduleRules(stored: StoredSettings, timeZone: string): ScheduleRules {
  const rules = defaultScheduleRules(timeZone);
  for (const type of TYPES) {
    const settings = stored.types.find((row) => row.type === type);
    const departmentHours = stored.hours.filter(
      (row) => row.department === APPOINTMENT_DEPARTMENT[type],
    );
    rules.types[type] = {
      ...rules.types[type],
      ...(settings && {
        durationMinutes: settings.durationMinutes,
        capacity: settings.capacity,
        stepMinutes: settings.stepMinutes,
      }),
      ...(departmentHours.length && {
        hours: Object.fromEntries(
          departmentHours.map((row): [number, OpeningHours] => [
            row.weekday,
            { opensAt: row.opensAtMinute, closesAt: row.closesAtMinute },
          ]),
        ),
      }),
    };
  }
  return rules;
}

/** Booking rules → the API's settings shape. */
export function toSettings(rules: ScheduleRules, isDefault: boolean): SchedulingSettings {
  const hoursFor = (department: Department) => {
    const type = TYPES.find((t) => APPOINTMENT_DEPARTMENT[t] === department)!;
    return Object.entries(rules.types[type].hours)
      .map(([weekday, hours]) => ({
        weekday: Number(weekday),
        opensAt: toClock(hours!.opensAt),
        closesAt: toClock(hours!.closesAt),
      }))
      .sort((a, b) => a.weekday - b.weekday);
  };
  return {
    hours: Object.fromEntries(
      DEPARTMENTS.map((d) => [d, hoursFor(d)]),
    ) as SchedulingSettings['hours'],
    appointmentTypes: Object.fromEntries(
      TYPES.map((type) => {
        const { durationMinutes, capacity, stepMinutes } = rules.types[type];
        return [type, { durationMinutes, capacity, stepMinutes }];
      }),
    ) as SchedulingSettings['appointmentTypes'],
    isDefault,
  };
}
