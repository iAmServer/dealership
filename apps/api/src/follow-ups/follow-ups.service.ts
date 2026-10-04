import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_FOLLOW_UP_RULES,
  DEFAULT_FOLLOW_UP_TEMPLATES,
  FOLLOW_UP_JOB_OPTIONS,
  FOLLOW_UP_TRIGGERS,
  unknownPlaceholders,
} from '@dealership/config';
import { Prisma, triggerFollowUp, type FollowUpTriggerInput } from '@dealership/database';
import type {
  FollowUpRuleView,
  FollowUpTemplates,
  FollowUpTrigger,
  NotificationListItem,
} from '@dealership/types';
import type { Queue } from 'bullmq';
import { differenceInMilliseconds } from 'date-fns';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FOLLOW_UP_QUEUE } from './follow-ups.tokens.js';
import type { UpdateFollowUpRuleInput } from './follow-ups.schemas.js';

/**
 * Follow-up rules and triggers (Stage 9.2, ADR-0006). Triggering never fails the
 * action that caused it (a lead saved, a test drive completed): it is logged instead.
 */
@Injectable()
export class FollowUpsService {
  private readonly logger = new Logger(FollowUpsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FOLLOW_UP_QUEUE) private readonly queue: Queue,
  ) {}

  async trigger(dealershipId: string, input: FollowUpTriggerInput): Promise<void> {
    try {
      const followUp = await triggerFollowUp(this.prisma, dealershipId, input);
      if (followUp)
        await this.queue.add(
          'run',
          { followUpId: followUp.id },
          {
            ...FOLLOW_UP_JOB_OPTIONS,
            jobId: followUp.id,
            delay: Math.max(0, differenceInMilliseconds(followUp.scheduledFor, new Date())),
          },
        );
    } catch (error) {
      this.logger.error(`Follow-up ${input.trigger} for ${input.subjectId} failed`, error as Error);
    }
  }

  async rules(dealershipId: string): Promise<FollowUpRuleView[]> {
    const rows = await this.prisma.followUpRule.findMany({ where: { dealershipId } });
    return FOLLOW_UP_TRIGGERS.map((trigger) => {
      const row = rows.find((r) => r.trigger === trigger);
      return {
        trigger,
        enabled: row?.enabled ?? false,
        delayMinutes: row?.delayMinutes ?? DEFAULT_FOLLOW_UP_RULES[trigger].delayMinutes,
        maxAttempts: row?.maxAttempts ?? DEFAULT_FOLLOW_UP_RULES[trigger].maxAttempts,
        channel: row?.channel ?? 'SMS',
        useAssistant: row?.useAssistant ?? false,
        templates: (row?.templates as FollowUpTemplates | null) ?? null,
        defaults: DEFAULT_FOLLOW_UP_TEMPLATES[trigger],
      };
    });
  }

  async updateRule(
    dealershipId: string,
    userId: string,
    trigger: FollowUpTrigger,
    input: UpdateFollowUpRuleInput,
  ): Promise<FollowUpRuleView[]> {
    const unknown = Object.values(input.templates ?? {}).flatMap((t) =>
      t ? unknownPlaceholders(t.subject + t.body) : [],
    );
    if (unknown.length)
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', `Unknown placeholders: ${unknown.join(', ')}`, [
          { path: 'templates', message: `Unknown placeholder {${unknown[0]}}` },
        ]),
      );
    const { templates, ...fields } = input;
    const data = {
      ...fields,
      ...(templates !== undefined && { templates: templates ?? Prisma.DbNull }),
      updatedById: userId,
    };
    await this.prisma.followUpRule.upsert({
      where: { dealershipId_trigger: { dealershipId, trigger } },
      create: { dealershipId, trigger, ...DEFAULT_FOLLOW_UP_RULES[trigger], ...data },
      update: data,
    });
    return this.rules(dealershipId);
  }

  /** The latest outgoing messages, so staff see what went out and what was blocked. */
  async recentMessages(dealershipId: string): Promise<NotificationListItem[]> {
    const rows = await this.prisma.notification.findMany({
      where: { dealershipId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { customer: { select: { firstName: true, lastName: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      channel: row.channel,
      purpose: row.purpose,
      status: row.status,
      blockReason: (row.blockReason as NotificationListItem['blockReason']) ?? undefined,
      customerId: row.customerId ?? undefined,
      customerName: row.customer ? `${row.customer.firstName} ${row.customer.lastName}` : undefined,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString(),
    }));
  }
}
