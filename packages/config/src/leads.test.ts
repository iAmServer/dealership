import type { LeadStatus } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { canTransitionLead, LEAD_STATUS_TRANSITIONS } from './leads.js';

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
});
