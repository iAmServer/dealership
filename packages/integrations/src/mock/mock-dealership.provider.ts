import type { PrismaClient, Prisma } from '@dealership/database';
import type {
  Appointment,
  AppointmentSearch,
  AppointmentSlot,
  CreateAppointmentRequest,
  CreateLeadRequest,
  Customer,
  CustomerLookup,
  InventoryFilters,
  Lead,
  ServiceRecord,
  UpdateLeadRequest,
  Vehicle,
} from '@dealership/types';
import { DealershipProviderError, type DealershipProvider } from '../dealership-provider.js';
import { findOpenSlots, searchWindowTooLong, type ScheduleRules } from './availability.js';
import {
  toAppointment,
  toCustomer,
  toLead,
  toServiceRecord,
  toVehicle,
} from '../domain-mappers.js';

/** Works with the full client or a transaction client. */
export type ProviderDb = Pick<
  PrismaClient,
  'vehicle' | 'customer' | 'serviceRecord' | 'appointment' | 'lead'
>;

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** North American numbers are stored as +1XXXXXXXXXX. */
function normalizePhone(phone: string): string | undefined {
  const digits = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^\d{10}$/.test(digits) ? `+1${digits}` : undefined;
}

function isForeignKeyViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2003';
}

const notFound = (what: string) => new DealershipProviderError('NOT_FOUND', `${what} not found`);

/**
 * The development provider: reads and writes the local PostgreSQL tables, so the
 * whole application works without an external DMS (SPEC §10, Phase 2).
 */
export class MockDealershipProvider implements DealershipProvider {
  constructor(
    private readonly db: ProviderDb,
    readonly dealershipId: string,
    private readonly schedule: ScheduleRules,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async searchInventory(filters: InventoryFilters): Promise<Vehicle[]> {
    const text = (value?: string) =>
      value ? { equals: value, mode: 'insensitive' as const } : undefined;
    const rows = await this.db.vehicle.findMany({
      where: {
        dealershipId: this.dealershipId,
        make: text(filters.make),
        model: text(filters.model),
        trim: text(filters.trim),
        bodyStyle: text(filters.bodyStyle),
        year: { gte: filters.yearMin, lte: filters.yearMax },
        price: { gte: filters.priceMin, lte: filters.priceMax },
        mileage: filters.mileageMax === undefined ? undefined : { lte: filters.mileageMax },
        condition: filters.condition ? { in: filters.condition } : undefined,
        status: filters.status ? { in: filters.status } : undefined,
        features: filters.features?.length ? { hasEvery: filters.features } : undefined,
      },
      orderBy: [{ price: 'asc' }, { year: 'desc' }, { id: 'asc' }],
      take: Math.min(Math.max(filters.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT),
    });
    return rows.map(toVehicle);
  }

  async getVehicle(vehicleId: string): Promise<Vehicle | null> {
    const row = await this.db.vehicle.findFirst({
      where: { id: vehicleId, dealershipId: this.dealershipId },
    });
    return row ? toVehicle(row) : null;
  }

  async findCustomer(input: CustomerLookup): Promise<Customer | null> {
    const phone = input.phone ? normalizePhone(input.phone) : undefined;
    if (!input.customerId && !input.email && !phone) return null;
    const row = await this.db.customer.findFirst({
      where: {
        dealershipId: this.dealershipId,
        id: input.customerId,
        email: input.email ? { equals: input.email, mode: 'insensitive' } : undefined,
        phone,
      },
    });
    return row ? toCustomer(row) : null;
  }

  async getServiceHistory(vehicleId: string): Promise<ServiceRecord[]> {
    const rows = await this.db.serviceRecord.findMany({
      where: { dealershipId: this.dealershipId, customerVehicleId: vehicleId },
      orderBy: { serviceDate: 'desc' },
    });
    return rows.map(toServiceRecord);
  }

  async getAppointments(request: AppointmentSearch): Promise<AppointmentSlot[]> {
    const to = new Date(request.to);
    const from = new Date(Math.max(new Date(request.from).getTime(), this.now().getTime()));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return [];
    if (searchWindowTooLong(from, to)) {
      throw new DealershipProviderError('INVALID_REQUEST', 'Search at most 14 days at a time');
    }
    const booked = await this.bookedBetween(request.type, from, to);
    return findOpenSlots(this.schedule, { ...request, from, to }, booked);
  }

  async createAppointment(request: CreateAppointmentRequest): Promise<Appointment> {
    await this.assertCustomer(request.customerId);
    const duration = request.durationMinutes ?? this.schedule.durationMinutes[request.type];
    const startsAt = new Date(request.startsAt);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const open = await this.getAppointments({
      type: request.type,
      from: startsAt.toISOString(),
      to: endsAt.toISOString(),
      durationMinutes: duration,
    });
    if (!open.some((slot) => slot.startsAt === startsAt.toISOString())) {
      throw new DealershipProviderError('CONFLICT', 'That time is not available');
    }
    const row = await this.withReferenceCheck(() =>
      this.db.appointment.create({
        data: {
          dealershipId: this.dealershipId,
          customerId: request.customerId,
          type: request.type,
          startsAt,
          endsAt,
          vehicleId: request.vehicleId,
          customerVehicleId: request.customerVehicleId,
          leadId: request.leadId,
          notes: request.notes,
        },
      }),
    );
    return toAppointment(row);
  }

  async createLead(request: CreateLeadRequest): Promise<Lead> {
    await this.assertCustomer(request.customerId);
    const row = await this.withReferenceCheck(() =>
      this.db.lead.create({ data: { ...request, dealershipId: this.dealershipId } }),
    );
    return toLead(row);
  }

  async updateLead(leadId: string, request: UpdateLeadRequest): Promise<Lead> {
    const data: Prisma.LeadUncheckedUpdateManyInput = {
      status: request.status,
      vehicleId: request.vehicleId,
      assignedUserId: request.assignedUserId,
      notes: request.notes,
    };
    const { count } = await this.withReferenceCheck(() =>
      this.db.lead.updateMany({ where: { id: leadId, dealershipId: this.dealershipId }, data }),
    );
    if (count === 0) throw notFound('Lead');
    const row = await this.db.lead.findFirstOrThrow({
      where: { id: leadId, dealershipId: this.dealershipId },
    });
    return toLead(row);
  }

  private async bookedBetween(type: Appointment['type'], from: Date, to: Date) {
    return this.db.appointment.findMany({
      where: {
        dealershipId: this.dealershipId,
        type,
        status: { notIn: ['CANCELLED', 'NO_SHOW'] },
        startsAt: { lt: to },
        endsAt: { gt: from },
      },
      select: { startsAt: true, endsAt: true },
    });
  }

  private async assertCustomer(customerId: string): Promise<void> {
    const exists = await this.db.customer.count({
      where: { id: customerId, dealershipId: this.dealershipId },
    });
    if (!exists) throw notFound('Customer');
  }

  /** The schema's composite foreign keys reject references to other dealerships' records. */
  private async withReferenceCheck<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isForeignKeyViolation(error)) throw notFound('Referenced vehicle, lead or user');
      throw error;
    }
  }
}
