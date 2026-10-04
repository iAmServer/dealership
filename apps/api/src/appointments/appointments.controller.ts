import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { AppointmentListItem, AppointmentSlot, AuthPrincipal, Page } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  appointmentListSchema,
  availabilitySchema,
  bookAppointmentSchema,
  cancelSchema,
  outcomeSchema,
  type OutcomeInput,
  rescheduleSchema,
  type AppointmentListParams,
  type AvailabilityInput,
  type BookAppointmentInput,
} from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';
import { BookingService } from './booking.service.js';

@Controller('appointments')
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly booking: BookingService,
  ) {}

  @Get()
  @RequirePermissions('appointments:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(appointmentListSchema)) query: AppointmentListParams,
  ): Promise<Page<AppointmentListItem>> {
    return this.appointments.list(tenant.dealershipId, query);
  }

  /** Open slots. Declared before `:id`. */
  @Get('availability')
  @RequirePermissions('appointments:read')
  availability(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(availabilitySchema)) query: AvailabilityInput,
  ): Promise<AppointmentSlot[]> {
    return this.booking.availability(tenant.dealershipId, query);
  }

  @Get(':id')
  @RequirePermissions('appointments:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<AppointmentListItem> {
    return this.appointments.get(tenant.dealershipId, id);
  }

  /** Test drives need `test_drives:create`; other types need `appointments:manage` (checked in BookingService). */
  @Post()
  @RequirePermissions('appointments:read')
  @Audited('appointment.created', 'Appointment')
  book(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Body(new ZodValidationPipe(bookAppointmentSchema)) body: BookAppointmentInput,
  ): Promise<AppointmentListItem> {
    return this.booking.book(tenant.dealershipId, body, principal);
  }

  @Post(':id/reschedule')
  @HttpCode(200)
  @RequirePermissions('appointments:manage')
  @Audited('appointment.rescheduled', 'Appointment')
  reschedule(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(rescheduleSchema)) body: { startsAt: string },
  ): Promise<AppointmentListItem> {
    return this.booking.reschedule(tenant.dealershipId, id, body.startsAt);
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermissions('appointments:manage')
  @Audited('appointment.status_changed', 'Appointment')
  recordOutcome(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(outcomeSchema)) body: OutcomeInput,
  ): Promise<AppointmentListItem> {
    return this.booking.recordOutcome(tenant.dealershipId, id, body.status);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('appointments:manage')
  @Audited('appointment.cancelled', 'Appointment')
  cancel(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cancelSchema)) body: { reason?: string },
  ): Promise<AppointmentListItem> {
    return this.booking.cancel(tenant.dealershipId, id, body.reason);
  }
}
