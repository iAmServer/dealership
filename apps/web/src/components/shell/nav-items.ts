import type { Permission } from '@dealership/types';

export interface NavItem {
  key:
    | 'dashboard'
    | 'conversations'
    | 'leads'
    | 'customers'
    | 'inventory'
    | 'appointments'
    | 'service'
    | 'knowledge'
    | 'aiActivity'
    | 'settings';
  href: string;
  /** Hidden from users without it. The API enforces the same rule. */
  permission: Permission;
  /** Sections from SPEC §32 that later stages build. */
  comingSoon?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', href: '/dashboard', permission: 'dealership:read' },
  {
    key: 'conversations',
    href: '/conversations',
    permission: 'conversations:read',
    comingSoon: true,
  },
  { key: 'leads', href: '/leads', permission: 'leads:read' },
  { key: 'customers', href: '/customers', permission: 'customers:read' },
  { key: 'inventory', href: '/vehicles', permission: 'inventory:read' },
  { key: 'appointments', href: '/appointments', permission: 'appointments:read' },
  { key: 'service', href: '/service', permission: 'service:read', comingSoon: true },
  { key: 'knowledge', href: '/knowledge', permission: 'knowledge:read', comingSoon: true },
  { key: 'aiActivity', href: '/ai-activity', permission: 'analytics:read', comingSoon: true },
  { key: 'settings', href: '/settings', permission: 'dealership:manage', comingSoon: true },
];
