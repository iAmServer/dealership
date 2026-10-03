import type { AuthPrincipal } from '@dealership/types';

declare global {
  namespace Express {
    interface Request {
      /** Set by JwtAuthGuard from a verified access token. */
      principal?: AuthPrincipal;
    }
  }
}
