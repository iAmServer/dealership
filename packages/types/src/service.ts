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
