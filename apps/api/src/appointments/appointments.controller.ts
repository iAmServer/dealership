import { Controller, Get, Param, Query } from '@nestjs/common';
import type { AppointmentListItem, Page } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { appointmentListSchema, type AppointmentListParams } from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';

@Controller('appointments')
@RequirePermissions('appointments:read')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(appointmentListSchema)) query: AppointmentListParams,
  ): Promise<Page<AppointmentListItem>> {
    return this.appointments.list(tenant.dealershipId, query);
  }

  @Get(':id')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<AppointmentListItem> {
    return this.appointments.get(tenant.dealershipId, id);
  }
}
