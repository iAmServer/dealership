export type AppointmentType = 'SALES_VISIT' | 'TEST_DRIVE' | 'SERVICE';

export type AppointmentStatus = 'SCHEDULED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

export interface Appointment {
  id: string;
  dealershipId: string;
  customerId: string;
  type: AppointmentType;
  status: AppointmentStatus;
  /** ISO 8601 instants. */
  startsAt: string;
  endsAt: string;
  /** Inventory vehicle (test drives, sales visits). */
  vehicleId?: string;
  /** Customer-owned vehicle (service). */
  customerVehicleId?: string;
  leadId?: string;
  assignedUserId?: string;
  notes?: string;
}

/** Find open slots of `type` between `from` and `to` (ISO instants, at most 14 days apart). */
export interface AppointmentSearch {
  type: AppointmentType;
  from: string;
  to: string;
  /** Defaults to the type's standard length. */
  durationMinutes?: number;
}

export interface AppointmentSlot {
  type: AppointmentType;
  startsAt: string;
  endsAt: string;
}

export interface CreateAppointmentRequest {
  customerId: string;
  type: AppointmentType;
  startsAt: string;
  durationMinutes?: number;
  vehicleId?: string;
  customerVehicleId?: string;
  leadId?: string;
  notes?: string;
}
