import { milliseconds, minutesToSeconds } from 'date-fns';

export const ACCESS_TOKEN_TTL_SECONDS = minutesToSeconds(15);
export const REFRESH_TOKEN_TTL_MS = milliseconds({ days: 14 });
export const REFRESH_COOKIE = 'refresh_token';
export const LOGIN_FAILURE_LIMIT = { maxFailures: 5, windowMs: milliseconds({ minutes: 15 }) };

/**
 * A rotated token presented again this soon, while its replacement is still
 * unused, is a lost response (a reload or a dropped connection mid-refresh),
 * not a stolen token: a new token is issued instead of revoking the session.
 */
export const REFRESH_REUSE_GRACE_MS = milliseconds({ seconds: 10 });
