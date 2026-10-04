import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { hasPermission } from '@dealership/config';
import type {
  AppointmentListItem,
  AppointmentOutcome,
  AppointmentSlot,
  AuthPrincipal,
} from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { DealershipProviderFactory } from '../integrations/dealership-provider.factory.js';
import { FollowUpsService } from '../follow-ups/follow-ups.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AvailabilityInput, BookAppointmentInput } from './appointments.schemas.js';
import { AppointmentsService } from './appointments.service.js';

/**
 * Availability and booking through the dealership provider. Only a provider-confirmed
 * booking is reported as booked (SPEC §28: never claim success without confirmation).
 */
@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: DealershipProviderFactory,
    private readonly appointments: AppointmentsService,
    private readonly followUps: FollowUpsService,
  ) {}

  async availability(dealershipId: string, query: AvailabilityInput): Promise<AppointmentSlot[]> {
    const provider = await this.providers.forDealership(dealershipId);
    return provider.getAppointments(query);
  }

  async book(
    dealershipId: string,
    input: BookAppointmentInput,
    principal: AuthPrincipal | null,
  ): Promise<AppointmentListItem> {
    assertMayBook(principal, input.type);
    const provider = await this.providers.forDealership(dealershipId);
    if (input.vehicleId) {
      const vehicle = await provider.getVehicle(input.vehicleId);
      if (vehicle && input.type === 'TEST_DRIVE' && vehicle.status !== 'AVAILABLE') {
        throw new ConflictException(
          apiError(
            'CONFLICT',
            `This vehicle is ${vehicle.status.toLowerCase()} and can't be test driven`,
          ),
        );
      }
    }
    if (input.customerVehicleId)
      await this.assertOwnedBy(dealershipId, input.customerVehicleId, input.customerId);
    const appointment = await provider.createAppointment(input);
    return this.appointments.get(dealershipId, appointment.id);
  }

  async reschedule(
    dealershipId: string,
    id: string,
    startsAt: string,
  ): Promise<AppointmentListItem> {
    const provider = await this.providers.forDealership(dealershipId);
    await provider.rescheduleAppointment(id, startsAt);
    return this.appointments.get(dealershipId, id);
  }

  /** Confirmed, completed or no-show, through the provider (the DMS of record). */
  async recordOutcome(
    dealershipId: string,
    id: string,
    outcome: AppointmentOutcome,
  ): Promise<AppointmentListItem> {
    const provider = await this.providers.forDealership(dealershipId);
    await provider.recordAppointmentOutcome(id, outcome);
    const appointment = await this.appointments.get(dealershipId, id);
    if (outcome === 'COMPLETED' && appointment.type === 'TEST_DRIVE')
      await this.followUps.trigger(dealershipId, {
        trigger: 'TEST_DRIVE_COMPLETED',
        subjectId: id,
        customerId: appointment.customerId,
      });
    return appointment;
  }

  async cancel(dealershipId: string, id: string, reason?: string): Promise<AppointmentListItem> {
    const provider = await this.providers.forDealership(dealershipId);
    await provider.cancelAppointment(id, reason);
    return this.appointments.get(dealershipId, id);
  }

  private async assertOwnedBy(
    dealershipId: string,
    customerVehicleId: string,
    customerId: string,
  ): Promise<void> {
    const owned = await this.prisma.customerVehicle.count({
      where: { id: customerVehicleId, customerId, dealershipId },
    });
    if (!owned) {
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', "That vehicle isn't on this customer's file", [
          { path: 'customerVehicleId', message: 'Not owned by the customer' },
        ]),
      );
    }
  }
}

/**
 * Sales staff may book test drives (`test_drives:create`); everything else needs
 * `appointments:manage`. The AI assistant (`null`) books for the customer it is
 * talking to, after they confirmed the time.
 */
export function assertMayBook(
  principal: AuthPrincipal | null,
  type: BookAppointmentInput['type'],
): void {
  const allowed = principal
    ? hasPermission(principal.role, 'appointments:manage') ||
      (type === 'TEST_DRIVE' && hasPermission(principal.role, 'test_drives:create'))
    : true;
  if (allowed) return;
  throw new ForbiddenException(
    apiError('AUTH_FORBIDDEN', 'You do not have permission to book this appointment'),
  );
}
