/** Redis connection for chat rate limits. */
export const CHAT_REDIS = Symbol('CHAT_REDIS');
/** Rate limits; tests override them. */
export const CHAT_LIMITS = Symbol('CHAT_LIMITS');

export interface ChatLimits {
  /** New chat sessions per client address per hour. */
  sessionsPerHour: number;
  /** Messages per session per minute, and per day. */
  messagesPerMinute: number;
  messagesPerDay: number;
  /** Redis key prefix, so tests never share counters with each other or with a running API. */
  keyPrefix: string;
}

export const DEFAULT_CHAT_LIMITS: ChatLimits = {
  sessionsPerHour: 60,
  messagesPerMinute: 12,
  messagesPerDay: 300,
  keyPrefix: 'ratelimit:chat',
};
