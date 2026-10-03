import { Controller, Get, Param, Query } from '@nestjs/common';
import type { LeadListItem, Page } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { leadListSchema, type LeadListParams } from './leads.schemas.js';
import { LeadsService } from './leads.service.js';

@Controller('leads')
@RequirePermissions('leads:read')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(leadListSchema)) query: LeadListParams,
  ): Promise<Page<LeadListItem>> {
    return this.leads.list(tenant.dealershipId, query);
  }

  @Get(':id')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<LeadListItem> {
    return this.leads.get(tenant.dealershipId, id);
  }
}
