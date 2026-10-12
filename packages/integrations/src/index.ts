export {
  DealershipProviderError,
  type DealershipProvider,
  type DealershipProviderErrorCode,
} from './dealership-provider.js';
export type { VehicleDiagnosticsProvider } from './diagnostics/vehicle-diagnostics-provider.js';
export {
  DIAGNOSTIC_PROFILES,
  MockVehicleDiagnosticsProvider,
  type DiagnosticsFixture,
} from './diagnostics/mock-vehicle-diagnostics.provider.js';
export {
  findOpenSlots,
  type BookedInterval,
  type OpeningHours,
  type ScheduleRules,
  type TypeSchedule,
} from './mock/availability.js';
export { MockDealershipProvider, type ProviderDb } from './mock/mock-dealership.provider.js';
export { APPOINTMENT_DEPARTMENT, defaultScheduleRules, type Department } from './mock/schedule.js';
export { toAppointment, toCustomer, toLead, toServiceRecord, toVehicle } from './domain-mappers.js';
export {
  documentStorageKey,
  LocalFileStorage,
  StorageKeyError,
  type FileStorage,
} from './storage/file-storage.js';
export {
  MockNotificationProvider,
  type SentMessage,
} from './notifications/mock-notification.provider.js';
export {
  isValidTwilioSignature,
  NotificationProviderError,
  TwilioNotificationProvider,
  type TwilioConfig,
} from './notifications/twilio-notification.provider.js';
export {
  composeDealershipProvider,
  type CrmProvider,
  type DmsProvider,
  type InventoryProvider,
} from './dealership-provider.js';
export {
  MERLIN_TEST_INVENTORY,
  SimulatedMerlinClient,
  type MerlinClient,
  type MerlinQuery,
  type MerlinVehicle,
} from './merlin/merlin.client.js';
export { MerlinInventoryProvider } from './merlin/merlin.provider.js';
export {
  SimulatedSertiClient,
  type SertiBookingRequest,
  type SertiClient,
  type SertiServiceVisit,
} from './serti/serti.client.js';
export { SertiDmsProvider } from './serti/serti.provider.js';
export { RateLimiter } from './rate-limiter.js';
export {
  CRM_CONTRACT,
  DMS_CONTRACT,
  INVENTORY_CONTRACT,
  type InventoryFixture,
  type ContractCase,
  type CrmFixture,
  type DmsFixture,
} from './contract/provider-contract.js';
export { SmtpEmailProvider } from './notifications/smtp-email.provider.js';
export { buildAdfLead, escapeXml, validateAdf, type AdfLead } from './adf/adf.js';
export { crmRequest } from './crm/http.js';
export {
  MirroredCrmProvider,
  type RemoteCrmClient,
  type RemoteLead,
  type RemotePerson,
} from './crm/remote-crm.js';
export { createRemoteCrmClient } from './crm/create-client.js';
export { replayFetch, type RecordedExchange } from './crm/replay.js';
export { HubSpotClient } from './hubspot/hubspot.client.js';
export { HUBSPOT_FIXTURES } from './crm/fixtures.js';
