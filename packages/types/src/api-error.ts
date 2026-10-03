/**
 * Stable error codes returned by the API. Clients translate these into the
 * user's language instead of showing server messages (SPEC §46).
 */
export type ApiErrorCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_UNAUTHENTICATED'
  | 'AUTH_REFRESH_INVALID'
  | 'AUTH_FORBIDDEN'
  | 'TENANT_REQUIRED'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED';

export interface ApiError {
  code: ApiErrorCode;
  /** English, for logs and developers. Not for display. */
  message: string;
  details?: unknown;
}
