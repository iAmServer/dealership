import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { Page, ServiceRecord, ServiceRequestListItem } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { ServiceHistoryService } from './service-history.service.js';
import {
  createServiceRequestSchema,
  serviceHistorySchema,
  serviceRequestListSchema,
  updateServiceRequestSchema,
  type CreateServiceRequestInput,
  type ServiceHistoryQuery,
  type ServiceRequestListParams,
  type UpdateServiceRequestInput,
} from './service-requests.schemas.js';
import { ServiceRequestsService } from './service-requests.service.js';

@Controller('service-requests')
export class ServiceRequestsController {
  constructor(private readonly requests: ServiceRequestsService) {}

  @Get()
  @RequirePermissions('service:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(serviceRequestListSchema)) query: ServiceRequestListParams,
  ): Promise<Page<ServiceRequestListItem>> {
    return this.requests.list(tenant.dealershipId, query);
  }

  @Get(':id')
  @RequirePermissions('service:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<ServiceRequestListItem> {
    return this.requests.get(tenant.dealershipId, id);
  }

  @Post()
  @RequirePermissions('service:manage')
  @Audited('service_request.created', 'ServiceRequest')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createServiceRequestSchema)) body: CreateServiceRequestInput,
  ): Promise<ServiceRequestListItem> {
    return this.requests.create(tenant.dealershipId, body);
  }

  @Patch(':id')
  @RequirePermissions('service:manage')
  @Audited('service_request.updated', 'ServiceRequest')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateServiceRequestSchema)) body: UpdateServiceRequestInput,
  ): Promise<ServiceRequestListItem> {
    return this.requests.update(tenant.dealershipId, id, body);
  }
}

@Controller('service-history')
export class ServiceHistoryController {
  constructor(private readonly history: ServiceHistoryService) {}

  /** By customer vehicle, or across all of a customer's vehicles; newest first. */
  @Get()
  @RequirePermissions('service:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(serviceHistorySchema)) query: ServiceHistoryQuery,
  ): Promise<ServiceRecord[]> {
    return this.history.history(tenant.dealershipId, query);
  }
}
