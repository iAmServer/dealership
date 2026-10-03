import { Controller, Get } from '@nestjs/common';
import type { DealershipSummary } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { DealershipsService } from './dealerships.service.js';

@Controller('dealership')
export class DealershipsController {
  constructor(private readonly dealerships: DealershipsService) {}

  /** The caller's own dealership (or the one a SUPER_ADMIN selected). */
  @Get()
  @RequirePermissions('dealership:read')
  current(@CurrentTenant() tenant: TenantContext): Promise<DealershipSummary> {
    return this.dealerships.get(tenant.dealershipId);
  }
}
