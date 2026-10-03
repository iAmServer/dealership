import { describe, expect, it } from 'vitest';
import { canTransitionServiceRequest, SERVICE_REQUEST_TRANSITIONS } from './service.js';

describe('service request transitions', () => {
  it('moves work forward and allows waiting on the customer', () => {
    expect(canTransitionServiceRequest('OPEN', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionServiceRequest('IN_PROGRESS', 'AWAITING_CUSTOMER')).toBe(true);
    expect(canTransitionServiceRequest('AWAITING_CUSTOMER', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionServiceRequest('OPEN', 'COMPLETED')).toBe(false);
  });

  it('treats completed and cancelled requests as final', () => {
    expect(SERVICE_REQUEST_TRANSITIONS.COMPLETED).toEqual([]);
    expect(SERVICE_REQUEST_TRANSITIONS.CANCELLED).toEqual([]);
  });
});
