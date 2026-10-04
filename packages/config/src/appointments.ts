import type { AppointmentOutcome, AppointmentStatus } from '@dealership/types';

/** Allowed outcome changes. COMPLETED, NO_SHOW and CANCELLED are final. */
export const APPOINTMENT_OUTCOME_TRANSITIONS: Record<
  AppointmentStatus,
  readonly AppointmentOutcome[]
> = {
  SCHEDULED: ['CONFIRMED', 'COMPLETED', 'NO_SHOW'],
  CONFIRMED: ['COMPLETED', 'NO_SHOW'],
  COMPLETED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

export function canRecordAppointmentOutcome(
  from: AppointmentStatus,
  to: AppointmentOutcome,
): boolean {
  return APPOINTMENT_OUTCOME_TRANSITIONS[from].includes(to);
}
