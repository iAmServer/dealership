import type { Permission, UserRole } from '@dealership/types';

export const ALL_PERMISSIONS = [
  'dealership:read',
  'dealership:manage',
  'users:read',
  'users:manage',
  'inventory:read',
  'inventory:manage',
  'customers:read',
  'customers:manage',
  'leads:read',
  'leads:manage',
  /** Assign leads to other people. Without it, users can only take a lead themselves. */
  'leads:assign',
  'appointments:read',
  'appointments:manage',
  'test_drives:create',
  'service:read',
  'service:manage',
  'conversations:read',
  'conversations:manage',
  'knowledge:read',
  'knowledge:manage',
  'ai:configure',
  'analytics:read',
  'integrations:manage',
  'audit:read',
  /** Review learning signals (Stage 13.1). Platform staff only: no dealership role has it. */
  'learning:review',
] as const satisfies readonly Permission[];

/**
 * Role → permissions (SPEC §6). The single source of truth: the API enforces it
 * and the web app uses it only to hide controls a user cannot use.
 * SUPER_ADMIN also has cross-dealership access, granted separately by tenancy.
 */
export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  DEALERSHIP_ADMIN: ALL_PERMISSIONS.filter((permission) => permission !== 'learning:review'),
  SALES_MANAGER: [
    'dealership:read',
    'users:read',
    'inventory:read',
    'customers:read',
    'customers:manage',
    'leads:read',
    'leads:manage',
    'leads:assign',
    'appointments:read',
    'appointments:manage',
    'test_drives:create',
    'conversations:read',
    'conversations:manage',
    'knowledge:read',
    'analytics:read',
  ],
  SALES_AGENT: [
    'dealership:read',
    'inventory:read',
    'customers:read',
    'leads:read',
    'leads:manage',
    'appointments:read',
    'test_drives:create',
    'conversations:read',
    'conversations:manage',
    'knowledge:read',
  ],
  SERVICE_MANAGER: [
    'dealership:read',
    'users:read',
    'inventory:read',
    'customers:read',
    'customers:manage',
    'appointments:read',
    'appointments:manage',
    'service:read',
    'service:manage',
    'conversations:read',
    'conversations:manage',
    'knowledge:read',
    'analytics:read',
  ],
  SERVICE_ADVISOR: [
    'dealership:read',
    'customers:read',
    'appointments:read',
    'appointments:manage',
    'service:read',
    'conversations:read',
    'conversations:manage',
    'knowledge:read',
  ],
  FINANCE_USER: [
    'dealership:read',
    'inventory:read',
    'customers:read',
    'leads:read',
    'conversations:read',
    'knowledge:read',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
