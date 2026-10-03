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
const DAY_MS = 24 * 60 * 60 * 1000;

function localParts(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    isoWeekday: weekdays.indexOf(parts.weekday ?? '') + 1,
  };
}

function offsetMs(instant: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
  if (!match) return 0;
  const [, sign, hours, minutes] = match;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
}

/** The instant of a wall-clock time in `timeZone`. */
export function zonedInstant(
  date: { year: number; month: number; day: number },
  minutesFromMidnight: number,
  timeZone: string,
): Date {
  const wallClock = Date.UTC(date.year, date.month - 1, date.day, 0, minutesFromMidnight);
  const firstGuess = wallClock - offsetMs(new Date(wallClock), timeZone);
  // Re-check the offset at the guessed instant so DST transition days resolve correctly.
  return new Date(wallClock - offsetMs(new Date(firstGuess), timeZone));
}

export function searchWindowTooLong(from: Date, to: Date): boolean {
  return to.getTime() - from.getTime() > MAX_SEARCH_DAYS * DAY_MS;
}

/** Distinct local calendar dates touched by [from, to], in order. */
function localDates(from: Date, to: Date, timeZone: string) {
  const dates = new Map<string, ReturnType<typeof localParts>>();
  for (let time = from.getTime(); time <= to.getTime() + DAY_MS; time += DAY_MS / 2) {
    const date = localParts(new Date(time), timeZone);
    dates.set(`${date.year}-${date.month}-${date.day}`, date);
  }
  return [...dates.values()];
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

  for (const date of localDates(search.from, search.to, rules.timeZone)) {
    const hours = schedule.hours[date.isoWeekday];
    if (!hours) continue;
    for (
      let minute = hours.opensAt;
      minute + duration <= hours.closesAt;
      minute += schedule.stepMinutes
    ) {
      const startsAt = zonedInstant(date, minute, rules.timeZone);
      const endsAt = new Date(startsAt.getTime() + duration * 60_000);
      if (startsAt < search.from || endsAt > search.to) continue;
      const overlapping = booked.filter((b) => b.startsAt < endsAt && b.endsAt > startsAt).length;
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
