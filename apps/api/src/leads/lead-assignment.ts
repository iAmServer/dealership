import { ForbiddenException } from '@nestjs/common';
import { hasPermission } from '@dealership/config';
import type { AuthPrincipal } from '@dealership/types';
import { apiError } from '../common/api-error.js';

/**
 * Without `leads:assign`, a user may only take an unassigned lead (or one already
 * theirs) or let go of their own. Moving a colleague's lead needs a manager.
 */
export function assertMayAssign(
  principal: AuthPrincipal,
  current: string | null | undefined,
  next: string | null | undefined,
): void {
  if (current === next || hasPermission(principal.role, 'leads:assign')) return;
  const self = principal.userId;
  const takingFree =
    (current === null || current === undefined || current === self) && next === self;
  const releasingOwn = current === self && (next === null || next === undefined);
  if (takingFree || releasingOwn) return;
  throw new ForbiddenException(
    apiError('AUTH_FORBIDDEN', 'Only managers can assign leads to other people'),
  );
}
