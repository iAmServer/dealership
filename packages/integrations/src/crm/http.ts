import { DealershipProviderError } from '../dealership-provider.js';
import type { RateLimiter } from '../rate-limiter.js';

export interface CrmHttpOptions {
  fetch: typeof fetch;
  limiter: RateLimiter;
  /** Before the one retry of a 429 or 5xx; tests pass 0. */
  retryDelayMs?: number;
  system: string;
}

/**
 * One call to a CRM's REST API (Stage 11.7): within the rate limit, retried once
 * on 429/5xx or a network error. Failures become provider errors the app knows:
 * NOT_FOUND, CONFLICT (a rejected write), or UNAVAILABLE (down, or credentials
 * refused), which the assistant turns into a handoff.
 */
export async function crmRequest<T>(
  options: CrmHttpOptions,
  url: string,
  init: RequestInit,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await options.limiter.acquire();
    let response: Response;
    try {
      response = await options.fetch(url, init);
    } catch (error) {
      if (attempt === 0) {
        await pause(options.retryDelayMs);
        continue;
      }
      throw new DealershipProviderError(
        'UNAVAILABLE',
        `${options.system} is unreachable: ${(error as Error).message}`,
      );
    }
    if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
    if ((response.status === 429 || response.status >= 500) && attempt === 0) {
      const retryAfter = Number(response.headers.get('retry-after')) * 1000;
      await pause(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : options.retryDelayMs,
      );
      continue;
    }
    throw toProviderError(options.system, response.status, await response.text());
  }
}

function toProviderError(system: string, status: number, body: string): DealershipProviderError {
  const detail = body.slice(0, 200);
  if (status === 404) return new DealershipProviderError('NOT_FOUND', `${system}: not found`);
  if (status === 401 || status === 403)
    return new DealershipProviderError('UNAVAILABLE', `${system} refused the credentials`);
  if (status === 400 || status === 409 || status === 422)
    return new DealershipProviderError('CONFLICT', `${system} rejected the request: ${detail}`);
  return new DealershipProviderError('UNAVAILABLE', `${system} returned ${status}`);
}

const pause = (ms = 1000) => new Promise((resolve) => setTimeout(resolve, ms));
