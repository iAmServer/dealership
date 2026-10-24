import { Inject, Module, OnModuleDestroy } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/api-env.js';
import { AIModule } from '../ai/ai.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';
import { ChatSessionService } from './chat-session.service.js';
import { ChatWidgetController } from './chat-widget.controller.js';
import { ChatWidgetService } from './chat-widget.service.js';
import { ChatController } from './chat.controller.js';
import { ChatGateway } from './chat.gateway.js';
import { CHAT_LIMITS, CHAT_REDIS, DEFAULT_CHAT_LIMITS } from './chat.tokens.js';

/** Public web chat (widget sessions and messages) and its admin settings. Calls: VoiceModule. */
@Module({
  imports: [ConversationsModule, AIModule],
  controllers: [ChatController, ChatWidgetController],
  providers: [
    ChatSessionService,
    ChatGateway,
    ChatWidgetService,
    ChatRateLimiter,
    {
      provide: CHAT_REDIS,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 }),
    },
    { provide: CHAT_LIMITS, useValue: DEFAULT_CHAT_LIMITS },
  ],
  exports: [ChatSessionService],
})
export class ChatModule implements OnModuleDestroy {
  constructor(@Inject(CHAT_REDIS) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}
