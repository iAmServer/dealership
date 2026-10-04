import { describe, expect, it } from 'vitest';
import { SALESFORCE_FIXTURES as F } from '../crm/fixtures.js';
import { replayFetch, type RecordedExchange } from '../crm/replay.js';
import { RateLimiter } from '../rate-limiter.js';
import { SalesforceClient, soqlString } from './salesforce.client.js';

const LOGIN = 'https://dealer.my.salesforce.com';
const DATA = `${LOGIN}/services/data/v61.0`;
const token: RecordedExchange = {
  method: 'POST',
  url: `${LOGIN}/services/oauth2/token`,
  status: 200,
  body: F.token,
};
function client(exchanges: RecordedExchange[], mapping = {}) {
  const replay = replayFetch([token, ...exchanges]);
  const salesforce = new SalesforceClient(
    {
      instanceUrl: `${LOGIN}/`,
      clientId: 'connected-app-id',
      clientSecret: 'connected-app-secret',
    },
    mapping,
    { fetch: replay.fetch, limiter: new RateLimiter(1000), retryDelayMs: 0 },
  );
  return { salesforce, replay };
}
const body = (request: { body?: string }) => JSON.parse(request.body ?? '{}');
const soql = (url: string) => decodeURIComponent(new URL(url).searchParams.get('q') ?? '');

describe('SalesforceClient (recorded responses)', () => {
  it('signs in with client credentials once, then looks up a contact', async () => {
    const { salesforce, replay } = client([
      { method: 'GET', url: `${DATA}/query`, status: 200, body: F.contactQuery },
      { method: 'GET', url: `${DATA}/query`, status: 200, body: F.queryEmpty },
    ]);
    expect(await salesforce.findContact({ email: 'chloe.leblanc@example.com' })).toMatchObject({
      externalId: '0035g00000AbCdEAAV',
      firstName: 'Chloé',
    });
    expect(await salesforce.findContact({ phone: '+15065550199' })).toBeNull();
    const [login, first] = replay.requests;
    expect(new URLSearchParams(login!.body)).toEqual(
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: 'connected-app-id',
        client_secret: 'connected-app-secret',
      }),
    );
    expect(first!.headers.Authorization).toBe(`Bearer ${F.token.access_token}`);
    expect(soql(first!.url)).toBe(
      "SELECT Id, FirstName, LastName, Email, Phone FROM Contact WHERE Email = 'chloe.leblanc@example.com' LIMIT 1",
    );
    expect(replay.requests.filter((r) => r.url.includes('oauth2'))).toHaveLength(1);
  });

  it('escapes values in SOQL so they can’t change the query', async () => {
    expect(soqlString("x' OR Name != '")).toBe("'x\\' OR Name != \\''");
    expect(soqlString('a\\b')).toBe("'a\\\\b'");
    const { salesforce, replay } = client([
      { method: 'GET', url: `${DATA}/query`, status: 200, body: F.queryEmpty },
    ]);
    await salesforce.findContact({ email: "o'brien@example.com" });
    expect(soql(replay.requests[1]!.url)).toContain("Email = 'o\\'brien@example.com'");
  });

  it('creates a lead with mapped status, and with Automotive Cloud the VIN in the vehicle field', async () => {
    const { salesforce, replay } = client(
      [{ method: 'POST', url: `${DATA}/sobjects/Lead`, status: 201, body: F.leadCreated }],
      {
        leadStatus: { NEW: 'New' },
        vehicleField: 'VehicleIdentificationNumber__c',
        automotiveCloud: true,
      },
    );
    expect(
      await salesforce.createLead(
        {
          contactId: '0035g00000AbCdEAAV',
          firstName: 'Chloé',
          lastName: 'Leblanc',
          phone: '+15065550111',
          preferredLocale: 'fr-CA',
        },
        {
          status: 'NEW',
          vehicle: { name: '2026 Nissan Rogue SV', vin: '5N1BT3BB8RC000001' },
          notes: 'Essai routier samedi',
        },
      ),
    ).toEqual({ leadId: '00Q5g00000LeAdIEAZ', contactId: '0035g00000AbCdEAAV' });
    expect(body(replay.requests[1]!)).toEqual({
      FirstName: 'Chloé',
      LastName: 'Leblanc',
      Company: '[not provided]',
      Phone: '+15065550111',
      LeadSource: 'Web',
      Status: 'New',
      Description: 'Essai routier samedi',
      VehicleIdentificationNumber__c: '5N1BT3BB8RC000001',
    });
  });

  it('updates the lead status, logs notes as completed tasks, and reports a bad mapping as CONFLICT', async () => {
    const { salesforce, replay } = client([
      { method: 'PATCH', url: `${DATA}/sobjects/Lead/00Q5g00000LeAdIEAZ`, status: 204 },
      {
        method: 'POST',
        url: `${DATA}/sobjects/Task`,
        status: 201,
        body: { id: '00T1', success: true, errors: [] },
      },
      {
        method: 'PATCH',
        url: `${DATA}/sobjects/Lead/00Q5g00000LeAdIEAZ`,
        status: 400,
        body: F.invalidField,
      },
    ]);
    await salesforce.updateLead('00Q5g00000LeAdIEAZ', { status: 'LOST' });
    await salesforce.addNote('00Q5g00000LeAdIEAZ', 'Bought elsewhere.');
    expect(body(replay.requests[1]!)).toEqual({ Status: 'Closed - Not Converted' });
    expect(body(replay.requests[2]!)).toMatchObject({
      WhoId: '00Q5g00000LeAdIEAZ',
      Status: 'Completed',
    });
    await expect(
      salesforce.updateLead('00Q5g00000LeAdIEAZ', { status: 'WON' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('pages contacts by Id for the sync', async () => {
    const { salesforce, replay } = client([
      { method: 'GET', url: `${DATA}/query`, status: 200, body: F.contactQuery },
    ]);
    const page = await salesforce.listContacts('0035g00000AAAAAAAA');
    expect(page).toMatchObject({
      records: [{ externalId: '0035g00000AbCdEAAV' }],
      nextCursor: undefined,
    });
    expect(soql(replay.requests[1]!.url)).toBe(
      "SELECT Id, FirstName, LastName, Email, Phone FROM Contact WHERE Id > '0035g00000AAAAAAAA' ORDER BY Id LIMIT 200",
    );
  });
});
