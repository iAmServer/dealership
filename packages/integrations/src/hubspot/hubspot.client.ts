import type { CrmFieldMapping, ExternalCustomer, LeadStatus, SyncPage } from '@dealership/types';
import { crmRequest, type CrmHttpOptions } from '../crm/http.js';
import type { RemoteCrmClient, RemoteLead, RemotePerson } from '../crm/remote-crm.js';
import { RateLimiter } from '../rate-limiter.js';

const API = 'https://api.hubapi.com';
const CONTACT_PROPERTIES = ['firstname', 'lastname', 'email', 'phone', 'hs_language'];
/** HubSpot-defined association types: deal → contact, note → deal. */
const DEAL_TO_CONTACT = 3;
const NOTE_TO_DEAL = 214;

/** The default sales pipeline's stages; a dealership maps its own in Settings. */
const DEFAULT_STAGES: Record<LeadStatus, string> = {
  NEW: 'appointmentscheduled',
  CONTACTED: 'qualifiedtobuy',
  QUALIFIED: 'presentationscheduled',
  APPOINTMENT_SET: 'decisionmakerboughtin',
  DEAL_AGREED: 'contractsent',
  WON: 'closedwon',
  LOST: 'closedlost',
};

interface HubSpotObject {
  id: string;
  properties: Record<string, string | null>;
}

const toCustomer = ({ id, properties: p }: HubSpotObject): ExternalCustomer => ({
  externalId: id,
  firstName: p.firstname ?? '',
  lastName: p.lastname ?? '',
  email: p.email ?? undefined,
  phone: p.phone ?? undefined,
  preferredLocale: p.hs_language?.toLowerCase().startsWith('fr') ? 'fr-CA' : 'en',
});

/**
 * HubSpot CRM through a private-app token (Stage 11.7): contacts, deals for leads,
 * and notes on deals (CRM v3 API). Tested against recorded responses.
 */
export class HubSpotClient implements RemoteCrmClient {
  readonly source = 'HUBSPOT' as const;
  private readonly http: CrmHttpOptions;

  constructor(
    private readonly accessToken: string,
    private readonly mapping: CrmFieldMapping = {},
    options: { fetch?: typeof fetch; limiter?: RateLimiter; retryDelayMs?: number } = {},
  ) {
    this.http = {
      fetch: options.fetch ?? fetch,
      limiter: options.limiter ?? new RateLimiter(9),
      retryDelayMs: options.retryDelayMs,
      system: 'HubSpot',
    };
  }

  async findContact(lookup: { email?: string; phone?: string }): Promise<ExternalCustomer | null> {
    const filterGroups = [
      ...(lookup.email
        ? [{ filters: [{ propertyName: 'email', operator: 'EQ', value: lookup.email }] }]
        : []),
      ...(lookup.phone
        ? [{ filters: [{ propertyName: 'phone', operator: 'EQ', value: lookup.phone }] }]
        : []),
    ];
    if (!filterGroups.length) return null;
    const { results } = await this.call<{ results: HubSpotObject[] }>(
      'POST',
      '/crm/v3/objects/contacts/search',
      { filterGroups, properties: CONTACT_PROPERTIES, limit: 1 },
    );
    return results[0] ? toCustomer(results[0]) : null;
  }

  async createLead(person: RemotePerson, lead: RemoteLead) {
    const contactId =
      person.contactId ??
      (
        await this.call<HubSpotObject>('POST', '/crm/v3/objects/contacts', {
          properties: {
            firstname: person.firstName,
            lastname: person.lastName,
            ...(person.email && { email: person.email }),
            ...(person.phone && { phone: person.phone }),
            hs_language: person.preferredLocale === 'fr-CA' ? 'fr-ca' : 'en',
          },
        })
      ).id;
    const deal = await this.call<HubSpotObject>('POST', '/crm/v3/objects/deals', {
      properties: {
        dealname: `${person.firstName} ${person.lastName}${lead.vehicle ? ` – ${lead.vehicle.name}` : ''}`,
        pipeline: this.mapping.pipeline ?? 'default',
        ...this.dealProperties(lead),
      },
      associations: [
        {
          to: { id: contactId },
          types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: DEAL_TO_CONTACT }],
        },
      ],
    });
    return { leadId: deal.id, contactId };
  }

  async updateLead(leadId: string, changes: Partial<RemoteLead>): Promise<void> {
    const properties = this.dealProperties(changes);
    if (Object.keys(properties).length)
      await this.call('PATCH', `/crm/v3/objects/deals/${encodeURIComponent(leadId)}`, {
        properties,
      });
  }

  async addNote(leadId: string, text: string): Promise<void> {
    await this.call('POST', '/crm/v3/objects/notes', {
      properties: { hs_note_body: text, hs_timestamp: new Date().toISOString() },
      associations: [
        {
          to: { id: leadId },
          types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: NOTE_TO_DEAL }],
        },
      ],
    });
  }

  async listContacts(cursor?: string): Promise<SyncPage<ExternalCustomer>> {
    const query = new URLSearchParams({ limit: '100', properties: CONTACT_PROPERTIES.join(',') });
    if (cursor) query.set('after', cursor);
    const page = await this.call<{
      results: HubSpotObject[];
      paging?: { next?: { after: string } };
    }>('GET', `/crm/v3/objects/contacts?${query}`);
    return { records: page.results.map(toCustomer), nextCursor: page.paging?.next?.after };
  }

  async test(): Promise<void> {
    await this.call('GET', '/crm/v3/objects/contacts?limit=1');
  }

  private dealProperties(lead: Partial<RemoteLead>): Record<string, string> {
    return {
      ...(lead.status && {
        dealstage: this.mapping.leadStatus?.[lead.status] ?? DEFAULT_STAGES[lead.status],
      }),
      ...(lead.notes && { description: lead.notes }),
      ...(lead.vehicle &&
        this.mapping.vehicleField && { [this.mapping.vehicleField]: lead.vehicle.name }),
    };
  }

  private call<T>(method: string, path: string, body?: unknown): Promise<T> {
    return crmRequest<T>(this.http, `${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  }
}
