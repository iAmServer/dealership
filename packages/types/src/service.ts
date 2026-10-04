import type { DataSource } from './inventory.js';

/** Completed work on a customer-owned vehicle. */
export interface ServiceRecord {
  id: string;
  dealershipId: string;
  /** The customer-owned vehicle (not inventory). */
  vehicleId: string;
  customerId: string;
  serviceDate: string;
  mileage?: number;
  description: string;
  workPerformed?: string;
  totalCost?: number;
  source: DataSource;
}

export type ServiceRequestStatus =
  'OPEN' | 'IN_PROGRESS' | 'AWAITING_CUSTOMER' | 'COMPLETED' | 'CANCELLED';

/** A customer's request for service work, e.g. from the Service Agent (Phase 6) or a service advisor. */
export interface ServiceRequest {
  id: string;
  dealershipId: string;
  customerId: string;
  /** The customer-owned vehicle. */
  customerVehicleId?: string;
  conversationId?: string;
  status: ServiceRequestStatus;
  category?: string;
  description: string;
  /** Structured symptoms collected by the Service Agent (SPEC §14). */
  symptoms?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateServiceRequestRequest {
  customerId: string;
  customerVehicleId?: string;
  category?: string;
  description: string;
  symptoms?: Record<string, unknown>;
}

export interface UpdateServiceRequestRequest {
  status?: ServiceRequestStatus;
  category?: string | null;
  description?: string;
}

/** What a customer's service request is about, as the Service Agent classifies it (SPEC §14). */
export type ServiceCategory =
  | 'BRAKES'
  | 'ENGINE'
  | 'TRANSMISSION'
  | 'ELECTRICAL'
  | 'STEERING_SUSPENSION'
  | 'TIRES_WHEELS'
  | 'HVAC'
  | 'EXHAUST'
  | 'FLUID_LEAK'
  | 'WARNING_LIGHT'
  | 'MAINTENANCE'
  | 'RECALL'
  | 'BODY_GLASS'
  | 'OTHER';

/** SAFETY: may be unsafe to drive; SOON: within days; ROUTINE: next convenient visit. */
export type ServiceUrgency = 'SAFETY' | 'SOON' | 'ROUTINE';

/** Symptoms and context the Service Agent has gathered so far in a conversation. */
export interface ServiceIntake {
  category?: ServiceCategory;
  urgency?: ServiceUrgency;
  /** In the customer's words, translated to English for staff. */
  symptoms: string[];
  warningLights: string[];
  /** When it happens: braking, turning, cold start… */
  conditions?: string;
  /** Since when: "two weeks", "this morning"… */
  since?: string;
  vehicle?: { year?: number; make?: string; model?: string; mileageKm?: number };
}
