import type { ServiceRequestStatus } from '@dealership/types';

/** Allowed service request status changes. COMPLETED and CANCELLED are final. */
export const SERVICE_REQUEST_TRANSITIONS: Record<
  ServiceRequestStatus,
  readonly ServiceRequestStatus[]
> = {
  OPEN: ['IN_PROGRESS', 'AWAITING_CUSTOMER', 'CANCELLED'],
  IN_PROGRESS: ['AWAITING_CUSTOMER', 'COMPLETED', 'CANCELLED'],
  AWAITING_CUSTOMER: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionServiceRequest(
  from: ServiceRequestStatus,
  to: ServiceRequestStatus,
): boolean {
  return SERVICE_REQUEST_TRANSITIONS[from].includes(to);
}
