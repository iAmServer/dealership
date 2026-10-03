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
    phone: (value: string | undefined) => (value ? formatPhone(value, locale) : '—'),
  };
}
