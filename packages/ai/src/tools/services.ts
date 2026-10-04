import type {
  AppointmentStatus,
  AppointmentType,
  Department,
  LeadStatus,
  DepartmentOpeningHours,
  RetrievedDocument,
  InventoryFilters,
  ToolContext,
  Vehicle,
  VehicleComparison,
  VectorSearchOptions,
} from '@dealership/types';

/** What the assistant may say about the dealership itself. */
export interface DealershipProfile {
  name: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  timeZone: string;
  hours: Record<Department, DepartmentOpeningHours[]>;
}

/**
 * The port AI tools call (ADR-0005). `apps/api` implements it with Nest
 * services, so `packages/ai` never imports Nest, Prisma or a provider. Every
 * method takes the runtime's `ToolContext` and scopes to its dealership.
 * Later stages add leads, appointments and service.
 */
export interface ToolServices {
  dealership: {
    getProfile(context: ToolContext): Promise<DealershipProfile>;
  };
  knowledge: {
    search(
      context: ToolContext,
      query: string,
      options?: Pick<VectorSearchOptions, 'topK' | 'documentTypes'>,
    ): Promise<RetrievedDocument[]>;
  };
  /** Live inventory through the dealership's provider (SPEC §8). */
  inventory: {
    search(context: ToolContext, filters: InventoryFilters): Promise<Vehicle[]>;
    /** `null` when the vehicle doesn't exist in this dealership. */
    get(context: ToolContext, vehicleId: string): Promise<Vehicle | null>;
    /** `null` when any of the vehicles doesn't exist in this dealership. */
    compare(context: ToolContext, vehicleIds: string[]): Promise<VehicleComparison | null>;
  };
  customers: {
    /**
     * The customer with exactly this email or phone, or `null`. Callers must never
     * show the customer's stored details to the person chatting: they are unverified.
     */
    identify(
      context: ToolContext,
      contact: CustomerContact,
    ): Promise<{ customerId: string } | null>;
  };
  leads: {
    /**
     * Finds the conversation's customer (by context, then contact) or creates one,
     * then creates a lead, or updates their open lead instead of duplicating it.
     */
    capture(context: ToolContext, input: LeadCapture): Promise<CapturedLead>;
    /** Updates the conversation's open lead; `null` when there is none. Status changes follow the lead workflow. */
    update(context: ToolContext, input: LeadChange): Promise<CapturedLead | null>;
  };
  appointments: {
    /** Open slots from a local date in the dealership's time zone. */
    availability(context: ToolContext, search: SlotSearch): Promise<LocalSlot[]>;
    /** Books for the conversation's customer. Resolves only once the provider confirmed it. */
    book(context: ToolContext, request: BookingRequest): Promise<BookedAppointment>;
  };
}

export interface CustomerContact {
  email?: string;
  phone?: string;
}

export interface LeadCapture extends CustomerContact {
  firstName: string;
  lastName: string;
  vehicleId?: string;
  notes?: string;
}

export interface LeadChange {
  status?: LeadStatus;
  vehicleId?: string;
  /** Added to the lead's history. */
  note?: string;
}

export interface CapturedLead {
  leadId: string;
  customerId: string;
  status: LeadStatus;
  /** False when an existing open lead was updated. */
  created: boolean;
}

/** The sales agent books these; service appointments arrive with the service agent. */
export type SalesAppointmentType = Extract<AppointmentType, 'TEST_DRIVE' | 'SALES_VISIT'>;

export interface SlotSearch {
  type: SalesAppointmentType;
  /** `YYYY-MM-DD` in the dealership's time zone. */
  date: string;
  days: number;
}

/** A slot as the agent talks about it: the instant plus the dealership's local date and time. */
export interface LocalSlot {
  startsAt: string;
  localDate: string;
  localTime: string;
  /** 0 = Sunday. */
  weekday: number;
}

export interface BookingRequest {
  type: SalesAppointmentType;
  startsAt: string;
  vehicleId?: string;
  notes?: string;
}

export interface BookedAppointment extends LocalSlot {
  appointmentId: string;
  type: SalesAppointmentType;
  status: AppointmentStatus;
  vehicleId?: string;
}
