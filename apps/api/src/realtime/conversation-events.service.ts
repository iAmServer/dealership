import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ConversationEvent } from '@dealership/types';
import type { Redis } from 'ioredis';
import { EVENTS_PUBLISHER, EVENTS_SUBSCRIBER } from './realtime.tokens.js';

const CHANNEL_PREFIX = 'conversation-events:';
type Listener = (event: ConversationEvent) => void;

/**
 * Live conversation events (Stage 8.1) over Redis pub/sub, so every API instance
 * can push them to its own sockets. Channels are per dealership, and listeners
 * only ever receive their own dealership's events.
 */
@Injectable()
export class ConversationEventsService implements OnModuleDestroy {
  private readonly logger = new Logger(ConversationEventsService.name);
  private readonly listeners = new Map<string, Set<Listener>>();
  private subscribed = false;

  constructor(
    @Inject(EVENTS_PUBLISHER) private readonly publisher: Redis,
    @Inject(EVENTS_SUBSCRIBER) private readonly subscriber: Redis,
  ) {}

  /** Never throws: a missed live update must not fail the write that caused it. */
  async publish(event: ConversationEvent): Promise<void> {
    try {
      await this.publisher.publish(CHANNEL_PREFIX + event.dealershipId, JSON.stringify(event));
    } catch (error) {
      this.logger.warn(`Could not publish ${event.type}: ${(error as Error).message}`);
    }
  }

  /** Calls `listener` for each event of the dealership; returns the unsubscribe function. */
  async subscribe(dealershipId: string, listener: Listener): Promise<() => void> {
    await this.ensureSubscribed();
    const set = this.listeners.get(dealershipId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(dealershipId, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(dealershipId);
    };
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([this.publisher.quit(), this.subscriber.quit()]);
  }

  private async ensureSubscribed(): Promise<void> {
    if (this.subscribed) return;
    this.subscribed = true;
    this.subscriber.on('pmessage', (_pattern, channel: string, raw: string) =>
      this.dispatch(channel.slice(CHANNEL_PREFIX.length), raw),
    );
    await this.subscriber.psubscribe(`${CHANNEL_PREFIX}*`);
  }

  private dispatch(dealershipId: string, raw: string): void {
    const listeners = this.listeners.get(dealershipId);
    if (!listeners?.size) return;
    let event: ConversationEvent;
    try {
      event = JSON.parse(raw) as ConversationEvent;
    } catch {
      return;
    }
    // The channel names the dealership; an event claiming another one is dropped.
    if (event.dealershipId !== dealershipId) return;
    for (const listener of listeners) listener(event);
  }
}
