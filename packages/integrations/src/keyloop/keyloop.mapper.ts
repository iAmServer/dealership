import type { Customer, Vehicle } from '@dealership/types';
import { DealershipProviderError } from '../dealership-provider.js';

/**
 * Keyloop → domain mapping. The input is `unknown` because Keyloop's payloads
 * are not documented yet; the mapping is written in Phase 10, against
 * recorded fixtures from the real API.
 */
function notImplemented(): never {
  throw new DealershipProviderError('NOT_IMPLEMENTED', 'Keyloop mapping is not implemented yet');
}

export function mapKeyloopVehicle(_payload: unknown, _dealershipId: string): Vehicle {
  return notImplemented();
}

export function mapKeyloopCustomer(_payload: unknown, _dealershipId: string): Customer {
  return notImplemented();
}
