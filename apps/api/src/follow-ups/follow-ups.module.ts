import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { QUEUES } from '@dealership/config';
import type { ApiEnv } from '@dealership/config/node';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/api-env.js';
import { FollowUpsController } from './follow-ups.controller.js';
import { FollowUpsService } from './follow-ups.service.js';
import { FOLLOW_UP_QUEUE, FOLLOW_UP_REDIS } from './follow-ups.tokens.js';

/** Follow-up rules, triggers and the `follow-up` queue (Stage 9.2). */
@Module({
  controllers: [FollowUpsController],
  providers: [
    FollowUpsService,
    {
      provide: FOLLOW_UP_REDIS,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null }),
    },
    {
      provide: FOLLOW_UP_QUEUE,
      inject: [FOLLOW_UP_REDIS],
      useFactory: (connection: Redis) => new Queue(QUEUES.followUp, { connection }),
    },
  ],
  exports: [FollowUpsService],
})
export class FollowUpsModule implements OnModuleDestroy {
  constructor(
    @Inject(FOLLOW_UP_QUEUE) private readonly queue: Queue,
    @Inject(FOLLOW_UP_REDIS) private readonly redis: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.redis.quit();
  }
}
