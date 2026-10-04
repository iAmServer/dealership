export type AppointmentType = 'SALES_VISIT' | 'TEST_DRIVE' | 'SERVICE';

export type AppointmentStatus = 'SCHEDULED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

/** Status changes staff record after booking. Cancelling has its own action, with a reason. */
export type AppointmentOutcome = Extract<AppointmentStatus, 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW'>;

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

export type Department = 'SALES' | 'SERVICE';

/** Local wall-clock time, "HH:MM" (24-hour). */
export type ClockTime = string;

export interface DepartmentOpeningHours {
  /** ISO weekday, 1 = Monday … 7 = Sunday. Days not listed are closed. */
  weekday: number;
  opensAt: ClockTime;
  closesAt: ClockTime;
}

export interface AppointmentTypeRules {
  durationMinutes: number;
  /** Appointments of this type that may overlap. */
  capacity: number;
  stepMinutes: number;
}

/** Per-dealership booking rules. Sales visits and test drives use SALES hours; service uses SERVICE hours. */
export interface SchedulingSettings {
  hours: Record<Department, DepartmentOpeningHours[]>;
  appointmentTypes: Record<AppointmentType, AppointmentTypeRules>;
  /** True while the dealership uses the platform defaults. */
  isDefault: boolean;
}

export type UpdateSchedulingSettingsRequest = Omit<SchedulingSettings, 'isDefault'>;
