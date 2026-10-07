import type { CrmFieldMapping } from '@dealership/types';
import { HubSpotClient } from '../hubspot/hubspot.client.js';
import type { RemoteCrmClient } from './remote-crm.js';

/** The hosted CRM client for a connection, or undefined for systems that aren't hosted CRMs. */
export function createRemoteCrmClient(
  provider: string,
  credentials: Record<string, string>,
  mapping: CrmFieldMapping = {},
  options: { fetch?: typeof fetch } = {},
): RemoteCrmClient | undefined {
  if (provider === 'HUBSPOT' && credentials.accessToken)
    return new HubSpotClient(credentials.accessToken, mapping, options);
  return undefined;
}
