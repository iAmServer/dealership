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
