import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error.js';
import { LOGIN_FAILURE_LIMIT } from './auth.constants.js';

/**
 * Counts *failed* logins per client address and email, and clears them on
 * success, so a user signing in on several devices is never locked out while
 * password guessing is. In-memory, so per API instance; it moves to Redis when
 * the API is scaled out.
 */
@Injectable()
export class LoginAttemptLimiter {
  private readonly failures = new Map<string, number[]>();

  assertAllowed(key: string, now = Date.now()): void {
    if (this.recent(key, now).length >= LOGIN_FAILURE_LIMIT.maxFailures) {
      throw new HttpException(
        apiError('RATE_LIMITED', 'Too many failed login attempts. Try again later.'),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  recordFailure(key: string, now = Date.now()): void {
    this.failures.set(key, [...this.recent(key, now), now]);
    if (this.failures.size > 10_000) this.pruneAll(now);
  }

  reset(key: string): void {
    this.failures.delete(key);
  }

  private recent(key: string, now: number): number[] {
    const windowStart = now - LOGIN_FAILURE_LIMIT.windowMs;
    return (this.failures.get(key) ?? []).filter((time) => time > windowStart);
  }

  private pruneAll(now: number): void {
    for (const key of this.failures.keys()) {
      const recent = this.recent(key, now);
      if (recent.length) this.failures.set(key, recent);
      else this.failures.delete(key);
    }
  }
}
