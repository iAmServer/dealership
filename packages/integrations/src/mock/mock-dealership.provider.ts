import {
  addMinutes,
  differenceInMinutes,
  isAfter,
  isBefore,
  isValid,
  max,
  parseISO,
} from 'date-fns';
import { canRecordAppointmentOutcome, normalizePhone } from '@dealership/config';
import type { PrismaClient, Prisma } from '@dealership/database';
import type {
  Appointment,
  AppointmentOutcome,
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

type TransactionClient = Pick<
  PrismaClient,
  'vehicle' | 'customer' | 'serviceRecord' | 'appointment' | 'lead' | '$executeRaw'
>;

/**
 * Works with the full client or a transaction client. With the full client,
 * bookings run in their own transaction; with a transaction client (tests),
 * they join the caller's.
 */
export type ProviderDb = TransactionClient & Partial<Pick<PrismaClient, '$transaction'>>;

const ACTIVE_STATUSES = ['SCHEDULED', 'CONFIRMED'] as const;

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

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

  /** The mock is the local database: always reachable. */
  async testConnection(): Promise<void> {}

  async getServiceHistory(vehicleId: string): Promise<ServiceRecord[]> {
    const rows = await this.db.serviceRecord.findMany({
      where: { dealershipId: this.dealershipId, customerVehicleId: vehicleId },
      orderBy: { serviceDate: 'desc' },
    });
    return rows.map(toServiceRecord);
  }

  async getAppointments(request: AppointmentSearch): Promise<AppointmentSlot[]> {
    const to = parseISO(request.to);
    const requested = parseISO(request.from);
    if (!isValid(requested) || !isValid(to)) return [];
    const from = max([requested, this.now()]);
    if (!isAfter(to, from)) return [];
    if (searchWindowTooLong(from, to)) {
      throw new DealershipProviderError('INVALID_REQUEST', 'Search at most 14 days at a time');
    }
    const booked = await this.bookedBetween(this.db, request.type, from, to);
    return findOpenSlots(this.schedule, { ...request, from, to }, booked);
  }

  async createAppointment(request: CreateAppointmentRequest): Promise<Appointment> {
    await this.assertCustomer(request.customerId);
    const startsAt = parseISO(request.startsAt);
    const endsAt = this.endFor(request.type, startsAt, request.durationMinutes);
    const row = await this.withBookingLock(request.type, async (db) => {
      await this.assertSlotOpen(db, request.type, startsAt, endsAt);
      return this.withReferenceCheck(() =>
        db.appointment.create({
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
    });
    return toAppointment(row);
  }

  async rescheduleAppointment(appointmentId: string, startsAtIso: string): Promise<Appointment> {
    const current = await this.activeAppointment(appointmentId);
    const startsAt = parseISO(startsAtIso);
    const endsAt = addMinutes(startsAt, differenceInMinutes(current.endsAt, current.startsAt));
    const row = await this.withBookingLock(current.type, async (db) => {
      await this.assertSlotOpen(db, current.type, startsAt, endsAt, appointmentId);
      return db.appointment.update({
        where: { id: appointmentId },
        data: { startsAt, endsAt, status: 'SCHEDULED' },
      });
    });
    return toAppointment(row);
  }

  async recordAppointmentOutcome(
    appointmentId: string,
    outcome: AppointmentOutcome,
  ): Promise<Appointment> {
    const appointment = await this.db.appointment.findFirst({
      where: { id: appointmentId, dealershipId: this.dealershipId },
    });
    if (!appointment) throw notFound('Appointment');
    if (!canRecordAppointmentOutcome(appointment.status, outcome))
      throw new DealershipProviderError(
        'CONFLICT',
        `A ${appointment.status} appointment can't become ${outcome}`,
      );
    return toAppointment(
      await this.db.appointment.update({ where: { id: appointmentId }, data: { status: outcome } }),
    );
  }

  async cancelAppointment(appointmentId: string, reason?: string): Promise<Appointment> {
    await this.activeAppointment(appointmentId);
    const row = await this.db.appointment.update({
      where: { id: appointmentId },
      data: { status: 'CANCELLED', cancellationReason: reason },
    });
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

  private async bookedBetween(
    db: TransactionClient,
    type: Appointment['type'],
    from: Date,
    to: Date,
    excludeId?: string,
  ) {
    return db.appointment.findMany({
      where: {
        dealershipId: this.dealershipId,
        type,
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { lt: to },
        endsAt: { gt: from },
        id: excludeId ? { not: excludeId } : undefined,
      },
      select: { startsAt: true, endsAt: true },
    });
  }

  private endFor(type: Appointment['type'], startsAt: Date, durationMinutes?: number): Date {
    const minutes = durationMinutes ?? this.schedule.types[type].durationMinutes;
    return addMinutes(startsAt, minutes);
  }

  /** The exact slot must be offered (opening hours, step, capacity, not in the past). */
  private async assertSlotOpen(
    db: TransactionClient,
    type: Appointment['type'],
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<void> {
    if (!isValid(startsAt) || isBefore(startsAt, this.now())) {
      throw new DealershipProviderError('CONFLICT', 'That time is not available');
    }
    const booked = await this.bookedBetween(db, type, startsAt, endsAt, excludeId);
    const durationMinutes = differenceInMinutes(endsAt, startsAt);
    const open = findOpenSlots(
      this.schedule,
      { type, from: startsAt, to: endsAt, durationMinutes },
      booked,
    );
    if (!open.some((slot) => slot.startsAt === startsAt.toISOString())) {
      throw new DealershipProviderError('CONFLICT', 'That time is not available');
    }
  }

  /**
   * Serializes bookings per dealership and appointment type: the capacity check and
   * the insert happen under a transaction-scoped Postgres advisory lock, so two
   * concurrent requests can't both take the last place in a slot.
   */
  private async withBookingLock<T>(
    type: Appointment['type'],
    work: (db: TransactionClient) => Promise<T>,
  ): Promise<T> {
    const key = `booking:${this.dealershipId}:${type}`;
    const run = async (db: TransactionClient) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      return work(db);
    };
    return this.db.$transaction ? this.db.$transaction((tx) => run(tx)) : run(this.db);
  }

  private async activeAppointment(appointmentId: string) {
    const appointment = await this.db.appointment.findFirst({
      where: { id: appointmentId, dealershipId: this.dealershipId },
    });
    if (!appointment) throw notFound('Appointment');
    if (!(ACTIVE_STATUSES as readonly string[]).includes(appointment.status)) {
      throw new DealershipProviderError(
        'CONFLICT',
        `A ${appointment.status} appointment can't be changed`,
      );
    }
    return appointment;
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
