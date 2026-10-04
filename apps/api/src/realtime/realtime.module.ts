import { Global, Module } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/api-env.js';
import { ConversationEventsService } from './conversation-events.service.js';
import { EVENTS_PUBLISHER, EVENTS_SUBSCRIBER } from './realtime.tokens.js';

const connect = (env: ApiEnv) => new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 });

/** Live events shared by the chat widget and staff sockets. A subscriber needs its own connection. */
@Global()
@Module({
  providers: [
    ConversationEventsService,
    { provide: EVENTS_PUBLISHER, inject: [API_ENV], useFactory: connect },
    { provide: EVENTS_SUBSCRIBER, inject: [API_ENV], useFactory: connect },
  ],
  exports: [ConversationEventsService],
})
export class RealtimeModule {}
