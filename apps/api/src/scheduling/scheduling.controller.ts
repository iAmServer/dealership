import { Body, Controller, Get, Put } from '@nestjs/common';
import type { SchedulingSettings } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { updateSchedulingSchema, type UpdateSchedulingInput } from './scheduling.schemas.js';
import { SchedulingService } from './scheduling.service.js';

@Controller('scheduling/settings')
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get()
  @RequirePermissions('appointments:read')
  get(@CurrentTenant() tenant: TenantContext): Promise<SchedulingSettings> {
    return this.scheduling.settings(tenant.dealershipId);
  }

  @Put()
  @RequirePermissions('dealership:manage')
  @Audited('scheduling.updated', 'Dealership')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(updateSchedulingSchema)) body: UpdateSchedulingInput,
  ): Promise<SchedulingSettings> {
    return this.scheduling.update(tenant.dealershipId, body);
  }
}
