import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { hasPermission } from '@dealership/config';
import type { ApiEnv } from '@dealership/config/node';
import type { UserRole } from '@dealership/database';
import type {
  EscalationSettings,
  HandoffDepartment,
  IntegrationStatus,
  UpdateEscalationRequest,
} from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Escalation rules (Stage 8.3): a handoff to a department is assigned to that
 * department's chosen staff member, if they are still active and can read conversations.
 */
@Injectable()
export class EscalationService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async settings(dealershipId: string): Promise<EscalationSettings> {
    const rules = await this.prisma.escalationRule.findMany({ where: { dealershipId } });
    return {
      assignees: Object.fromEntries(rules.map((r) => [r.department, r.assigneeUserId])),
    };
  }

  async update(dealershipId: string, input: UpdateEscalationRequest): Promise<EscalationSettings> {
    const entries = Object.entries(input.assignees) as [HandoffDepartment, string | null][];
    for (const [, userId] of entries) if (userId) await this.assertCanHandle(dealershipId, userId);
    await this.prisma.$transaction(
      entries.map(([department, assigneeUserId]) =>
        assigneeUserId
          ? this.prisma.escalationRule.upsert({
              where: { dealershipId_department: { dealershipId, department } },
              create: { dealershipId, department, assigneeUserId },
              update: { assigneeUserId },
            })
          : this.prisma.escalationRule.deleteMany({ where: { dealershipId, department } }),
      ),
    );
    return this.settings(dealershipId);
  }

  /** The staff member a department's handoff goes to, or undefined. */
  async assigneeFor(
    dealershipId: string,
    department: HandoffDepartment,
  ): Promise<string | undefined> {
    const rule = await this.prisma.escalationRule.findUnique({
      where: { dealershipId_department: { dealershipId, department } },
      include: { assignee: { select: { isActive: true, role: true } } },
    });
    if (
      !rule?.assignee.isActive ||
      !hasPermission(rule.assignee.role as UserRole, 'conversations:read')
    )
      return undefined;
    return rule.assigneeUserId;
  }

  async integrations(dealershipId: string): Promise<IntegrationStatus> {
    const { provider } = await this.prisma.dealership.findUniqueOrThrow({
      where: { id: dealershipId },
      select: { provider: true },
    });
    return { provider, keyloopEnabled: this.env.KEYLOOP_ENABLED };
  }

  private async assertCanHandle(dealershipId: string, userId: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, dealershipId, isActive: true },
      select: { role: true },
    });
    if (!user || !hasPermission(user.role as UserRole, 'conversations:read'))
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Handoffs can only go to active staff of this dealership', [
          { path: 'assignees', message: 'Not an active staff member who can read conversations' },
        ]),
      );
  }
}
