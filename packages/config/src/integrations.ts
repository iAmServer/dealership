import type {
  IntegrationProviderId,
  IntegrationProviderInfo,
  IntegrationSide,
} from '@dealership/types';

/** Systems a dealership can connect (Stage 11.1). The mock needs no credentials. */
export const INTEGRATION_PROVIDERS: readonly IntegrationProviderInfo[] = [
  {
    id: 'MOCK',
    label: 'Demo data (built in)',
    sides: ['CRM', 'DMS'],
    availability: 'AVAILABLE',
    credentialFields: [],
  },
  {
    id: 'HUBSPOT',
    label: 'HubSpot',
    sides: ['CRM'],
    availability: 'AVAILABLE',
    credentialFields: [{ name: 'accessToken', secret: true }],
  },
];

export const INTEGRATION_SIDES = ['CRM', 'DMS'] as const satisfies readonly IntegrationSide[];

export const findIntegrationProvider = (id: string) =>
  INTEGRATION_PROVIDERS.find((provider) => provider.id === id);

/** Requests per second a sync may make to each system; partners' published limits once known. */
export const PROVIDER_RATE_LIMITS: Partial<Record<IntegrationProviderId, number>> = {
  HUBSPOT: 9,
};
export const DEFAULT_PROVIDER_RATE_LIMIT = 2;

/** Associated data for sealed integration credentials: they open only for this dealership, side and system. */
export const integrationCredentialContext = (
  dealershipId: string,
  side: IntegrationSide,
  provider: string,
) => `integration:${dealershipId}:${side}:${provider}`;
