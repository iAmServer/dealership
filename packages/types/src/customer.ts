import type { DataSource } from './inventory.js';
import type { Locale } from './locale.js';

export interface Customer {
  id: string;
  dealershipId: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  preferredLocale: Locale;
  source: DataSource;
}

/** At least one field must be set. Email matching is case-insensitive; phone matching ignores formatting. */
export interface CustomerLookup {
  customerId?: string;
  email?: string;
  phone?: string;
}

export interface CreateCustomerRequest {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  preferredLocale?: Locale;
}

/** `null` clears email or phone; omitted fields are unchanged. */
export interface UpdateCustomerRequest {
  firstName?: string;
  lastName?: string;
  email?: string | null;
  phone?: string | null;
  preferredLocale?: Locale;
}
