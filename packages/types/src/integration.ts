/** CRM and DMS integrations (Stage 11.1, SPEC §9). */

export type IntegrationSide = 'CRM' | 'DMS';

/** A system a dealership can connect; also the `source` of records synced from it. */
export type IntegrationProviderId =
  | 'MOCK'
  | 'KEYLOOP'
  | 'VINSOLUTIONS'
  | 'ELEAD'
  | 'DEALERSOCKET'
  | 'CDK'
  | 'REYNOLDS'
  | 'PBS'
  | 'DEALERTRACK'
  | 'HUBSPOT'
  | 'SALESFORCE';

/** AVAILABLE can be picked; GATED waits for partner access (ROADMAP Phase 10/11 gates). */
export type IntegrationAvailability = 'AVAILABLE' | 'GATED';

export interface IntegrationCredentialField {
  name: string;
  /** Secrets are never shown again after saving. */
  secret: boolean;
}

export interface IntegrationProviderInfo {
  id: IntegrationProviderId;
  label: string;
  sides: IntegrationSide[];
  availability: IntegrationAvailability;
  credentialFields: IntegrationCredentialField[];
}

export type IntegrationStatus = 'NOT_TESTED' | 'CONNECTED' | 'ERROR';

/** One side's connection as the API shows it: never the credentials themselves. */
export interface IntegrationConnectionView {
  side: IntegrationSide;
  provider: IntegrationProviderId;
  status: IntegrationStatus;
  /** Credential fields that have a saved value. */
  savedFields: string[];
  lastTestedAt?: string;
  lastSyncAt?: string;
  /** The last test or sync failure, shown instead of failing silently. */
  lastError?: string;
  fieldMapping?: CrmFieldMapping;
}

export interface IntegrationsResponse {
  connections: Record<IntegrationSide, IntegrationConnectionView>;
  providers: IntegrationProviderInfo[];
  /** False without a master key: providers that need credentials can't be saved. */
  canStoreCredentials: boolean;
  /** ADF/XML lead delivery by email to the CRM (Stage 11.6); off without an address. */
  leadDelivery: { adfEmail?: string };
}

export interface UpdateIntegrationRequest {
  provider: IntegrationProviderId;
  /** Omitted fields keep their saved value. */
  credentials?: Record<string, string>;
  /** Not secret; replaces the saved mapping when given. */
  fieldMapping?: CrmFieldMapping;
}

/**
 * How a dealership's CRM names things (Stage 11.7), configured per dealership:
 * the CRM stage or status for each of our lead statuses, and custom fields.
 */
export interface CrmFieldMapping {
  /** E.g. HubSpot deal stages or Salesforce lead statuses, by our lead status. */
  leadStatus?: Partial<
    Record<'NEW' | 'CONTACTED' | 'QUALIFIED' | 'APPOINTMENT_SET' | 'WON' | 'LOST', string>
  >;
  /** A custom field that receives the vehicle of interest, e.g. `vehicle_of_interest__c`. */
  vehicleField?: string;
  /** Salesforce Automotive Cloud: the lead's vehicle goes to `vehicleField` as the VIN. */
  automotiveCloud?: boolean;
  /** HubSpot deal pipeline (default `default`). */
  pipeline?: string;
}

/** A customer as a CRM sends it during a sync. */
export interface ExternalCustomer {
  externalId: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  preferredLocale?: 'en' | 'fr-CA';
}

/** An inventory vehicle as a DMS sends it during a sync. */
export interface ExternalVehicle {
  externalId: string;
  vin: string;
  stockNumber?: string;
  year: number;
  make: string;
  model: string;
  trim?: string;
  condition: 'NEW' | 'USED' | 'CERTIFIED';
  status: 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'IN_TRANSIT' | 'UNAVAILABLE';
  price?: number;
  mileage?: number;
}

export interface SyncPage<T> {
  records: T[];
  /** Absent on the last page. */
  nextCursor?: string;
}

/** A `crm-sync` / `inventory-sync` job. */
export interface SyncJob {
  dealershipId: string;
  side: IntegrationSide;
}
