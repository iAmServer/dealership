import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '@dealership/config';
import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: SUPPORTED_LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: {
    mode: 'always',
    prefixes: { en: '/en', 'fr-CA': '/fr' },
  },
});
