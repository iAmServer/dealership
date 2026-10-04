import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ToolError,
  type BookedAppointment,
  type BookingRequest,
  type CapturedLead,
  type CustomerContact,
  type LeadCapture,
  type LeadChange,
  type LocalSlot,
  type SlotSearch,
} from '@dealership/ai';
import { appointmentSetPath } from '@dealership/config';
import { DealershipProviderError, zonedInstant } from '@dealership/integrations';
import type { LeadStatus, ToolContext } from '@dealership/types';
import { BookingService } from '../appointments/booking.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { DealershipsService } from '../dealerships/dealerships.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { LeadWorkflowService } from '../leads/lead-workflow.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** The AI assistant acts without a user: lead history records it as `AI`. */
const AI = null;
const OPEN_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'APPOINTMENT_SET'];

/**
 * The sales agent's customer, lead and booking actions (Stage 5.2), always scoped
 * to `context.dealershipId`. Business outcomes the agent should explain become
 * `ToolError` codes; everything else stays an error.
 */
@Injectable()
export class SalesToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customers: CustomersService,
    private readonly workflow: LeadWorkflowService,
    private readonly booking: BookingService,
    private readonly inventory: InventoryService,
    private readonly dealerships: DealershipsService,
  ) {}

  async identify(context: ToolContext, contact: CustomerContact) {
    try {
      const customer = await this.customers.lookup(context.dealershipId, contact);
      return { customerId: customer.id };
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  /** The conversation's customer, else the one with this contact, else a new customer. */
  async capture(context: ToolContext, input: LeadCapture): Promise<CapturedLead> {
    const { dealershipId } = context;
    if (input.vehicleId) await this.assertVehicle(dealershipId, input.vehicleId);
    const customerId =
      (await this.ownCustomer(dealershipId, context.customerId)) ??
      (await this.identify(context, input))?.customerId ??
      (await this.createCustomer(context, input));
    const open = await this.openLead(dealershipId, { customerId });
    if (!open) {
      const lead = await this.workflow.create(
        dealershipId,
        { customerId, source: 'WEB_CHAT', vehicleId: input.vehicleId, notes: input.notes },
        AI,
      );
      return { leadId: lead.id, customerId, status: lead.status, created: true };
    }
    const updated = await this.change(context, open, {
      vehicleId: input.vehicleId,
      note: input.notes,
    });
    return { ...updated, created: false };
  }

  /** Changes the conversation's open lead, or returns null when there is none. */
  async update(context: ToolContext, input: LeadChange): Promise<CapturedLead | null> {
    if (input.vehicleId) await this.assertVehicle(context.dealershipId, input.vehicleId);
    const lead = await this.openLead(context.dealershipId, context);
    return lead ? { ...(await this.change(context, lead, input)), created: false } : null;
  }

  async availability(context: ToolContext, search: SlotSearch): Promise<LocalSlot[]> {
    const { timeZone } = await this.dealerships.get(context.dealershipId);
    const slots = await this.booking.availability(context.dealershipId, {
      type: search.type,
      from: localMidnight(search.date, 0, timeZone).toISOString(),
      to: localMidnight(search.date, search.days, timeZone).toISOString(),
    });
    return slots.map((slot) => toLocalSlot(slot.startsAt, timeZone));
  }

  /** Books for the conversation's customer, then moves their open lead to APPOINTMENT_SET. */
  async book(context: ToolContext, request: BookingRequest): Promise<BookedAppointment> {
    const { dealershipId, customerId } = context;
    if (!(await this.ownCustomer(dealershipId, customerId)))
      throw new ToolError('CUSTOMER_REQUIRED');
    if (request.vehicleId) await this.assertVehicle(dealershipId, request.vehicleId);
    const lead = await this.openLead(dealershipId, context);
    const appointment = await this.booking
      .book(dealershipId, { ...request, customerId: customerId!, leadId: lead?.id }, AI)
      .catch(bookingError);
    if (lead) await this.advance(dealershipId, lead, appointmentSetPath(lead.status) ?? []);
    const { timeZone } = await this.dealerships.get(dealershipId);
    return {
      ...toLocalSlot(appointment.startsAt, timeZone),
      appointmentId: appointment.id,
      type: request.type,
      status: appointment.status,
      vehicleId: request.vehicleId,
    };
  }

  private async change(
    context: ToolContext,
    lead: { id: string; customerId: string; status: LeadStatus; vehicleId: string | null },
    { status, vehicleId, note }: LeadChange,
  ): Promise<Omit<CapturedLead, 'created'>> {
    const { dealershipId } = context;
    if (vehicleId && vehicleId !== lead.vehicleId)
      await this.workflow.update(dealershipId, lead.id, { vehicleId }, AI);
    if (status && status !== lead.status)
      await this.workflow.update(dealershipId, lead.id, { status }, AI).catch((error) => {
        if (error instanceof ConflictException) throw new ToolError('LEAD_INVALID_TRANSITION');
        throw error;
      });
    if (note) await this.workflow.addNote(dealershipId, lead.id, note, AI);
    return { leadId: lead.id, customerId: lead.customerId, status: status ?? lead.status };
  }

  private async advance(dealershipId: string, lead: { id: string }, steps: LeadStatus[]) {
    for (const status of steps) await this.workflow.update(dealershipId, lead.id, { status }, AI);
  }

  private async openLead(
    dealershipId: string,
    { leadId, customerId }: Pick<ToolContext, 'leadId' | 'customerId'>,
  ) {
    if (!leadId && !customerId) return null;
    return this.prisma.lead.findFirst({
      where: {
        dealershipId,
        status: { in: OPEN_STATUSES },
        OR: [...(leadId ? [{ id: leadId }] : []), ...(customerId ? [{ customerId }] : [])],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async ownCustomer(dealershipId: string, customerId?: string) {
    if (!customerId) return undefined;
    const found = await this.prisma.customer.count({ where: { id: customerId, dealershipId } });
    return found ? customerId : undefined;
  }

  private async createCustomer(context: ToolContext, input: LeadCapture): Promise<string> {
    const customer = await this.customers.create(context.dealershipId, {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      preferredLocale: context.locale,
    });
    return customer.id;
  }

  private async assertVehicle(dealershipId: string, vehicleId: string): Promise<void> {
    if (!(await this.inventory.get(dealershipId, vehicleId)))
      throw new ToolError('VEHICLE_NOT_FOUND');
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

/** Midnight of `date` plus `days`, in the dealership's time zone. */
function localMidnight(date: string, days: number, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return zonedInstant(
    { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() },
    0,
    timeZone,
  );
}

const LOCAL = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function toLocalSlot(startsAt: string, timeZone: string): LocalSlot {
  const parts = Object.fromEntries(
    LOCAL(timeZone)
      .formatToParts(new Date(startsAt))
      .map((part) => [part.type, part.value]),
  );
  return {
    startsAt,
    localDate: `${parts.year}-${parts.month}-${parts.day}`,
    localTime: `${parts.hour}:${parts.minute}`,
    weekday: WEEKDAYS.indexOf(parts.weekday ?? ''),
  };
}
