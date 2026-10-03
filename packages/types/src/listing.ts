import type { Appointment, AppointmentStatus, AppointmentType } from './appointment.js';
import type { Customer } from './customer.js';
import type { VehicleCondition, VehicleStatus } from './inventory.js';
import type { Lead, LeadSource, LeadStatus } from './lead.js';
import type { ServiceRequest, ServiceRequestStatus } from './service.js';

/** A page of results. `page` is 1-based. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PageQuery {
  page?: number;
  /** Default 25, maximum 100. */
  pageSize?: number;
}

export interface PersonRef {
  id: string;
  firstName: string;
  lastName: string;
}

export interface VehicleRef {
  id: string;
  year: number;
  make: string;
  model: string;
  trim?: string;
}

/** A vehicle owned by a customer (service history), as opposed to inventory. */
export interface CustomerVehicle extends VehicleRef {
  vin: string;
  mileage?: number;
}

export interface CustomerDetail extends Customer {
  vehicles: CustomerVehicle[];
}

export interface LeadListItem extends Lead {
  customer: PersonRef;
  vehicle?: VehicleRef;
  assignedUser?: PersonRef;
}

export interface AppointmentListItem extends Appointment {
  customer: PersonRef;
  /** The inventory vehicle (test drive) or the customer's vehicle (service). */
  vehicle?: VehicleRef;
  assignedUser?: PersonRef;
}

export interface VehicleListQuery extends PageQuery {
  /** Matches VIN, stock number, make or model. */
  search?: string;
  condition?: VehicleCondition;
  status?: VehicleStatus;
}

export interface CustomerListQuery extends PageQuery {
  /** Matches name, email or phone. */
  search?: string;
}

export interface LeadListQuery extends PageQuery {
  status?: LeadStatus;
  source?: LeadSource;
  assignedUserId?: string;
}

export interface AppointmentListQuery extends PageQuery {
  type?: AppointmentType;
  status?: AppointmentStatus;
  /** ISO instants bounding `startsAt`. */
  from?: string;
  to?: string;
}

export interface ServiceRequestListItem extends ServiceRequest {
  customer: PersonRef;
  vehicle?: VehicleRef;
}

export interface ServiceRequestListQuery extends PageQuery {
  status?: ServiceRequestStatus;
  customerId?: string;
}
