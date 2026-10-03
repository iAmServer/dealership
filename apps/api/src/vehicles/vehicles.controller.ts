import { Controller, Get, Param, Query } from '@nestjs/common';
import type { Page, Vehicle } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { vehicleListSchema, type VehicleListParams } from './vehicles.schemas.js';
import { VehiclesService } from './vehicles.service.js';

@Controller('vehicles')
@RequirePermissions('inventory:read')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Get()
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(vehicleListSchema)) query: VehicleListParams,
  ): Promise<Page<Vehicle>> {
    return this.vehicles.list(tenant.dealershipId, query);
  }

  @Get(':id')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<Vehicle> {
    return this.vehicles.get(tenant.dealershipId, id);
  }
}
