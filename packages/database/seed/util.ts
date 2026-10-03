import type { Faker } from '@faker-js/faker';

const VIN_VALUES: Record<string, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
  F: 6,
  G: 7,
  H: 8,
  J: 1,
  K: 2,
  L: 3,
  M: 4,
  N: 5,
  P: 7,
  R: 9,
  S: 2,
  T: 3,
  U: 4,
  V: 5,
  W: 6,
  X: 7,
  Y: 8,
  Z: 9,
};
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const VIN_YEAR_CODES: Record<number, string> = {
  2015: 'F',
  2016: 'G',
  2017: 'H',
  2018: 'J',
  2019: 'K',
  2020: 'L',
  2021: 'M',
  2022: 'N',
  2023: 'P',
  2024: 'R',
  2025: 'S',
  2026: 'T',
};
const VIN_CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';

/**
 * Builds a fictional VIN with the correct model-year code and a valid check
 * digit, so later VIN validation does not reject seed data.
 */
export function fakeVin(faker: Faker, wmi: string, year: number): string {
  const yearCode = VIN_YEAR_CODES[year];
  if (!yearCode) throw new Error(`No VIN year code for ${year}`);
  const vds = faker.string.fromCharacters(VIN_CHARS, 5);
  const plant = faker.string.fromCharacters('ABCNMT', 1);
  const serial = faker.string.numeric(6);
  const chars = `${wmi}${vds}0${yearCode}${plant}${serial}`.split('');
  const sum = chars.reduce((total, char, index) => {
    const value = /\d/.test(char) ? Number(char) : (VIN_VALUES[char] ?? 0);
    return total + value * (VIN_WEIGHTS[index] ?? 0);
  }, 0);
  chars[8] = sum % 11 === 10 ? 'X' : String(sum % 11);
  return chars.join('');
}

/** `555-01xx` numbers are reserved for fiction in the North American Numbering Plan. */
export function fictionalPhone(index: number): string {
  if (index < 0 || index > 99) throw new Error('Fictional phone index must be 0–99');
  return `+1506555${String(100 + index).padStart(4, '0')}`;
}

function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
  if (!match) return 0;
  const [, sign, hours, minutes] = match;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
}

/** The instant at `hour:minute` local time, `dayOffset` days from `now`, in `timeZone`. */
export function localTime(
  now: Date,
  dayOffset: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const wallClock = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day) + dayOffset,
    hour,
    minute,
  );
  return new Date(wallClock - timeZoneOffsetMs(new Date(wallClock), timeZone));
}

/** Moves Saturdays and Sundays to the following Monday (day offsets relative to `now`). */
export function businessDayOffset(now: Date, dayOffset: number, timeZone: string): number {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(
    localTime(now, dayOffset, 12, 0, timeZone),
  );
  if (weekday === 'Sat') return dayOffset + 2;
  if (weekday === 'Sun') return dayOffset + 1;
  return dayOffset;
}

export function seedId(dealershipKey: string, entity: string, index: number): string {
  return `seed-${dealershipKey}-${entity}-${String(index + 1).padStart(3, '0')}`;
}
