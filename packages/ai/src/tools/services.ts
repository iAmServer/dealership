import type {
  AgreedProduct,
  ClosingSettings,
  CreditCheckChannel,
  DealRules,
  DealStructure,
  Fulfilment,
  ProtectionProduct,
  AppointmentStatus,
  AppointmentType,
  Department,
  LeadStatus,
  ServiceCategory,
  ServiceIntake,
  ServiceRequestStatus,
  ServiceUrgency,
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
    /**
     * The unit's floor price, by VIN (Stage 12.2), or `null` when staff set none. Tools use it to
     * refuse offers and never return it: the model and the customer must not learn it.
     */
    floorPrice(context: ToolContext, vin: string): Promise<number | null>;
  };
  /** The dealership's deal rules (DealRules table over DEFAULT_DEAL_RULES). */
  deals: {
    rules(context: ToolContext): Promise<DealRules>;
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
  /** Closing the deal (Stage 5.3): add-ons, the agreed deal and the credit application link. */
  closing: {
    /** The dealership's closing settings and its active protection products, in order. */
    options(
      context: ToolContext,
    ): Promise<{ settings: ClosingSettings; products: ProtectionProduct[] }>;
    /**
     * Records the conversation lead's agreed deal (replacing an earlier one) and moves
     * the lead to DEAL_AGREED. `NO_LEAD` or `LEAD_INVALID_TRANSITION` otherwise.
     */
    recordDeal(context: ToolContext, deal: DealDraft): Promise<RecordedDeal>;
    /**
     * Starts a credit application link request: returns the consent statement the
     * assistant must say word for word. Nothing is sent yet.
     */
    requestCreditCheck(
      context: ToolContext,
      channel: CreditCheckChannel,
    ): Promise<CreditCheckOffer>;
    /**
     * Checks the customer's reply this turn (`context.customerSaid`) against the
     * pending request and sends the link only on a clear yes.
     */
    confirmCreditConsent(context: ToolContext): Promise<CreditConsentOutcome>;
  };
  service: {
    /** Completed work on the conversation customer's vehicles, newest first. Callers check verification. */
    history(context: ToolContext): Promise<ServiceHistoryEntry[]>;
    /**
     * Finds or creates the customer (as for leads), then creates a service request
     * for this conversation, or updates its open one instead of duplicating it.
     */
    createRequest(
      context: ToolContext,
      input: ServiceRequestCapture,
    ): Promise<CapturedServiceRequest>;
  };
}

export interface ServiceHistoryEntry {
  serviceDate: string;
  /** "2019 Nissan Rogue". */
  vehicle: string;
  mileageKm?: number;
  description: string;
  workPerformed?: string;
}

export interface ServiceRequestCapture extends CustomerContact {
  firstName?: string;
  lastName?: string;
  description: string;
  category?: ServiceCategory;
  urgency?: ServiceUrgency;
  symptoms?: string[];
  vehicle?: ServiceIntake['vehicle'];
}

export interface CapturedServiceRequest {
  serviceRequestId: string;
  customerId: string;
  status: ServiceRequestStatus;
  created: boolean;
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
  /** The customer asked for a price quote: the dealership's quote follow-up applies (Stage 9.2). */
  wantsQuote?: boolean;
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

/** What the assistant may book: test drives and visits (sales), service visits (service). */
export type AgentAppointmentType = AppointmentType;

export interface SlotSearch {
  type: AgentAppointmentType;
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
  type: AgentAppointmentType;
  startsAt: string;
  vehicleId?: string;
  notes?: string;
}

export interface BookedAppointment extends LocalSlot {
  appointmentId: string;
  type: AgentAppointmentType;
  status: AppointmentStatus;
  vehicleId?: string;
}

/** An agreed deal, built by recordDeal from the server's quote, never from the model's numbers. */
export interface DealDraft {
  stockId: string;
  vehicleLabel: string;
  structure: DealStructure;
  listPrice: number;
  discount: number;
  products: AgreedProduct[];
  fulfilment: Fulfilment;
  deliveryFee: number;
  deliveryAddress?: string;
  tradeValue: number;
  down: number;
  termMonths?: number;
  frequency?: string;
  apr?: number;
  payment?: number;
  /** The quote, as the tool returned it. */
  totals: Record<string, unknown>;
  preferredTiming?: string;
}

export interface RecordedDeal {
  dealId: string;
  leadId: string;
  leadStatus: LeadStatus;
}

export interface CreditCheckOffer {
  /** Say it word for word, then wait for the customer's answer. */
  statement: string;
  /** Masked, e.g. "j•••@gmail.com". */
  destination: string;
}

export interface CreditConsentOutcome {
  status: 'sent' | 'declined' | 'unclear';
  channel: CreditCheckChannel;
}
