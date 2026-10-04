import { addDays, localDate, zonedTime } from '@dealership/config';
import { getISODay, parseISO } from 'date-fns';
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

/** The instant at `hour:minute` local time, `dayOffset` days from `now`, in `timeZone`. */
export function localTime(
  now: Date,
  dayOffset: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  return zonedTime(addDays(localDate(now, timeZone), dayOffset), hour * 60 + minute, timeZone);
}

/** Moves Saturdays and Sundays to the following Monday (day offsets relative to `now`). */
export function businessDayOffset(now: Date, dayOffset: number, timeZone: string): number {
  const weekday = getISODay(parseISO(addDays(localDate(now, timeZone), dayOffset)));
  if (weekday === 6) return dayOffset + 2;
  if (weekday === 7) return dayOffset + 1;
  return dayOffset;
}

export function seedId(dealershipKey: string, entity: string, index: number): string {
  return `seed-${dealershipKey}-${entity}-${String(index + 1).padStart(3, '0')}`;
}
