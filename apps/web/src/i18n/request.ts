import { isLocale } from '@dealership/config';
import { getRequestConfig } from 'next-intl/server';
import { routing } from './routing';

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = isLocale(requested) ? requested : routing.defaultLocale;
  return {
    locale,
    // Per-dealership time zones arrive with dealership settings; the demo dealership is in Moncton.
    timeZone: 'America/Moncton',
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
