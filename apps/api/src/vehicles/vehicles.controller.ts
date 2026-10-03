import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthPrincipal, Page, Vehicle } from '@dealership/types';
import type { Request } from 'express';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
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
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Body(new ZodValidationPipe(createVehicleSchema)) body: CreateVehicleInput,
    @Req() req: Request,
  ): Promise<Vehicle> {
    return this.vehicles.create(tenant.dealershipId, body, {
      userId: principal.userId,
      ipAddress: req.ip,
    });
  }

  @Patch(':id')
  @RequirePermissions('inventory:manage')
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateVehicleSchema)) body: UpdateVehicleInput,
    @Req() req: Request,
  ): Promise<Vehicle> {
    return this.vehicles.update(tenant.dealershipId, id, body, {
      userId: principal.userId,
      ipAddress: req.ip,
    });
  }
}
