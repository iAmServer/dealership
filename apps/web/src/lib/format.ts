import type {
  AppointmentStatus,
  ConversationStatus,
  ServiceRequestStatus,
  LeadStatus,
  PersonRef,
  VehicleRef,
  VehicleStatus,
} from '@dealership/types';
import type { BadgeTone } from '@/components/ui/Badge';

export function vehicleName(vehicle: VehicleRef): string {
  return [vehicle.year, vehicle.make, vehicle.model, vehicle.trim].filter(Boolean).join(' ');
}

export function personName(person: Pick<PersonRef, 'firstName' | 'lastName'>): string {
  return `${person.firstName} ${person.lastName}`;
}

export const VEHICLE_STATUS_TONE: Record<VehicleStatus, BadgeTone> = {
  AVAILABLE: 'positive',
  RESERVED: 'warning',
  IN_TRANSIT: 'info',
  SOLD: 'neutral',
  UNAVAILABLE: 'negative',
};

export const LEAD_STATUS_TONE: Record<LeadStatus, BadgeTone> = {
  NEW: 'info',
  CONTACTED: 'neutral',
  QUALIFIED: 'warning',
  APPOINTMENT_SET: 'warning',
  DEAL_AGREED: 'positive',
  WON: 'positive',
  LOST: 'negative',
};

export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, BadgeTone> = {
  SCHEDULED: 'info',
  CONFIRMED: 'positive',
  COMPLETED: 'neutral',
  CANCELLED: 'negative',
  NO_SHOW: 'negative',
};

export const CONVERSATION_STATUS_TONE: Record<ConversationStatus, BadgeTone> = {
  ACTIVE: 'info',
  AWAITING_HUMAN: 'negative',
  HUMAN_ACTIVE: 'warning',
  CLOSED: 'neutral',
};

export const SERVICE_REQUEST_STATUS_TONE: Record<ServiceRequestStatus, BadgeTone> = {
  OPEN: 'info',
  IN_PROGRESS: 'warning',
  AWAITING_CUSTOMER: 'warning',
  COMPLETED: 'positive',
  CANCELLED: 'neutral',
};
