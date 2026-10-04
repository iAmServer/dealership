import { TZDate, tz } from '@date-fns/tz';
import {
  addDays as addCalendarDays,
  eachDayOfInterval,
  format,
  getDay,
  getISODay,
  parseISO,
  set,
} from 'date-fns';

/** A local calendar day, `YYYY-MM-DD`. */
const DAY = 'yyyy-MM-dd';

/** The instant of a local wall-clock time, `minutesFromMidnight` into `date`, in `timeZone`. */
export function zonedTime(date: string, minutesFromMidnight: number, timeZone: string): Date {
  const local = set(
    parseISO(date, { in: tz(timeZone) }),
    { hours: Math.floor(minutesFromMidnight / 60), minutes: minutesFromMidnight % 60 },
    { in: tz(timeZone) },
  );
  return new Date(local.getTime());
}

/** Midnight at the start of a local `YYYY-MM-DD` day in `timeZone`, as an instant. */
export function localMidnight(date: string, timeZone: string): Date {
  return zonedTime(date, 0, timeZone);
}

/** The local `YYYY-MM-DD` of an instant in `timeZone`. */
export function localDate(instant: Date, timeZone: string): string {
  return format(instant, DAY, { in: tz(timeZone) });
}

/** The local day before or after `date`, `days` days away. */
export function addDays(date: string, days: number): string {
  return format(addCalendarDays(parseISO(date), days), DAY);
}

/** An instant as the dealership sees it: local day, `HH:mm`, and weekday (0 = Sunday, ISO 1 = Monday). */
export function zonedParts(instant: Date, timeZone: string) {
  const local = new TZDate(instant, timeZone);
  return {
    date: format(local, DAY),
    time: format(local, 'HH:mm'),
    weekday: getDay(local),
    isoWeekday: getISODay(local),
  };
}

/** Every local day touched by [from, to] in `timeZone`, in order. */
export function localDaysBetween(from: Date, to: Date, timeZone: string): string[] {
  return eachDayOfInterval({ start: from, end: to }, { in: tz(timeZone) }).map((day) =>
    format(day, DAY),
  );
}
