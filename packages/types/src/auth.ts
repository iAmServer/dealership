import type { Locale } from './locale.js';

/** Mirrors the Prisma `UserRole` enum; the API asserts the two stay identical. */
export type UserRole =
  | 'SUPER_ADMIN'
  | 'DEALERSHIP_ADMIN'
  | 'SALES_MANAGER'
  | 'SALES_AGENT'
  | 'SERVICE_MANAGER'
  | 'SERVICE_ADVISOR'
  | 'FINANCE_USER';

/** The authenticated caller, derived only from a verified access token. */
export interface AuthPrincipal {
  userId: string;
  role: UserRole;
  /** Null only for SUPER_ADMIN. */
  dealershipId: string | null;
  locale: Locale;
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  dealershipId: string | null;
  locale: Locale;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthTokenResponse {
  accessToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
  user: AuthUser;
}
