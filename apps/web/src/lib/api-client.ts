import type { ApiErrorCode, AuthTokenResponse } from '@dealership/types';
import { useAuthStore } from './auth-store';

export type ClientErrorCode = ApiErrorCode | 'NETWORK' | 'UNKNOWN';

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ClientErrorCode,
  ) {
    super(`API request failed: ${status} ${code}`);
  }
}

export type QueryParams = Record<string, string | number | undefined>;

/** The browser calls the API through the web app's /api proxy (next.config.ts). */
const API_PREFIX = '/api';

export function toQueryString(params: QueryParams = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const token = useAuthStore.getState().accessToken;
  try {
    return await fetch(`${API_PREFIX}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        // FormData sets its own multipart boundary.
        ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK');
  }
}

async function errorFrom(response: Response): Promise<ApiRequestError> {
  const body = (await response.json().catch(() => null)) as { code?: ApiErrorCode } | null;
  return new ApiRequestError(response.status, body?.code ?? 'UNKNOWN');
}

let refreshInFlight: Promise<boolean> | null = null;

/** Exchanges the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      const response = await send('/auth/refresh', { method: 'POST' });
      if (!response.ok) {
        useAuthStore.getState().clear();
        return false;
      }
      useAuthStore.getState().setSession((await response.json()) as AuthTokenResponse);
      return true;
    } catch {
      useAuthStore.getState().clear();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

/** GET with the current access token; on 401 it refreshes once and retries. */
export async function apiGet<T>(path: string, params?: QueryParams): Promise<T> {
  const url = `${path}${toQueryString(params)}`;
  let response = await send(url);
  if (response.status === 401 && (await refreshSession())) response = await send(url);
  if (!response.ok) throw await errorFrom(response);
  return (await response.json()) as T;
}

export type MutationMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * A write with the current access token: JSON bodies, or FormData for uploads.
 * On 401 it refreshes once and retries. Empty responses (204) resolve to undefined.
 */
export async function apiSend<T = void>(
  method: MutationMethod,
  path: string,
  body?: unknown,
): Promise<T> {
  const init: RequestInit = {
    method,
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  };
  let response = await send(path, init);
  if (response.status === 401 && (await refreshSession())) response = await send(path, init);
  if (!response.ok) throw await errorFrom(response);
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function login(email: string, password: string): Promise<void> {
  const response = await send('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw await errorFrom(response);
  useAuthStore.getState().setSession((await response.json()) as AuthTokenResponse);
}

export async function logout(): Promise<void> {
  await send('/auth/logout', { method: 'POST' }).catch(() => undefined);
  useAuthStore.getState().clear();
}
