import type {
  IntegrationProviderId,
  IntegrationProviderInfo,
  IntegrationSide,
} from '@dealership/types';

/**
 * Systems a dealership can connect (Stage 11.1). Partner systems are GATED until
 * access, auth and approved docs exist (ROADMAP gates); Keyloop also needs
 * `KEYLOOP_ENABLED`. The mock needs no credentials.
 */
export const INTEGRATION_PROVIDERS: readonly IntegrationProviderInfo[] = [
  {
    id: 'MOCK',
    label: 'Demo data (built in)',
    sides: ['CRM', 'DMS'],
    availability: 'AVAILABLE',
    credentialFields: [],
  },
  {
    id: 'KEYLOOP',
    label: 'Keyloop',
    sides: ['CRM', 'DMS'],
    availability: 'GATED',
    credentialFields: [
      { name: 'clientId', secret: false },
      { name: 'clientSecret', secret: true },
    ],
  },
  {
    id: 'HUBSPOT',
    label: 'HubSpot',
    sides: ['CRM'],
    availability: 'AVAILABLE',
    credentialFields: [{ name: 'accessToken', secret: true }],
  },
  {
    id: 'SALESFORCE',
    label: 'Salesforce',
    sides: ['CRM'],
    availability: 'AVAILABLE',
    credentialFields: [
      { name: 'instanceUrl', secret: false },
      { name: 'clientId', secret: false },
      { name: 'clientSecret', secret: true },
    ],
  },
  {
    id: 'VINSOLUTIONS',
    label: 'VinSolutions',
    sides: ['CRM'],
    availability: 'GATED',
    credentialFields: [],
  },
  {
    id: 'ELEAD',
    label: 'Elead (CDK)',
    sides: ['CRM'],
    availability: 'GATED',
    credentialFields: [],
  },
  {
    id: 'DEALERSOCKET',
    label: 'DealerSocket',
    sides: ['CRM'],
    availability: 'GATED',
    credentialFields: [],
  },
  { id: 'CDK', label: 'CDK Drive', sides: ['DMS'], availability: 'GATED', credentialFields: [] },
  {
    id: 'REYNOLDS',
    label: 'Reynolds and Reynolds',
    sides: ['DMS'],
    availability: 'GATED',
    credentialFields: [],
  },
  { id: 'PBS', label: 'PBS Systems', sides: ['DMS'], availability: 'GATED', credentialFields: [] },
  {
    id: 'DEALERTRACK',
    label: 'Dealertrack DMS',
    sides: ['DMS'],
    availability: 'GATED',
    credentialFields: [],
  },
];

export const INTEGRATION_SIDES = ['CRM', 'DMS'] as const satisfies readonly IntegrationSide[];

export const findIntegrationProvider = (id: string) =>
  INTEGRATION_PROVIDERS.find((provider) => provider.id === id);

/** Requests per second a sync may make to each system; partners' published limits once known. */
export const PROVIDER_RATE_LIMITS: Partial<Record<IntegrationProviderId, number>> = {
  KEYLOOP: 5,
  HUBSPOT: 9,
  SALESFORCE: 5,
};
export const DEFAULT_PROVIDER_RATE_LIMIT = 2;

/** Associated data for sealed integration credentials: they open only for this dealership, side and system. */
export const integrationCredentialContext = (
  dealershipId: string,
  side: IntegrationSide,
  provider: string,
) => `integration:${dealershipId}:${side}:${provider}`;
