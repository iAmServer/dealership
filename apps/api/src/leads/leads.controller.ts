import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { AuthPrincipal, LeadActivity, LeadListItem, Page } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { LeadActivitiesService } from './lead-activities.service.js';
import { LeadWorkflowService } from './lead-workflow.service.js';
import {
  addLeadNoteSchema,
  createLeadSchema,
  leadListSchema,
  updateLeadSchema,
  type CreateLeadInput,
  type LeadListParams,
  type UpdateLeadInput,
} from './leads.schemas.js';
import { LeadsService } from './leads.service.js';

@Controller('leads')
export class LeadsController {
  constructor(
    private readonly leads: LeadsService,
    private readonly workflow: LeadWorkflowService,
    private readonly activities: LeadActivitiesService,
  ) {}

  @Get()
  @RequirePermissions('leads:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(leadListSchema)) query: LeadListParams,
  ): Promise<Page<LeadListItem>> {
    return this.leads.list(tenant.dealershipId, query);
  }

  @Get(':id')
  @RequirePermissions('leads:read')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<LeadListItem> {
    return this.leads.get(tenant.dealershipId, id);
  }

  @Get(':id/activity')
  @RequirePermissions('leads:read')
  async activity(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<LeadActivity[]> {
    await this.leads.get(tenant.dealershipId, id);
    return this.activities.list(tenant.dealershipId, id);
  }

  @Post()
  @RequirePermissions('leads:manage')
  @Audited('lead.created', 'Lead')
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Body(new ZodValidationPipe(createLeadSchema)) body: CreateLeadInput,
  ): Promise<LeadListItem> {
    return this.workflow.create(tenant.dealershipId, body, principal);
  }

  @Patch(':id')
  @RequirePermissions('leads:manage')
  @Audited('lead.updated', 'Lead')
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateLeadSchema)) body: UpdateLeadInput,
  ): Promise<LeadListItem> {
    return this.workflow.update(tenant.dealershipId, id, body, principal);
  }

  @Post(':id/notes')
  @HttpCode(201)
  @RequirePermissions('leads:manage')
  @Audited('lead.note_added', 'Lead')
  addNote(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(addLeadNoteSchema)) body: { note: string },
  ): Promise<LeadActivity> {
    return this.workflow.addNote(tenant.dealershipId, id, body.note, principal);
  }
}
