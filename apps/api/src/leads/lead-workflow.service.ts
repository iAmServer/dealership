import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { canTransitionLead, LEAD_ASSIGNEE_ROLES } from '@dealership/config';
import type { AuthPrincipal, LeadActivity, LeadListItem } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { FollowUpsService } from '../follow-ups/follow-ups.service.js';
import { DealershipProviderFactory } from '../integrations/dealership-provider.factory.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LeadActivitiesService, type ActivityInput } from './lead-activities.service.js';
import { assertMayAssign } from './lead-assignment.js';
import type { CreateLeadInput, UpdateLeadInput } from './leads.schemas.js';
import { LeadsService } from './leads.service.js';

/**
 * Lead changes: validates the lifecycle and assignment rules, writes through the
 * dealership provider (the CRM of record), then records the history. A `null`
 * principal is the AI assistant, which never assigns leads.
 */
@Injectable()
export class LeadWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: DealershipProviderFactory,
    private readonly leads: LeadsService,
    private readonly activities: LeadActivitiesService,
    private readonly followUps: FollowUpsService,
  ) {}

  async create(
    dealershipId: string,
    input: CreateLeadInput,
    principal: AuthPrincipal | null,
  ): Promise<LeadListItem> {
    this.assertMayAssign(principal, null, input.assignedUserId);
    if (input.assignedUserId) await this.assertAssignable(dealershipId, input.assignedUserId);
    const provider = await this.providers.forDealership(dealershipId);
    const lead = await provider.createLead(input);
    await this.activities.record(dealershipId, lead.id, principal?.userId ?? null, [
      { type: 'CREATED', toValue: lead.status },
      ...(lead.assignedUserId ? [{ type: 'ASSIGNED' as const, toValue: lead.assignedUserId }] : []),
    ]);
    await this.followUps.trigger(dealershipId, {
      trigger: 'NEW_LEAD',
      subjectId: lead.id,
      customerId: lead.customerId,
    });
    return this.leads.get(dealershipId, lead.id);
  }

  async update(
    dealershipId: string,
    leadId: string,
    input: UpdateLeadInput,
    principal: AuthPrincipal | null,
  ): Promise<LeadListItem> {
    const current = await this.prisma.lead.findFirst({ where: { id: leadId, dealershipId } });
    if (!current) throw notFound('Lead');
    if (
      input.status &&
      input.status !== current.status &&
      !canTransitionLead(current.status, input.status)
    ) {
      throw new ConflictException(
        apiError(
          'LEAD_INVALID_TRANSITION',
          `A ${current.status} lead can't become ${input.status}`,
        ),
      );
    }
    if (input.assignedUserId !== undefined) {
      this.assertMayAssign(principal, current.assignedUserId, input.assignedUserId);
      if (input.assignedUserId) await this.assertAssignable(dealershipId, input.assignedUserId);
    }
    const provider = await this.providers.forDealership(dealershipId);
    await provider.updateLead(leadId, input);
    await this.activities.record(
      dealershipId,
      leadId,
      principal?.userId ?? null,
      changes(current, input),
    );
    return this.leads.get(dealershipId, leadId);
  }

  async addNote(
    dealershipId: string,
    leadId: string,
    note: string,
    principal: AuthPrincipal | null,
  ): Promise<LeadActivity> {
    await this.leads.get(dealershipId, leadId);
    await this.activities.record(dealershipId, leadId, principal?.userId ?? null, [
      { type: 'NOTE_ADDED', note },
    ]);
    const [latest] = await this.activities.list(dealershipId, leadId);
    return latest!;
  }

  private assertMayAssign(
    principal: AuthPrincipal | null,
    current: string | null | undefined,
    next: string | null | undefined,
  ): void {
    if (principal) assertMayAssign(principal, current, next);
    else if (next !== undefined && next !== current)
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'The assistant cannot assign leads'),
      );
  }

  /** Leads go to active sales staff of the same dealership. */
  private async assertAssignable(dealershipId: string, userId: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, dealershipId, isActive: true, role: { in: [...LEAD_ASSIGNEE_ROLES] } },
      select: { id: true },
    });
    if (!user) {
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'Leads can only be assigned to active sales staff', [
          { path: 'assignedUserId', message: 'Not an active sales user in this dealership' },
        ]),
      );
    }
  }
}

type LeadSnapshot = { status: string; assignedUserId: string | null; vehicleId: string | null };

function changes(current: LeadSnapshot, input: UpdateLeadInput): ActivityInput[] {
  const entries: ActivityInput[] = [];
  if (input.status !== undefined && input.status !== current.status) {
    entries.push({ type: 'STATUS_CHANGED', fromValue: current.status, toValue: input.status });
  }
  if (input.assignedUserId !== undefined && input.assignedUserId !== current.assignedUserId) {
    entries.push({
      type: 'ASSIGNED',
      fromValue: current.assignedUserId,
      toValue: input.assignedUserId,
    });
  }
  if (input.vehicleId !== undefined && input.vehicleId !== current.vehicleId) {
    entries.push({
      type: 'VEHICLE_CHANGED',
      fromValue: current.vehicleId,
      toValue: input.vehicleId,
    });
  }
  return entries;
}
