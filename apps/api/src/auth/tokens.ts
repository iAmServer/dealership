import { DEFAULT_LOCALE, isLocale } from '@dealership/config';
import type { User } from '@dealership/database';
import type { AuthPrincipal, AuthUser, UserRole } from '@dealership/types';

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  dealershipId: string | null;
  locale: string;
}

export function claimsFor(user: User): AccessTokenClaims {
  return { sub: user.id, role: user.role, dealershipId: user.dealershipId, locale: user.locale };
}

export function principalFromClaims(claims: AccessTokenClaims): AuthPrincipal {
  return {
    userId: claims.sub,
    role: claims.role,
    dealershipId: claims.dealershipId,
    locale: isLocale(claims.locale) ? claims.locale : DEFAULT_LOCALE,
  };
}

/** The user as returned to clients. Never includes the password hash. */
export function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    dealershipId: user.dealershipId,
    locale: isLocale(user.locale) ? user.locale : DEFAULT_LOCALE,
  };
}
