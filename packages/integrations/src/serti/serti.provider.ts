import type {
  Appointment,
  AppointmentOutcome,
  AppointmentSearch,
  AppointmentSlot,
  CreateAppointmentRequest,
  ServiceRecord,
} from '@dealership/types';
import type { PrismaClient } from '@dealership/database';
import { parseISO } from 'date-fns';
import { DealershipProviderError, type DmsProvider } from '../dealership-provider.js';
import type { SertiClient, SertiServiceVisit } from './serti.client.js';

/**
 * The dealership's DMS in Serti: service history comes from Serti by VIN, and
 * service appointments are pushed to Serti (keyed by our appointment id). The
 * calendar itself, open slots and test drives stay in the dealership's own
 * scheduling (`calendar`), which the dashboard reads.
 */
export class SertiDmsProvider implements DmsProvider {
  constructor(
    readonly dealershipId: string,
    private readonly client: SertiClient,
    private readonly calendar: DmsProvider,
    private readonly db: Pick<PrismaClient, 'customerVehicle'>,
  ) {}

  async getServiceHistory(customerVehicleId: string): Promise<ServiceRecord[]> {
    const vehicle = await this.db.customerVehicle.findFirst({
      where: { id: customerVehicleId, dealershipId: this.dealershipId },
      select: { vin: true, customerId: true },
    });
    if (!vehicle) return [];
    let visits: SertiServiceVisit[];
    try {
      visits = await this.client.serviceHistory(vehicle.vin);
    } catch {
      throw new DealershipProviderError('UNAVAILABLE', 'Serti is unavailable');
    }
    return visits
      .map((visit) => this.toRecord(visit, customerVehicleId, vehicle.customerId))
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
  }

  getAppointments(request: AppointmentSearch): Promise<AppointmentSlot[]> {
    return this.calendar.getAppointments(request);
  }

  async createAppointment(request: CreateAppointmentRequest): Promise<Appointment> {
    const appointment = await this.calendar.createAppointment(request);
    if (appointment.type !== 'SERVICE') return appointment;
    try {
      await this.client.book({
        referenceExterne: appointment.id,
        debut: appointment.startsAt,
        niv: await this.vinOf(request.customerVehicleId),
        description: request.notes,
      });
    } catch {
      // Serti didn't take it: the booking must not stand on our side alone.
      await this.calendar.cancelAppointment(appointment.id, 'Serti did not accept the booking');
      throw new DealershipProviderError('UNAVAILABLE', 'Serti did not accept the booking');
    }
    return appointment;
  }

  async rescheduleAppointment(appointmentId: string, startsAt: string): Promise<Appointment> {
    const appointment = await this.calendar.rescheduleAppointment(appointmentId, startsAt);
    if (appointment.type === 'SERVICE') await this.client.move(appointmentId, appointment.startsAt);
    return appointment;
  }

  async cancelAppointment(appointmentId: string, reason?: string): Promise<Appointment> {
    const appointment = await this.calendar.cancelAppointment(appointmentId, reason);
    if (appointment.type === 'SERVICE') await this.client.cancel(appointmentId);
    return appointment;
  }

  recordAppointmentOutcome(appointmentId: string, outcome: AppointmentOutcome) {
    return this.calendar.recordAppointmentOutcome(appointmentId, outcome);
  }

  async testConnection(): Promise<void> {
    try {
      await this.client.ping();
    } catch (error) {
      throw new DealershipProviderError(
        'UNAVAILABLE',
        `Serti is unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async vinOf(customerVehicleId?: string): Promise<string | undefined> {
    if (!customerVehicleId) return undefined;
    const vehicle = await this.db.customerVehicle.findFirst({
      where: { id: customerVehicleId, dealershipId: this.dealershipId },
      select: { vin: true },
    });
    return vehicle?.vin;
  }

  private toRecord(visit: SertiServiceVisit, vehicleId: string, customerId: string): ServiceRecord {
    return {
      id: `srt_${visit.noRO}`,
      dealershipId: this.dealershipId,
      vehicleId,
      customerId,
      serviceDate: parseISO(visit.dateVisite).toISOString(),
      mileage: visit.kilometrage ?? undefined,
      description: visit.description,
      workPerformed: visit.travauxEffectues ?? undefined,
      totalCost: visit.total ?? undefined,
      source: 'SERTI',
    };
  }
}
