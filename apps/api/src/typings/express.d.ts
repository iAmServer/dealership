import type { AuthPrincipal } from '@dealership/types';
import type { TenantContext } from '../tenancy/tenant-context.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by JwtAuthGuard from a verified access token. */
      principal?: AuthPrincipal;
      /** Set by TenantGuard; read it with @CurrentTenant(). */
      tenant?: TenantContext;
    }
  }
}
