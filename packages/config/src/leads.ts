import type { LeadStatus } from '@dealership/types';

/**
 * Allowed lead status changes. WON is final. A LOST lead can be re-opened by
 * contacting the customer again, and an appointment or agreed deal that falls
 * through sends the lead back to QUALIFIED. DEAL_AGREED is the assistant's
 * close (Stage 5.3); staff make it WON once the paperwork is done.
 */
export const LEAD_STATUS_TRANSITIONS: Record<LeadStatus, readonly LeadStatus[]> = {
  NEW: ['CONTACTED', 'QUALIFIED', 'LOST'],
  CONTACTED: ['QUALIFIED', 'APPOINTMENT_SET', 'LOST'],
  QUALIFIED: ['APPOINTMENT_SET', 'DEAL_AGREED', 'WON', 'LOST'],
  APPOINTMENT_SET: ['QUALIFIED', 'DEAL_AGREED', 'WON', 'LOST'],
  DEAL_AGREED: ['WON', 'LOST', 'QUALIFIED'],
  WON: [],
  LOST: ['CONTACTED'],
};

export function canTransitionLead(from: LeadStatus, to: LeadStatus): boolean {
  return LEAD_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * The status changes a booked appointment makes, or `null` when the lead can't
 * take one (WON). A customer who books is qualified, so a NEW lead goes through
 * QUALIFIED; each step is a valid transition, recorded in the lead's history.
 */
export function appointmentSetPath(from: LeadStatus): LeadStatus[] | null {
  if (from === 'APPOINTMENT_SET') return [];
  if (from === 'NEW') return ['QUALIFIED', 'APPOINTMENT_SET'];
  if (from === 'LOST') return ['CONTACTED', 'APPOINTMENT_SET'];
  return canTransitionLead(from, 'APPOINTMENT_SET') ? ['APPOINTMENT_SET'] : null;
}

/**
 * The status changes an agreed deal makes, or `null` when the lead can't take one
 * (WON). Like `appointmentSetPath`, each step is a valid, recorded transition.
 */
export function dealAgreedPath(from: LeadStatus): LeadStatus[] | null {
  if (from === 'DEAL_AGREED') return [];
  if (from === 'NEW' || from === 'CONTACTED') return ['QUALIFIED', 'DEAL_AGREED'];
  if (from === 'LOST') return ['CONTACTED', 'QUALIFIED', 'DEAL_AGREED'];
  return canTransitionLead(from, 'DEAL_AGREED') ? ['DEAL_AGREED'] : null;
}

/** Roles a lead can be assigned to. */
export const LEAD_ASSIGNEE_ROLES = ['SALES_AGENT', 'SALES_MANAGER'] as const;
