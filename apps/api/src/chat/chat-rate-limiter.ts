import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { apiError } from '../common/api-error.js';
import { CHAT_LIMITS, CHAT_REDIS, type ChatLimits } from './chat.tokens.js';
import { milliseconds } from 'date-fns';

const HOUR_MS = milliseconds({ hours: 1 });
const MINUTE_MS = milliseconds({ minutes: 1 });
const DAY_MS = milliseconds({ days: 1 });

/**
 * Fixed-window counters in Redis, so limits hold across API instances. The public
 * chat endpoints are anonymous, so this is what stops abuse (and runaway LLM cost).
 */
@Injectable()
export class ChatRateLimiter {
  constructor(
    @Inject(CHAT_REDIS) private readonly redis: Redis,
    @Inject(CHAT_LIMITS) private readonly limits: ChatLimits,
  ) {}

  async assertSessionAllowed(clientIp: string): Promise<void> {
    await this.consume(`session:${clientIp}`, HOUR_MS, this.limits.sessionsPerHour);
  }

  async assertMessageAllowed(sessionId: string): Promise<void> {
    await this.consume(`message:m:${sessionId}`, MINUTE_MS, this.limits.messagesPerMinute);
    await this.consume(`message:d:${sessionId}`, DAY_MS, this.limits.messagesPerDay);
  }

  private async consume(key: string, windowMs: number, limit: number): Promise<void> {
    const window = Math.floor(Date.now() / windowMs);
    const redisKey = `${this.limits.keyPrefix}:${key}:${window}`;
    const [[, count]] = (await this.redis
      .multi()
      .incr(redisKey)
      .pexpire(redisKey, windowMs)
      .exec()) as [[Error | null, number]];
    if (count > limit)
      throw new HttpException(
        apiError('RATE_LIMITED', 'Too many messages. Please wait a moment.'),
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }
}
