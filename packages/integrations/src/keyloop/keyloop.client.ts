import { DealershipProviderError } from '../dealership-provider.js';
import type { KeyloopConfig } from './keyloop.types.js';

/** HTTP client for Keyloop. Not implemented until the API is documented (Phase 10). */
export class KeyloopClient {
  constructor(readonly config: KeyloopConfig) {}

  /** Placeholder so callers have a single seam to replace; always throws. */
  request(): never {
    throw new DealershipProviderError(
      'NOT_IMPLEMENTED',
      'Keyloop is not integrated yet: waiting for approved API documentation',
    );
  }
}
