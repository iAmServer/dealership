import type { UserRole as DatabaseUserRole } from '@dealership/database';
import type { UserRole } from '@dealership/types';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** Fails to compile if the Prisma enum and the shared type drift apart. */
export const ROLES_IN_SYNC: Equal<DatabaseUserRole, UserRole> = true;
