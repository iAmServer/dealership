import type {
  AppointmentOutcome,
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

/**
 * The application's only view of a dealership's DMS/CRM (SPEC §9). Every
 * instance is bound to one dealership when it is created (ADR-0002), so no
 * method takes, or can be tricked into using, another dealership's id.
 */
export interface DealershipProvider {
  readonly dealershipId: string;
  searchInventory(filters: InventoryFilters): Promise<Vehicle[]>;
  getVehicle(vehicleId: string): Promise<Vehicle | null>;
  findCustomer(input: CustomerLookup): Promise<Customer | null>;
  /** Service history of a customer-owned vehicle, newest first. */
  getServiceHistory(vehicleId: string): Promise<ServiceRecord[]>;
  /** Open slots, not existing bookings. */
  getAppointments(request: AppointmentSearch): Promise<AppointmentSlot[]>;
  createAppointment(request: CreateAppointmentRequest): Promise<Appointment>;
  /** Moves a scheduled or confirmed appointment to another open slot. */
  rescheduleAppointment(appointmentId: string, startsAt: string): Promise<Appointment>;
  cancelAppointment(appointmentId: string, reason?: string): Promise<Appointment>;
  /** Records that the customer confirmed, came (COMPLETED) or didn't (NO_SHOW). */
  recordAppointmentOutcome(
    appointmentId: string,
    outcome: AppointmentOutcome,
  ): Promise<Appointment>;
  createLead(request: CreateLeadRequest): Promise<Lead>;
  updateLead(leadId: string, request: UpdateLeadRequest): Promise<Lead>;
}

export type DealershipProviderErrorCode =
  /** A referenced record does not exist in this dealership. */
  | 'NOT_FOUND'
  /** The request is well-formed but cannot be satisfied, e.g. the slot is taken. */
  | 'CONFLICT'
  /** The request is invalid for this provider, e.g. a search window that is too long. */
  | 'INVALID_REQUEST'
  /** The provider is configured but switched off. */
  | 'UNAVAILABLE'
  /** The provider exists but this capability is not built yet. */
  | 'NOT_IMPLEMENTED';

export class DealershipProviderError extends Error {
  constructor(
    readonly code: DealershipProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DealershipProviderError';
  }
}
