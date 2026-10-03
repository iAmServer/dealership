import type { ApiError, ApiErrorCode } from '@dealership/types';

/** Body for HttpExceptions, so every API error carries a stable, translatable code. */
export function apiError(code: ApiErrorCode, message: string, details?: unknown): ApiError {
  return details === undefined ? { code, message } : { code, message, details };
}
