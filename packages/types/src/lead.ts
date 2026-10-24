export type LeadStatus =
  'NEW' | 'CONTACTED' | 'QUALIFIED' | 'APPOINTMENT_SET' | 'DEAL_AGREED' | 'WON' | 'LOST';

export type LeadSource =
  'WEB_CHAT' | 'SMS' | 'VOICE' | 'WEBSITE_FORM' | 'PHONE' | 'WALK_IN' | 'REFERRAL' | 'OTHER';

export interface Lead {
  id: string;
  dealershipId: string;
  customerId: string;
  vehicleId?: string;
  assignedUserId?: string;
  status: LeadStatus;
  source: LeadSource;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLeadRequest {
  customerId: string;
  source: LeadSource;
  vehicleId?: string;
  assignedUserId?: string;
  notes?: string;
}

/** `null` clears an optional field; omitted fields are left unchanged. */
export interface UpdateLeadRequest {
  status?: LeadStatus;
  vehicleId?: string | null;
  assignedUserId?: string | null;
  notes?: string | null;
}

export type LeadActivityType =
  'CREATED' | 'STATUS_CHANGED' | 'ASSIGNED' | 'VEHICLE_CHANGED' | 'NOTE_ADDED';

export interface LeadActivity {
  id: string;
  leadId: string;
  type: LeadActivityType;
  /** USER for staff, AI for agents (Phase 4+), SYSTEM for automation. */
  actorType: 'USER' | 'AI' | 'SYSTEM';
  actor?: { id: string; firstName: string; lastName: string };
  fromValue?: string;
  toValue?: string;
  note?: string;
  createdAt: string;
}
