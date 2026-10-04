import { Inject, Injectable } from '@nestjs/common';
import { NOTIFICATION_JOB_OPTIONS } from '@dealership/config';
import { createNotification, type NotificationInput } from '@dealership/database';
import type { NotificationJob } from '@dealership/types';
import type { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { NOTIFICATIONS_QUEUE } from './notifications.tokens.js';

/**
 * Queues a message to a customer (Stage 9.1). The idempotency key makes a repeated
 * trigger one message; whether it is actually sent (consent, quiet hours, rate
 * limit) is decided by the worker when it runs.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATIONS_QUEUE) private readonly queue: Queue<NotificationJob>,
  ) {}

  async enqueue(dealershipId: string, input: NotificationInput): Promise<string> {
    const { notification, created } = await createNotification(this.prisma, dealershipId, input);
    if (created)
      await this.queue.add(
        'send',
        { notificationId: notification.id },
        // The job id dedupes again at the queue, should the row be re-queued.
        { ...NOTIFICATION_JOB_OPTIONS, jobId: notification.id },
      );
    return notification.id;
  }
}
