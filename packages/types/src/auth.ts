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

/**
 * Server-enforced capabilities (SPEC §6). `read` permissions view data;
 * `manage` permissions create, update or delete it.
 */
export type Permission =
  | 'dealership:read'
  | 'dealership:manage'
  | 'users:read'
  | 'users:manage'
  | 'inventory:read'
  | 'inventory:manage'
  | 'customers:read'
  | 'customers:manage'
  | 'leads:read'
  | 'leads:manage'
  | 'leads:assign'
  | 'appointments:read'
  | 'appointments:manage'
  | 'test_drives:create'
  | 'service:read'
  | 'service:manage'
  | 'conversations:read'
  | 'conversations:manage'
  | 'knowledge:read'
  | 'knowledge:manage'
  | 'ai:configure'
  | 'analytics:read'
  | 'integrations:manage'
  | 'audit:read'
  /** Review learning signals (Stage 13.1). SUPER_ADMIN only. */
  | 'learning:review';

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

/** A staff member as Settings → Users shows them. */
export interface StaffUser extends AuthUser {
  isActive: boolean;
  lastLoginAt?: string;
}

/** Roles a dealership admin can give: everything but SUPER_ADMIN. */
export type DealershipRole = Exclude<UserRole, 'SUPER_ADMIN'>;
