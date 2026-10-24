import type { Permission, UserRole } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, hasPermission, ROLE_PERMISSIONS } from './permissions.js';

const can = (role: UserRole, ...permissions: Permission[]) =>
  permissions.every((permission) => hasPermission(role, permission));
const cannot = (role: UserRole, ...permissions: Permission[]) =>
  permissions.every((permission) => !hasPermission(role, permission));

describe('ROLE_PERMISSIONS (SPEC §6)', () => {
  it('only uses known permissions, without duplicates', () => {
    for (const [role, permissions] of Object.entries(ROLE_PERMISSIONS)) {
      expect(new Set(permissions).size, role).toBe(permissions.length);
      for (const permission of permissions) expect(ALL_PERMISSIONS).toContain(permission);
    }
  });

  it('lets every role read its own dealership', () => {
    for (const role of Object.keys(ROLE_PERMISSIONS) as UserRole[]) {
      expect(hasPermission(role, 'dealership:read'), role).toBe(true);
    }
  });

  it('sales agents view leads, customers and inventory, update leads and request test drives', () => {
    expect(
      can(
        'SALES_AGENT',
        'leads:read',
        'customers:read',
        'inventory:read',
        'leads:manage',
        'test_drives:create',
      ),
    ).toBe(true);
    expect(
      cannot(
        'SALES_AGENT',
        'users:manage',
        'users:read',
        'knowledge:manage',
        'ai:configure',
        'service:manage',
      ),
    ).toBe(true);
  });

  it('service advisors view service, manage appointments and talk to customers', () => {
    expect(
      can('SERVICE_ADVISOR', 'service:read', 'appointments:manage', 'conversations:manage'),
    ).toBe(true);
    expect(cannot('SERVICE_ADVISOR', 'leads:manage', 'users:manage', 'integrations:manage')).toBe(
      true,
    );
  });

  it('only the super admin reviews learning signals', () => {
    expect(can('SUPER_ADMIN', 'learning:review')).toBe(true);
    for (const role of Object.keys(ROLE_PERMISSIONS) as UserRole[]) {
      if (role !== 'SUPER_ADMIN') expect(cannot(role, 'learning:review'), role).toBe(true);
    }
  });

  it('only admins manage users, knowledge, AI, analytics access and integrations', () => {
    const adminOnly: Permission[] = [
      'users:manage',
      'knowledge:manage',
      'ai:configure',
      'integrations:manage',
      'audit:read',
    ];
    expect(can('DEALERSHIP_ADMIN', ...adminOnly, 'analytics:read')).toBe(true);
    for (const role of [
      'SALES_MANAGER',
      'SALES_AGENT',
      'SERVICE_MANAGER',
      'SERVICE_ADVISOR',
      'FINANCE_USER',
    ] as const) {
      expect(cannot(role, ...adminOnly), role).toBe(true);
    }
  });

  it('only managers and admins assign leads to other people', () => {
    expect(can('SALES_MANAGER', 'leads:assign') && can('DEALERSHIP_ADMIN', 'leads:assign')).toBe(
      true,
    );
    expect(cannot('SALES_AGENT', 'leads:assign')).toBe(true);
  });

  it('finance users are read-only', () => {
    expect(ROLE_PERMISSIONS.FINANCE_USER.every((permission) => permission.endsWith(':read'))).toBe(
      true,
    );
  });
});
