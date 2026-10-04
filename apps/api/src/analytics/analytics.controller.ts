import { Controller, Get, Param, Query } from '@nestjs/common';
import type { AIRunDetail, AIRunListItem, AnalyticsOverview, Page } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { AIRunsService } from './ai-runs.service.js';
import {
  aiRunListSchema,
  overviewSchema,
  type AIRunListParams,
  type OverviewParams,
} from './analytics.schemas.js';
import { AnalyticsService } from './analytics.service.js';

@Controller()
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly runs: AIRunsService,
  ) {}

  @Get('analytics/overview')
  @RequirePermissions('analytics:read')
  overview(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(overviewSchema)) query: OverviewParams,
  ): Promise<AnalyticsOverview> {
    return this.analytics.overview(tenant.dealershipId, query.days);
  }

  @Get('ai/runs')
  @RequirePermissions('analytics:read')
  listRuns(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(aiRunListSchema)) query: AIRunListParams,
  ): Promise<Page<AIRunListItem>> {
    return this.runs.list(tenant.dealershipId, query);
  }

  @Get('ai/runs/:id')
  @RequirePermissions('analytics:read')
  getRun(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<AIRunDetail> {
    return this.runs.get(tenant.dealershipId, id);
  }
}
