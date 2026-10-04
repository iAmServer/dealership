import { describe, expect, it } from 'vitest';
import { HUBSPOT_FIXTURES as F } from '../crm/fixtures.js';
import { replayFetch, type RecordedExchange } from '../crm/replay.js';
import { DealershipProviderError } from '../dealership-provider.js';
import { RateLimiter } from '../rate-limiter.js';
import { HubSpotClient } from './hubspot.client.js';

const API = 'https://api.hubapi.com';
function client(exchanges: RecordedExchange[], mapping = {}) {
  const replay = replayFetch(exchanges);
  const hubspot = new HubSpotClient('pat-na1-test-token', mapping, {
    fetch: replay.fetch,
    limiter: new RateLimiter(1000),
    retryDelayMs: 0,
  });
  return { hubspot, replay };
}
const body = (request: { body?: string }) => JSON.parse(request.body ?? '{}');

describe('HubSpotClient (recorded responses)', () => {
  it('finds a contact by email or phone, with the private-app token', async () => {
    const { hubspot, replay } = client([
      {
        method: 'POST',
        url: `${API}/crm/v3/objects/contacts/search`,
        status: 200,
        body: F.contactSearch,
      },
    ]);
    expect(
      await hubspot.findContact({ email: 'chloe.leblanc@example.com', phone: '+15065550111' }),
    ).toEqual({
      externalId: '51',
      firstName: 'Chloé',
      lastName: 'Leblanc',
      email: 'chloe.leblanc@example.com',
      phone: '+15065550111',
      preferredLocale: 'fr-CA',
    });
    const [request] = replay.requests;
    expect(request!.headers.Authorization).toBe('Bearer pat-na1-test-token');
    expect(body(request!).filterGroups).toEqual([
      { filters: [{ propertyName: 'email', operator: 'EQ', value: 'chloe.leblanc@example.com' }] },
      { filters: [{ propertyName: 'phone', operator: 'EQ', value: '+15065550111' }] },
    ]);
  });

  it('creates the contact and a deal in the mapped stage, with the vehicle in the custom field', async () => {
    const { hubspot, replay } = client(
      [
        {
          method: 'POST',
          url: `${API}/crm/v3/objects/contacts`,
          status: 201,
          body: F.contactCreated,
        },
        { method: 'POST', url: `${API}/crm/v3/objects/deals`, status: 201, body: F.dealCreated },
      ],
      { leadStatus: { NEW: 'lead_in' }, vehicleField: 'vehicle_of_interest', pipeline: 'sales' },
    );
    expect(
      await hubspot.createLead(
        {
          firstName: 'Noah',
          lastName: 'Cormier',
          email: 'noah.cormier@example.com',
          preferredLocale: 'en',
        },
        {
          status: 'NEW',
          vehicle: { name: '2026 Nissan Rogue SV', vin: '5N1BT3BB8RC000001' },
          notes: 'Wants AWD',
        },
      ),
    ).toEqual({ leadId: '9001', contactId: '77' });
    expect(body(replay.requests[0]!).properties).toMatchObject({
      firstname: 'Noah',
      hs_language: 'en',
    });
    expect(body(replay.requests[1]!)).toEqual({
      properties: {
        dealname: 'Noah Cormier – 2026 Nissan Rogue SV',
        pipeline: 'sales',
        dealstage: 'lead_in',
        description: 'Wants AWD',
        vehicle_of_interest: '2026 Nissan Rogue SV',
      },
      associations: [
        {
          to: { id: '77' },
          types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 3 }],
        },
      ],
    });
  });

  it('updates the deal stage and adds notes to the deal', async () => {
    const { hubspot, replay } = client([
      {
        method: 'PATCH',
        url: `${API}/crm/v3/objects/deals/9001`,
        status: 200,
        body: F.dealCreated,
      },
      { method: 'POST', url: `${API}/crm/v3/objects/notes`, status: 201, body: { id: '3' } },
    ]);
    await hubspot.updateLead('9001', { status: 'WON' });
    await hubspot.addNote('9001', 'Signed today.');
    expect(body(replay.requests[0]!)).toEqual({ properties: { dealstage: 'closedwon' } });
    expect(body(replay.requests[1]!).associations[0].types[0].associationTypeId).toBe(214);
  });

  it('pages through contacts for the sync', async () => {
    const { hubspot, replay } = client([
      {
        method: 'GET',
        url: `${API}/crm/v3/objects/contacts?limit=100`,
        status: 200,
        body: F.contactsPage,
      },
    ]);
    const page = await hubspot.listContacts('51');
    expect(page.nextCursor).toBe('53');
    expect(page.records.map((r) => [r.externalId, r.preferredLocale])).toEqual([
      ['51', 'fr-CA'],
      ['52', 'en'],
    ]);
    expect(replay.requests[0]!.url).toContain('after=51');
  });

  it('retries a rate limit once, and reports refused credentials and outages as UNAVAILABLE', async () => {
    const limited = client([
      {
        method: 'GET',
        url: `${API}/crm/v3/objects/contacts`,
        status: 429,
        headers: { 'retry-after': '0' },
      },
      { method: 'GET', url: `${API}/crm/v3/objects/contacts`, status: 200, body: F.contactsPage },
    ]);
    await expect(limited.hubspot.test()).resolves.toBeUndefined();
    expect(limited.replay.requests).toHaveLength(2);

    const refused = client([
      { method: 'GET', url: `${API}/crm/v3/objects/contacts`, status: 401, body: F.unauthorized },
    ]);
    await expect(refused.hubspot.test()).rejects.toMatchObject({ code: 'UNAVAILABLE' });

    const down = client([
      { method: 'GET', url: `${API}/crm/v3/objects/contacts`, status: 502 },
      { method: 'GET', url: `${API}/crm/v3/objects/contacts`, status: 503 },
    ]);
    const error = await down.hubspot.test().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DealershipProviderError);
    expect(error).toMatchObject({ code: 'UNAVAILABLE', message: 'HubSpot returned 503' });
  });
});
