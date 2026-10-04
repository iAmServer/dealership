import { localDaysBetween, zonedTime } from '@dealership/config';
import {
  addDays,
  addMinutes,
  areIntervalsOverlapping,
  getISODay,
  isAfter,
  isBefore,
  parseISO,
} from 'date-fns';
import type { AppointmentSlot, AppointmentType } from '@dealership/types';

/** Minutes after local midnight. */
export interface OpeningHours {
  opensAt: number;
  closesAt: number;
}

export interface TypeSchedule {
  durationMinutes: number;
  /** How many appointments of this type can overlap (bays, salespeople, demo cars). */
  capacity: number;
  stepMinutes: number;
  /** By ISO weekday, 1 = Monday … 7 = Sunday. A missing day is closed. */
  hours: Partial<Record<number, OpeningHours>>;
}

export interface ScheduleRules {
  timeZone: string;
  types: Record<AppointmentType, TypeSchedule>;
}

export interface BookedInterval {
  startsAt: Date;
  endsAt: Date;
}

const MAX_SEARCH_DAYS = 14;

export function searchWindowTooLong(from: Date, to: Date): boolean {
  return isAfter(to, addDays(from, MAX_SEARCH_DAYS));
}

/**
 * Open slots for `type` within [from, to]: slots start every `stepMinutes` during
 * that type's opening hours, and a slot is open while fewer than `capacity`
 * booked appointments overlap it.
 */
export function findOpenSlots(
  rules: ScheduleRules,
  search: { type: AppointmentType; from: Date; to: Date; durationMinutes?: number },
  booked: BookedInterval[],
): AppointmentSlot[] {
  const schedule = rules.types[search.type];
  const duration = search.durationMinutes ?? schedule.durationMinutes;
  const slots: AppointmentSlot[] = [];

  for (const date of localDaysBetween(search.from, search.to, rules.timeZone)) {
    const hours = schedule.hours[getISODay(parseISO(date))];
    if (!hours) continue;
    for (
      let minute = hours.opensAt;
      minute + duration <= hours.closesAt;
      minute += schedule.stepMinutes
    ) {
      const startsAt = zonedTime(date, minute, rules.timeZone);
      const endsAt = addMinutes(startsAt, duration);
      if (isBefore(startsAt, search.from) || isAfter(endsAt, search.to)) continue;
      const slot = { start: startsAt, end: endsAt };
      const overlapping = booked.filter((b) =>
        areIntervalsOverlapping(slot, { start: b.startsAt, end: b.endsAt }),
      ).length;
      if (overlapping < schedule.capacity) {
        slots.push({
          type: search.type,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        });
      }
    }
  }
  return slots;
}
