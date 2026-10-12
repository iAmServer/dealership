import type {
  AppointmentOutcome,
  Appointment,
  AppointmentSearch,
  AppointmentSlot,
  CreateAppointmentRequest,
  CreateLeadRequest,
  Customer,
  CustomerLookup,
  ExternalCustomer,
  ExternalVehicle,
  InventoryFilters,
  Lead,
  ServiceRecord,
  SyncPage,
  UpdateLeadRequest,
  Vehicle,
} from '@dealership/types';

/** Customers, leads and lead activities: what a CRM holds (Stage 11.1). */
export interface CrmProvider {
  readonly dealershipId: string;
  findCustomer(input: CustomerLookup): Promise<Customer | null>;
  createLead(request: CreateLeadRequest): Promise<Lead>;
  updateLead(leadId: string, request: UpdateLeadRequest): Promise<Lead>;
  /** A cheap authenticated call, for Settings → Integrations → Test connection. */
  testConnection?(): Promise<void>;
  /** Pages of customers changed since the cursor; absent when the CRM is the local database. */
  syncCustomers?(cursor?: string): Promise<SyncPage<ExternalCustomer>>;
}

/**
 * Vehicles for sale. Merlin is read live (nothing is synced); a vehicle that a lead
 * or appointment points at is kept as a reference row (`ensureReference`).
 */
export interface InventoryProvider {
  readonly dealershipId: string;
  searchInventory(filters: InventoryFilters): Promise<Vehicle[]>;
  getVehicle(vehicleId: string): Promise<Vehicle | null>;
  testConnection?(): Promise<void>;
  /** Pages of inventory changed since the cursor; absent when inventory is read live. */
  syncInventory?(cursor?: string): Promise<SyncPage<ExternalVehicle>>;
  /**
   * Makes sure the vehicle exists locally before a lead or appointment points at it
   * (a live inventory keeps only the vehicles that are referenced). Throws NOT_FOUND
   * for an unknown vehicle.
   */
  ensureReference?(vehicleId: string): Promise<void>;
}

/** Appointments and service history: what a DMS holds (Stage 11.1). */
export interface DmsProvider {
  readonly dealershipId: string;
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
  testConnection?(): Promise<void>;
}

/**
 * The application's only view of a dealership's systems (SPEC §9): its CRM
 * (HubSpot), its inventory (Merlin) and its DMS (Serti), or the built-in mock for
 * any of them. Every instance is bound to one dealership when it is created
 * (ADR-0002), so no method takes, or can be tricked into using, another
 * dealership's id.
 */
export interface DealershipProvider extends CrmProvider, InventoryProvider, DmsProvider {
  testConnection?(): Promise<void>;
}

/** One provider from a dealership's three systems, all bound to the same dealership. */
export function composeDealershipProvider(
  crm: CrmProvider,
  inventory: InventoryProvider,
  dms: DmsProvider,
): DealershipProvider {
  if (crm.dealershipId !== inventory.dealershipId || crm.dealershipId !== dms.dealershipId)
    throw new Error('CRM, inventory and DMS providers must belong to the same dealership');
  // A lead or appointment may only point at a vehicle that exists locally.
  const referenced = async (vehicleId?: string | null) => {
    if (vehicleId) await inventory.ensureReference?.(vehicleId);
  };
  return {
    dealershipId: crm.dealershipId,
    findCustomer: (input) => crm.findCustomer(input),
    createLead: async (request) => {
      await referenced(request.vehicleId);
      return crm.createLead(request);
    },
    updateLead: async (leadId, request) => {
      await referenced(request.vehicleId);
      return crm.updateLead(leadId, request);
    },
    searchInventory: (filters) => inventory.searchInventory(filters),
    getVehicle: (vehicleId) => inventory.getVehicle(vehicleId),
    getServiceHistory: (vehicleId) => dms.getServiceHistory(vehicleId),
    getAppointments: (request) => dms.getAppointments(request),
    createAppointment: async (request) => {
      await referenced(request.vehicleId);
      return dms.createAppointment(request);
    },
    rescheduleAppointment: (id, startsAt) => dms.rescheduleAppointment(id, startsAt),
    cancelAppointment: (id, reason) => dms.cancelAppointment(id, reason),
    recordAppointmentOutcome: (id, outcome) => dms.recordAppointmentOutcome(id, outcome),
  };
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
