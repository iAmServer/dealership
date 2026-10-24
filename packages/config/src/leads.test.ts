import type { LeadStatus } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import {
  appointmentSetPath,
  canTransitionLead,
  dealAgreedPath,
  LEAD_STATUS_TRANSITIONS,
} from './leads.js';

describe('lead status transitions', () => {
  it('follows the sales funnel', () => {
    expect(canTransitionLead('NEW', 'CONTACTED')).toBe(true);
    expect(canTransitionLead('QUALIFIED', 'WON')).toBe(true);
    expect(canTransitionLead('NEW', 'WON')).toBe(false);
  });

  it('treats WON as final and lets LOST be re-opened', () => {
    expect(LEAD_STATUS_TRANSITIONS.WON).toEqual([]);
    expect(canTransitionLead('LOST', 'CONTACTED')).toBe(true);
  });

  it('never allows a no-op transition', () => {
    for (const [from, targets] of Object.entries(LEAD_STATUS_TRANSITIONS)) {
      expect(targets).not.toContain(from as LeadStatus);
    }
  });

  it('moves a lead to APPOINTMENT_SET through valid steps only', () => {
    expect(appointmentSetPath('NEW')).toEqual(['QUALIFIED', 'APPOINTMENT_SET']);
    expect(appointmentSetPath('CONTACTED')).toEqual(['APPOINTMENT_SET']);
    expect(appointmentSetPath('APPOINTMENT_SET')).toEqual([]);
    expect(appointmentSetPath('WON')).toBeNull();
    for (const from of Object.keys(LEAD_STATUS_TRANSITIONS) as LeadStatus[]) {
      let status = from;
      for (const step of appointmentSetPath(from) ?? []) {
        expect(canTransitionLead(status, step), `${status} → ${step}`).toBe(true);
        status = step;
      }
    }
  });

  it('lets the assistant agree a deal, which only staff turn into WON', () => {
    expect(canTransitionLead('QUALIFIED', 'DEAL_AGREED')).toBe(true);
    expect(canTransitionLead('NEW', 'DEAL_AGREED')).toBe(false);
    expect(LEAD_STATUS_TRANSITIONS.DEAL_AGREED).toEqual(['WON', 'LOST', 'QUALIFIED']);
  });

  it('moves a lead to DEAL_AGREED through valid steps only', () => {
    expect(dealAgreedPath('NEW')).toEqual(['QUALIFIED', 'DEAL_AGREED']);
    expect(dealAgreedPath('APPOINTMENT_SET')).toEqual(['DEAL_AGREED']);
    expect(dealAgreedPath('LOST')).toEqual(['CONTACTED', 'QUALIFIED', 'DEAL_AGREED']);
    expect(dealAgreedPath('DEAL_AGREED')).toEqual([]);
    expect(dealAgreedPath('WON')).toBeNull();
    for (const from of Object.keys(LEAD_STATUS_TRANSITIONS) as LeadStatus[]) {
      let status = from;
      for (const step of dealAgreedPath(from) ?? []) {
        expect(canTransitionLead(status, step)).toBe(true);
        status = step;
      }
    }
  });
});
