import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@dealership/types';

export const REQUIRED_PERMISSIONS = 'auth:requiredPermissions';

/** The caller's role must grant every listed permission. */
export const RequirePermissions = (...permissions: [Permission, ...Permission[]]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

/**
 * Any signed-in user may call the route (e.g. `/auth/me`). Exists so every route
 * states its access rule explicitly; a test fails for routes that declare none.
 */
export const AuthenticatedOnly = () => SetMetadata(REQUIRED_PERMISSIONS, []);
