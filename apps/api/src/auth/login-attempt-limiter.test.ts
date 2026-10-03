import { describe, expect, it } from 'vitest';
import { LOGIN_FAILURE_LIMIT } from './auth.constants.js';
import { LoginAttemptLimiter } from './login-attempt-limiter.js';

describe('LoginAttemptLimiter', () => {
  const key = '127.0.0.1|user@example.com';

  it('blocks after the maximum number of recent failures', () => {
    const limiter = new LoginAttemptLimiter();
    for (let i = 0; i < LOGIN_FAILURE_LIMIT.maxFailures; i++) {
      limiter.assertAllowed(key, 1_000);
      limiter.recordFailure(key, 1_000);
    }
    expect(() => limiter.assertAllowed(key, 1_000)).toThrow(/Too many/);
  });

  it('forgets failures outside the window', () => {
    const limiter = new LoginAttemptLimiter();
    for (let i = 0; i < LOGIN_FAILURE_LIMIT.maxFailures; i++) limiter.recordFailure(key, 0);
    expect(() => limiter.assertAllowed(key, LOGIN_FAILURE_LIMIT.windowMs + 1)).not.toThrow();
  });

  it('clears failures after a successful login and keeps keys separate', () => {
    const limiter = new LoginAttemptLimiter();
    for (let i = 0; i < LOGIN_FAILURE_LIMIT.maxFailures; i++) limiter.recordFailure(key, 0);
    expect(() => limiter.assertAllowed('127.0.0.1|other@example.com', 0)).not.toThrow();
    limiter.reset(key);
    expect(() => limiter.assertAllowed(key, 0)).not.toThrow();
  });
});
