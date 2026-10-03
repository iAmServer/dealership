import { Controller, Get, Query } from '@nestjs/common';
import type { InventoryFilters, Vehicle, VehicleComparison } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { compareSchema, inventorySearchSchema } from './inventory.schemas.js';
import { InventoryService } from './inventory.service.js';

@Controller('inventory')
@RequirePermissions('inventory:read')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('search')
  search(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(inventorySearchSchema)) filters: InventoryFilters,
  ): Promise<Vehicle[]> {
    return this.inventory.search(tenant.dealershipId, filters);
  }

  @Get('compare')
  compare(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(compareSchema)) query: { ids: string[] },
  ): Promise<VehicleComparison> {
    return this.inventory.compare(tenant.dealershipId, query.ids);
  }
}
