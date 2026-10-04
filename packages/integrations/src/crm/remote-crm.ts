import { upsertSyncedCustomer, type DataSource } from '@dealership/database';
import type {
  CreateLeadRequest,
  Customer,
  CustomerLookup,
  ExternalCustomer,
  Lead,
  LeadStatus,
  SyncPage,
  UpdateLeadRequest,
} from '@dealership/types';
import { DealershipProviderError, type CrmProvider } from '../dealership-provider.js';
import type { ProviderDb } from '../mock/mock-dealership.provider.js';

export interface RemoteLead {
  status: LeadStatus;
  /** E.g. `2026 Nissan Rogue SV`, with its VIN for Automotive Cloud. */
  vehicle?: { name: string; vin: string };
  notes?: string;
}

/** The customer as the CRM gets them; `contactId` when the CRM already knows them. */
export interface RemotePerson {
  contactId?: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  preferredLocale: 'en' | 'fr-CA';
}

/** What a hosted CRM (HubSpot, Salesforce) does for us; each client maps it to its own API. */
export interface RemoteCrmClient {
  readonly source: DataSource;
  findContact(lookup: { email?: string; phone?: string }): Promise<ExternalCustomer | null>;
  /**
   * Creates the deal (HubSpot, creating the contact if needed) or lead (Salesforce).
   * Returns its id, and the contact's id when the CRM has one.
   */
  createLead(
    person: RemotePerson,
    lead: RemoteLead,
  ): Promise<{ leadId: string; contactId?: string }>;
  updateLead(leadId: string, changes: Partial<RemoteLead>): Promise<void>;
  addNote(leadId: string, text: string): Promise<void>;
  listContacts(cursor?: string): Promise<SyncPage<ExternalCustomer>>;
  test(): Promise<void>;
}

/**
 * A hosted CRM behind the app's CRM interface (Stage 11.7). Leads, activities and
 * follow-ups live in the local database, so writes go to both: the local record is
 * created through `local` and mapped to the CRM's record (`source` + `externalId`).
 * Lookups ask the CRM first and import what it knows, so the system of record wins.
 */
export class MirroredCrmProvider implements CrmProvider {
  readonly dealershipId: string;

  constructor(
    private readonly local: CrmProvider,
    private readonly remote: RemoteCrmClient,
    private readonly db: ProviderDb,
  ) {
    this.dealershipId = local.dealershipId;
  }

  async findCustomer(input: CustomerLookup): Promise<Customer | null> {
    if (input.email || input.phone) {
      const contact = await this.remote.findContact({ email: input.email, phone: input.phone });
      if (contact)
        await upsertSyncedCustomer(this.db, this.dealershipId, this.remote.source, contact);
    }
    return this.local.findCustomer(input);
  }

  async createLead(request: CreateLeadRequest): Promise<Lead> {
    // The CRM first: if it's down, nothing is half-created here (the assistant hands off).
    const { customer, person } = await this.personFor(request.customerId);
    const created = await this.remote.createLead(person, {
      status: 'NEW',
      vehicle: await this.vehicle(request.vehicleId),
      notes: request.notes,
    });
    const lead = await this.local.createLead(request);
    await this.db.lead.update({
      where: { id: lead.id },
      data: { dataSource: this.remote.source, externalId: created.leadId },
    });
    if (created.contactId && created.contactId !== person.contactId)
      await this.db.customer.update({
        where: { id: customer.id },
        data: { source: this.remote.source, externalId: created.contactId },
      });
    return lead;
  }

  async updateLead(leadId: string, request: UpdateLeadRequest): Promise<Lead> {
    const lead = await this.local.updateLead(leadId, request);
    const row = await this.db.lead.findFirst({
      where: { id: leadId, dealershipId: this.dealershipId },
    });
    if (row?.externalId && row.dataSource === this.remote.source) {
      await this.remote.updateLead(row.externalId, {
        ...(request.status && { status: request.status }),
        ...(request.vehicleId && { vehicle: await this.vehicle(request.vehicleId) }),
      });
      if (request.notes) await this.remote.addNote(row.externalId, request.notes);
    }
    return lead;
  }

  testConnection(): Promise<void> {
    return this.remote.test();
  }

  syncCustomers(cursor?: string): Promise<SyncPage<ExternalCustomer>> {
    return this.remote.listContacts(cursor);
  }

  /** The customer for the CRM, with their contact id when mapped already or found by email/phone. */
  private async personFor(customerId: string) {
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, dealershipId: this.dealershipId },
    });
    if (!customer) throw new DealershipProviderError('NOT_FOUND', 'Customer not found');
    const lookup = { email: customer.email ?? undefined, phone: customer.phone ?? undefined };
    const mapped = customer.source === this.remote.source ? customer.externalId : null;
    const contactId =
      mapped ??
      (lookup.email || lookup.phone
        ? (await this.remote.findContact(lookup))?.externalId
        : undefined);
    const person: RemotePerson = {
      contactId: contactId ?? undefined,
      firstName: customer.firstName,
      lastName: customer.lastName,
      ...lookup,
      preferredLocale: customer.preferredLocale === 'fr-CA' ? 'fr-CA' : 'en',
    };
    return { customer, person };
  }

  private async vehicle(vehicleId?: string): Promise<RemoteLead['vehicle']> {
    if (!vehicleId) return undefined;
    const v = await this.db.vehicle.findFirst({
      where: { id: vehicleId, dealershipId: this.dealershipId },
    });
    return v
      ? { name: [v.year, v.make, v.model, v.trim].filter(Boolean).join(' '), vin: v.vin }
      : undefined;
  }
}
