import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type { Page, Vehicle, VehicleFloorPrice } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  createVehicleSchema,
  floorPriceSchema,
  updateVehicleSchema,
  vehicleListSchema,
  type CreateVehicleInput,
  type FloorPriceInput,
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

  @Get(':id/floor-price')
  @RequirePermissions('inventory:manage')
  floorPrice(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<VehicleFloorPrice> {
    return this.vehicles.floorPrice(tenant.dealershipId, id);
  }

  @Put(':id/floor-price')
  @RequirePermissions('inventory:manage')
  @Audited('vehicle.floor_price_updated', 'Vehicle')
  setFloorPrice(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(floorPriceSchema)) body: FloorPriceInput,
  ): Promise<VehicleFloorPrice> {
    return this.vehicles.setFloorPrice(tenant.dealershipId, id, body);
  }
}
