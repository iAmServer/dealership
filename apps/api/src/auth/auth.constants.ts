export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const REFRESH_COOKIE = 'refresh_token';
export const LOGIN_FAILURE_LIMIT = { maxFailures: 5, windowMs: 15 * 60 * 1000 };

/**
 * A rotated token presented again this soon, while its replacement is still
 * unused, is a lost response (a reload or a dropped connection mid-refresh),
 * not a stolen token: a new token is issued instead of revoking the session.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;
