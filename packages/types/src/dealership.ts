import type { DataSource } from './inventory.js';

export interface DealershipSummary {
  id: string;
  name: string;
  slug: string;
  isDemo: boolean;
  provider: DataSource;
  timeZone: string;
  defaultLocale: string;
  supportedLocales: string[];
  phone: string | null;
  email: string | null;
  website: string | null;
  addressLine: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
}
