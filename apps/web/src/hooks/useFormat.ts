'use client';

import { formatPhone } from '@dealership/config';
import type { Locale } from '@dealership/types';
import { useFormatter, useLocale } from 'next-intl';

/** Locale-aware formatting in the dealership's time zone (set in i18n/request.ts). */
export function useFormat() {
  const format = useFormatter();
  const locale = useLocale() as Locale;
  return {
    money: (value: number | undefined) =>
      value === undefined ? '—' : format.number(value, { style: 'currency', currency: 'CAD' }),
    number: (value: number | undefined) => (value === undefined ? '—' : format.number(value)),
    date: (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' }),
    dateTime: (iso: string) =>
      format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' }),
    percent: (value: number) =>
      format.number(value, { style: 'percent', maximumFractionDigits: 1 }),
    /** A local `YYYY-MM-DD` day, e.g. "Jul 1, 2026" (no time-zone shift). */
    day: (date: string) =>
      format.dateTime(new Date(`${date}T12:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' }),
    time: (iso: string) => format.dateTime(new Date(iso), { timeStyle: 'short' }),
    phone: (value: string | undefined) => (value ? formatPhone(value, locale) : '—'),
    /** "2.5 MB" / "2,5 Mo". */
    bytes: (value: number | undefined) => {
      if (value === undefined) return '—';
      const [amount, unit] =
        value >= 1_000_000 ? [value / 1_000_000, 'megabyte'] : [value / 1_000, 'kilobyte'];
      return format.number(amount, { style: 'unit', unit, maximumFractionDigits: 1 });
    },
  };
}
