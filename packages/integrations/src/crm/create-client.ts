import type { CrmFieldMapping } from '@dealership/types';
import { HubSpotClient } from '../hubspot/hubspot.client.js';
import { SalesforceClient } from '../salesforce/salesforce.client.js';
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
  if (
    provider === 'SALESFORCE' &&
    credentials.instanceUrl &&
    credentials.clientId &&
    credentials.clientSecret
  )
    return new SalesforceClient(
      {
        instanceUrl: credentials.instanceUrl,
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret,
      },
      mapping,
      options,
    );
  return undefined;
}
