import type { DealershipSeedConfig } from './build.js';

/**
 * Fictional demo dealerships. Names, addresses, people and phone numbers are
 * invented, and every record is flagged `isDemo` (SPEC §37).
 */
export const RALLYE_DEMO_NISSAN: DealershipSeedConfig = {
  key: 'rallye',
  fakerSeed: 2026,
  dealership: {
    name: 'Rallye Demo Nissan',
    slug: 'rallye-demo-nissan',
    isDemo: true,
    timeZone: 'America/Moncton',
    defaultLocale: 'en',
    supportedLocales: ['en', 'fr-CA'],
    phone: '+15065550100',
    email: 'info@rallye-demo.example.com',
    website: 'https://rallye-demo.example.com',
    addressLine: '100 Demo Drive',
    city: 'Moncton',
    province: 'NB',
    postalCode: 'E1A 0A0',
  },
  emailDomain: 'rallye-demo.example.com',
  stockPrefix: 'RN',
  phoneOffset: 1,
  users: [
    {
      role: 'DEALERSHIP_ADMIN',
      firstName: 'Alex',
      lastName: 'Admin',
      emailLocalPart: 'admin',
      locale: 'en',
    },
    {
      role: 'SALES_MANAGER',
      firstName: 'Sophie',
      lastName: 'Gagnon',
      emailLocalPart: 'sales.manager',
      locale: 'fr-CA',
    },
    {
      role: 'SALES_AGENT',
      firstName: 'Jordan',
      lastName: 'Taylor',
      emailLocalPart: 'sales',
      locale: 'en',
    },
    {
      role: 'SALES_AGENT',
      firstName: 'Mathieu',
      lastName: 'Cormier',
      emailLocalPart: 'sales2',
      locale: 'fr-CA',
    },
    {
      role: 'SERVICE_MANAGER',
      firstName: 'Priya',
      lastName: 'Patel',
      emailLocalPart: 'service.manager',
      locale: 'en',
    },
    {
      role: 'SERVICE_ADVISOR',
      firstName: 'Julie',
      lastName: 'LeBlanc',
      emailLocalPart: 'service',
      locale: 'fr-CA',
    },
    {
      role: 'FINANCE_USER',
      firstName: 'Sam',
      lastName: 'Morrison',
      emailLocalPart: 'finance',
      locale: 'en',
    },
  ],
  counts: { vehicles: 50, customers: 25, leads: 20, appointments: 30, serviceRecords: 30 },
};

/** A small second tenant, used to test that dealerships cannot see each other's data. */
export const RIVERVIEW_DEMO_MOTORS: DealershipSeedConfig = {
  key: 'riverview',
  fakerSeed: 4242,
  dealership: {
    name: 'Riverview Demo Motors',
    slug: 'riverview-demo-motors',
    isDemo: true,
    timeZone: 'America/Moncton',
    defaultLocale: 'en',
    supportedLocales: ['en', 'fr-CA'],
    phone: '+15065550160',
    email: 'info@riverview-demo.example.com',
    website: 'https://riverview-demo.example.com',
    addressLine: '200 Sample Street',
    city: 'Riverview',
    province: 'NB',
    postalCode: 'E1B 0A0',
  },
  emailDomain: 'riverview-demo.example.com',
  stockPrefix: 'RV',
  phoneOffset: 61,
  users: [
    {
      role: 'DEALERSHIP_ADMIN',
      firstName: 'Casey',
      lastName: 'Admin',
      emailLocalPart: 'admin',
      locale: 'en',
    },
    {
      role: 'SALES_AGENT',
      firstName: 'Émilie',
      lastName: 'Robichaud',
      emailLocalPart: 'sales',
      locale: 'fr-CA',
    },
    {
      role: 'SERVICE_ADVISOR',
      firstName: 'Ryan',
      lastName: 'MacDonald',
      emailLocalPart: 'service',
      locale: 'en',
    },
  ],
  counts: { vehicles: 5, customers: 3, leads: 2, appointments: 2, serviceRecords: 2 },
};

/** Platform-level user, not tied to a dealership. */
export const SUPER_ADMIN = {
  id: 'seed-platform-user-001',
  email: 'superadmin@platform.example.com',
  firstName: 'Platform',
  lastName: 'Admin',
  role: 'SUPER_ADMIN' as const,
  locale: 'en',
};
