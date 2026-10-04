import { tz } from '@date-fns/tz';
import { format } from 'date-fns';
import { enCA, frCA } from 'date-fns/locale';
import type { Locale } from '@dealership/types';

export const SUPPORTED_LOCALES = ['en', 'fr-CA'] as const satisfies readonly Locale[];
export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** Formats an amount in Canadian dollars, e.g. `$45,000.00` / `45 000,00 $`. */
export function formatCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'fr-CA' ? 'fr-CA' : 'en-CA', {
    style: 'currency',
    currency: 'CAD',
  }).format(amount);
}

/** A long date in the dealership's time zone, e.g. `October 3, 2026` / `3 octobre 2026`. */
export function formatDate(date: Date, locale: Locale, timeZone = 'America/Moncton'): string {
  return locale === 'fr-CA'
    ? format(date, 'd MMMM yyyy', { locale: frCA, in: tz(timeZone) })
    : format(date, 'MMMM d, yyyy', { locale: enCA, in: tz(timeZone) });
}

/** A date and time in the dealership's time zone, e.g. `October 5 at 10:00 AM` / `5 octobre à 10 h 00`. */
export function formatDateTime(date: Date, locale: Locale, timeZone = 'America/Moncton'): string {
  return locale === 'fr-CA'
    ? format(date, "d MMMM 'à' H 'h' mm", { locale: frCA, in: tz(timeZone) })
    : format(date, "MMMM d 'at' h:mm a", { locale: enCA, in: tz(timeZone) });
}

/**
 * Formats a 10-digit North American number. English uses `(506) 555-0123`,
 * Canadian French uses `506 555-0123`. Anything else is returned unchanged.
 */
export function formatPhone(phone: string, locale: Locale): string {
  const digits = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  const match = /^(\d{3})(\d{3})(\d{4})$/.exec(digits);
  if (!match) return phone;
  const [, area, exchange, line] = match;
  return locale === 'fr-CA' ? `${area} ${exchange}-${line}` : `(${area}) ${exchange}-${line}`;
}
