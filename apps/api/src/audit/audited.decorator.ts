import { SetMetadata } from '@nestjs/common';

export const AUDIT_ACTION = 'audit:action';

export interface AuditMetadata {
  /** e.g. `lead.updated`. */
  action: string;
  entityType: string;
}

/**
 * Records a successful call of this route in the audit log, with the request body
 * (secrets redacted) as `changes`. Every mutating route must be @Audited or
 * @NotAudited; a test enforces it.
 */
export const Audited = (action: string, entityType: string) =>
  SetMetadata(AUDIT_ACTION, { action, entityType } satisfies AuditMetadata);

/** For mutating routes that write their own, more specific audit events (e.g. auth). */
export const NotAudited = (_reason: string) => SetMetadata(AUDIT_ACTION, null);
