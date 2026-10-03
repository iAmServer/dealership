import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { Page, Vehicle } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  createVehicleSchema,
  updateVehicleSchema,
  vehicleListSchema,
  type CreateVehicleInput,
  type UpdateVehicleInput,
  type VehicleListParams,
} from './vehicles.schemas.js';
import { VehiclesService } from './vehicles.service.js';

@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Get()
  @RequirePermissions('inventory:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(vehicleListSchema)) query: VehicleListParams,
  ): Promise<Page<Vehicle>> {
    return this.vehicles.list(tenant.dealershipId, query);
  }

  @Get(':id')
  @RequirePermissions('inventory:read')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<Vehicle> {
    return this.vehicles.get(tenant.dealershipId, id);
  }

  @Post()
  @RequirePermissions('inventory:manage')
  @Audited('vehicle.created', 'Vehicle')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createVehicleSchema)) body: CreateVehicleInput,
  ): Promise<Vehicle> {
    return this.vehicles.create(tenant.dealershipId, body);
  }

  @Patch(':id')
  @RequirePermissions('inventory:manage')
  @Audited('vehicle.updated', 'Vehicle')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateVehicleSchema)) body: UpdateVehicleInput,
  ): Promise<Vehicle> {
    return this.vehicles.update(tenant.dealershipId, id, body);
  }
}
