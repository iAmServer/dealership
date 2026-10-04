import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { QUEUES } from '@dealership/config';
import type { ApiEnv } from '@dealership/config/node';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/api-env.js';
import { ConsentController } from './consent.controller.js';
import { ConsentService } from './consent.service.js';
import { InboundSmsController } from './inbound-sms.controller.js';
import { LeadDeliveryService } from './lead-delivery.service.js';
import { NotificationsService } from './notifications.service.js';
import { NOTIFICATIONS_QUEUE, NOTIFICATIONS_REDIS } from './notifications.tokens.js';

/** Outgoing messages, consent and opt-outs (Stage 9.1, SPEC §35). */
@Module({
  controllers: [ConsentController, InboundSmsController],
  providers: [
    ConsentService,
    NotificationsService,
    LeadDeliveryService,
    {
      provide: NOTIFICATIONS_REDIS,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null }),
    },
    {
      provide: NOTIFICATIONS_QUEUE,
      inject: [NOTIFICATIONS_REDIS],
      useFactory: (connection: Redis) => new Queue(QUEUES.notifications, { connection }),
    },
  ],
  exports: [NotificationsService, ConsentService, LeadDeliveryService],
})
export class NotificationsModule implements OnModuleDestroy {
  constructor(
    @Inject(NOTIFICATIONS_QUEUE) private readonly queue: Queue,
    @Inject(NOTIFICATIONS_REDIS) private readonly redis: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.redis.quit();
  }
}
