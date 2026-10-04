import { ConflictException, Injectable } from '@nestjs/common';
import {
  ToolError,
  type BookedAppointment,
  type BookingRequest,
  type LocalSlot,
  type SlotSearch,
} from '@dealership/ai';
import { addDays, localMidnight, zonedParts } from '@dealership/config';
import { DealershipProviderError } from '@dealership/integrations';
import { parseISO } from 'date-fns';
import type { ToolContext } from '@dealership/types';
import { BookingService } from '../appointments/booking.service.js';
import { DealershipsService } from '../dealerships/dealerships.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SalesToolsService } from './sales-tools.service.js';

/**
 * Availability and booking for the assistant: test drives and sales visits (sales
 * agent) and service visits (service agent), in the dealership's local time.
 */
@Injectable()
export class AppointmentToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly booking: BookingService,
    private readonly dealerships: DealershipsService,
    private readonly sales: SalesToolsService,
  ) {}

  async availability(context: ToolContext, search: SlotSearch): Promise<LocalSlot[]> {
    const { timeZone } = await this.dealerships.get(context.dealershipId);
    const slots = await this.booking.availability(context.dealershipId, {
      type: search.type,
      from: localMidnight(search.date, timeZone).toISOString(),
      to: localMidnight(addDays(search.date, search.days), timeZone).toISOString(),
    });
    return slots.map((slot) => toLocalSlot(slot.startsAt, timeZone));
  }

  /**
   * Books for the conversation's customer. A sales booking moves the open lead to
   * APPOINTMENT_SET; a service visit is linked to the conversation's service request.
   */
  async book(context: ToolContext, request: BookingRequest): Promise<BookedAppointment> {
    const { dealershipId, customerId } = context;
    if (!(await this.sales.ownCustomer(dealershipId, customerId)))
      throw new ToolError('CUSTOMER_REQUIRED');
    if (request.vehicleId) await this.sales.assertVehicle(dealershipId, request.vehicleId);
    const isService = request.type === 'SERVICE';
    const leadId = isService ? undefined : await this.sales.openLeadId(context);
    const appointment = await this.booking
      .book(dealershipId, { ...request, customerId: customerId!, leadId }, null)
      .catch(bookingError);
    if (isService && context.serviceRequestId)
      await this.prisma.appointment.updateMany({
        where: { id: appointment.id, dealershipId },
        data: { serviceRequestId: context.serviceRequestId },
      });
    if (!isService) await this.sales.markAppointmentSet(context);
    const { timeZone } = await this.dealerships.get(dealershipId);
    return {
      ...toLocalSlot(appointment.startsAt, timeZone),
      appointmentId: appointment.id,
      type: request.type,
      status: appointment.status,
      vehicleId: request.vehicleId,
    };
  }
}

/** Booking refusals the customer should hear about, as codes the agent explains. */
function bookingError(error: unknown): never {
  if (error instanceof ConflictException) throw new ToolError('VEHICLE_NOT_AVAILABLE');
  if (
    error instanceof DealershipProviderError &&
    (error.code === 'CONFLICT' || error.code === 'INVALID_REQUEST')
  )
    throw new ToolError('SLOT_UNAVAILABLE');
  throw error;
}

export function toLocalSlot(startsAt: string, timeZone: string): LocalSlot {
  const { date, time, weekday } = zonedParts(parseISO(startsAt), timeZone);
  return { startsAt, localDate: date, localTime: time, weekday };
}
