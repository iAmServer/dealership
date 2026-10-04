import type { CrmFieldMapping, ExternalCustomer, LeadStatus, SyncPage } from '@dealership/types';
import { crmRequest, type CrmHttpOptions } from '../crm/http.js';
import type { RemoteCrmClient, RemoteLead, RemotePerson } from '../crm/remote-crm.js';
import { RateLimiter } from '../rate-limiter.js';

const VERSION = 'v61.0';
const PAGE_SIZE = 200;

/** Salesforce's default lead statuses; a dealership maps its own in Settings. */
const DEFAULT_STATUSES: Record<LeadStatus, string> = {
  NEW: 'Open - Not Contacted',
  CONTACTED: 'Working - Contacted',
  QUALIFIED: 'Working - Contacted',
  APPOINTMENT_SET: 'Working - Contacted',
  WON: 'Closed - Converted',
  LOST: 'Closed - Not Converted',
};

export interface SalesforceCredentials {
  /** E.g. `https://dealer.my.salesforce.com`. */
  instanceUrl: string;
  clientId: string;
  clientSecret: string;
}

interface SalesforceContact {
  Id: string;
  FirstName: string | null;
  LastName: string;
  Email: string | null;
  Phone: string | null;
}

/** A SOQL string literal: backslashes and quotes escaped, so a value can't change the query. */
export const soqlString = (value: string) =>
  `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const toCustomer = (c: SalesforceContact): ExternalCustomer => ({
  externalId: c.Id,
  firstName: c.FirstName ?? '',
  lastName: c.LastName,
  email: c.Email ?? undefined,
  phone: c.Phone ?? undefined,
});

/**
 * Salesforce through a connected app (OAuth 2.0 client credentials, Stage 11.7):
 * contacts are looked up, leads created and updated, notes kept as completed tasks.
 * With Automotive Cloud, the vehicle's VIN goes to the mapped vehicle field.
 */
export class SalesforceClient implements RemoteCrmClient {
  readonly source = 'SALESFORCE' as const;
  private readonly http: CrmHttpOptions;
  private token?: Promise<{ accessToken: string; instanceUrl: string }>;

  constructor(
    private readonly credentials: SalesforceCredentials,
    private readonly mapping: CrmFieldMapping = {},
    options: { fetch?: typeof fetch; limiter?: RateLimiter; retryDelayMs?: number } = {},
  ) {
    this.http = {
      fetch: options.fetch ?? fetch,
      limiter: options.limiter ?? new RateLimiter(5),
      retryDelayMs: options.retryDelayMs,
      system: 'Salesforce',
    };
  }

  async findContact(lookup: { email?: string; phone?: string }): Promise<ExternalCustomer | null> {
    const conditions = [
      ...(lookup.email ? [`Email = ${soqlString(lookup.email)}`] : []),
      ...(lookup.phone ? [`Phone = ${soqlString(lookup.phone)}`] : []),
    ];
    if (!conditions.length) return null;
    const [contact] = await this.query<SalesforceContact>(
      `SELECT Id, FirstName, LastName, Email, Phone FROM Contact WHERE ${conditions.join(' OR ')} LIMIT 1`,
    );
    return contact ? toCustomer(contact) : null;
  }

  async createLead(person: RemotePerson, lead: RemoteLead) {
    const created = await this.call<{ id: string }>('POST', '/sobjects/Lead', {
      FirstName: person.firstName,
      LastName: person.lastName,
      // Required by Salesforce; the convention for an individual customer.
      Company: '[not provided]',
      ...(person.email && { Email: person.email }),
      ...(person.phone && { Phone: person.phone }),
      LeadSource: 'Web',
      ...this.leadFields(lead),
    });
    return { leadId: created.id, contactId: person.contactId };
  }

  async updateLead(leadId: string, changes: Partial<RemoteLead>): Promise<void> {
    const fields = this.leadFields(changes);
    if (Object.keys(fields).length)
      await this.call('PATCH', `/sobjects/Lead/${encodeURIComponent(leadId)}`, fields);
  }

  async addNote(leadId: string, text: string): Promise<void> {
    await this.call('POST', '/sobjects/Task', {
      WhoId: leadId,
      Subject: 'Note from the AI assistant',
      Description: text,
      Status: 'Completed',
    });
  }

  async listContacts(cursor?: string): Promise<SyncPage<ExternalCustomer>> {
    const after = cursor ? `WHERE Id > ${soqlString(cursor)} ` : '';
    const records = await this.query<SalesforceContact>(
      `SELECT Id, FirstName, LastName, Email, Phone FROM Contact ${after}ORDER BY Id LIMIT ${PAGE_SIZE}`,
    );
    return {
      records: records.map(toCustomer),
      nextCursor: records.length === PAGE_SIZE ? records.at(-1)!.Id : undefined,
    };
  }

  async test(): Promise<void> {
    await this.call('GET', '/limits');
  }

  private leadFields(lead: Partial<RemoteLead>): Record<string, string> {
    const vehicleValue = this.mapping.automotiveCloud ? lead.vehicle?.vin : lead.vehicle?.name;
    return {
      ...(lead.status && {
        Status: this.mapping.leadStatus?.[lead.status] ?? DEFAULT_STATUSES[lead.status],
      }),
      ...(lead.notes && { Description: lead.notes }),
      ...(vehicleValue &&
        this.mapping.vehicleField && { [this.mapping.vehicleField]: vehicleValue }),
    };
  }

  private async query<T>(soql: string): Promise<T[]> {
    const { records } = await this.call<{ records: T[] }>(
      'GET',
      `/query?q=${encodeURIComponent(soql)}`,
    );
    return records;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const { accessToken, instanceUrl } = await this.accessToken();
    return crmRequest<T>(this.http, `${instanceUrl}/services/data/${VERSION}${path}`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  }

  /** One token per client (a client lives for one request or one sync). */
  private accessToken() {
    this.token ??= crmRequest<{ access_token: string; instance_url: string }>(
      this.http,
      `${this.credentials.instanceUrl.replace(/\/$/, '')}/services/oauth2/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.credentials.clientId,
          client_secret: this.credentials.clientSecret,
        }),
      },
    ).then((token) => ({ accessToken: token.access_token, instanceUrl: token.instance_url }));
    return this.token;
  }
}
