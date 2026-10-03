export type LeadStatus = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'APPOINTMENT_SET' | 'WON' | 'LOST';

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
