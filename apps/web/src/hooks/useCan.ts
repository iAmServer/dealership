'use client';

import { hasPermission } from '@dealership/config';
import type { Permission } from '@dealership/types';
import { useAuthStore } from '@/lib/auth-store';

/** UI hint only: the API enforces every permission itself. */
export function useCan(permission: Permission): boolean {
  const role = useAuthStore((state) => state.user?.role);
  return role ? hasPermission(role, permission) : false;
}
