import type { ToolResult } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from '../tools/catalog.js';
import { ToolExecutor } from '../tools/executor.js';
import { fakeDeals, fakeInventory, SCENARIO_VEHICLES } from '../tools/fake-inventory.js';
import { fakeSales } from '../tools/fake-sales.js';
import { checkSentence, checkSpoken, needsDisclosure, SPOKEN_FALLBACK } from './check.js';
import { SPOKEN_DISCLOSURE, speakable, spokenMoney } from './speak.js';
import { hasTags, prepareSpeech, stripTags } from './tags.js';
import { voiceArguments, voiceToolDefinitions, voiceView, VOICE_TOOLS } from './views.js';

const ROGUE = SCENARIO_VEHICLES.find((v) => v.id === 'veh-rogue-sv')!;

function session() {
  const executor = new ToolExecutor(ALL_TOOLS, {
    services: {
      dealership: { getProfile: vi.fn() },
      knowledge: { search: vi.fn(async () => []) },
      inventory: fakeInventory(),
      deals: fakeDeals(),
      ...fakeSales(),
    },
  });
  return { executor, tools: executor.session({ dealershipId: 'dealer-a', locale: 'en' }) };
}

async function rogueQuote(): Promise<ToolResult> {
  return session().tools.call('calculatePayment', {
    stockId: ROGUE.id,
    product: 'finance',
    termMonths: 84,
    frequency: 'biweekly',
    creditTier: 'good',
  });
}

describe('spoken summaries', () => {
  it('reads a payment quote from the tool data, always with the disclosure', async () => {
    const result = await rogueQuote();
    const data = result.data as { payment: number; apr: number };
    const line = speakable(result)!;
    expect(line).toBe(
      `2026 Nissan Rogue SV is ${spokenMoney(data.payment)} every two weeks over 84 months at ${data.apr}%, with $0 down. ${SPOKEN_DISCLOSURE}`,
    );
    // Every number in it is the tool's own.
    expect(checkSentence(line, { results: [result], customerMessages: [] })).toBeUndefined();
  });

  it('gives at most three payment options, with one disclosure', async () => {
    const result = await session().tools.call('comparePaymentOptions', {
      base: { stockId: ROGUE.id, product: 'finance', termMonths: 72, creditTier: 'good' },
      variations: [{ termMonths: 84 }, { termMonths: 96 }, { termMonths: 60 }, { termMonths: 48 }],
    });
    const line = speakable(result)!;
    expect(line.match(/over \d+ months/g)).toHaveLength(3);
    expect(line.split(SPOKEN_DISCLOSURE)).toHaveLength(2);
  });

  it('says what a refused quote allows instead', async () => {
    const result = await session().tools.call('calculatePayment', {
      stockId: ROGUE.id,
      product: 'lease',
      termMonths: 36,
      frequency: 'weekly',
    });
    expect(speakable(result)).toBe(
      "That payment schedule isn't available on this one. I can do biweekly, or monthly.",
    );
  });

  it('reads at most three vehicles, and offers suggestions when nothing matches', async () => {
    const { tools } = session();
    expect(speakable(await tools.call('searchInventory', { model: 'Rogue' }))).toBe(
      'I have the 2026 Nissan Rogue SV at $37,998, or the 2026 Nissan Rogue S at $33,998.',
    );
    expect(speakable(await tools.call('searchInventory', { model: 'Leaf' }))).toMatch(
      /^I don't have an exact match, but I do have the /,
    );
  });

  it('answers offers without revealing limits', () => {
    const offer = (data: object): ToolResult => ({ tool: 'checkOffer', ok: true, data });
    expect(speakable(offer({ status: 'applied', newPrice: 37_600 }))).toBe(
      'I can do $37,600 on that one.',
    );
    expect(speakable(offer({ status: 'below_floor', lowestPrice: 37_498 }))).toBe(
      "I can't go that low. The best I can do is $37,498.",
    );
    expect(speakable(offer({ status: 'needs_approval', offerPrice: 30_000 }))).toMatch(
      /my manager/,
    );
  });

  it('reads back a booking in the dealership’s local time', () => {
    expect(
      speakable({
        tool: 'createAppointment',
        ok: true,
        data: {
          appointmentId: 'a1',
          type: 'TEST_DRIVE',
          status: 'SCHEDULED',
          startsAt: '2026-10-10T13:00:00.000Z',
          localDate: '2026-10-10',
          localTime: '10:00',
          weekday: 6,
        },
      }),
    ).toBe("You're booked for a test drive on Saturday, October 10 at 10:00 a.m.");
  });

  it('turns expected errors into something to say', () => {
    expect(speakable({ tool: 'getVehicle', ok: false, errorCode: 'VEHICLE_NOT_FOUND' })).toBe(
      "I can't find that vehicle.",
    );
    expect(speakable({ tool: 'getVehicle', ok: false, errorCode: 'TIMEOUT' })).toBeUndefined();
  });
});

describe('voice views', () => {
  it('keeps three vehicles and never a VIN or a link', async () => {
    const { tools } = session();
    const search = await tools.call('searchInventory', { includeUnavailable: true });
    const view = voiceView('searchInventory', search.data) as { count: number; vehicles: [] };
    expect(view.vehicles).toHaveLength(3);
    expect(view.count).toBe(3);
    const vehicle = await tools.call('getVehicle', { vehicleId: ROGUE.id });
    expect(vehicle.data).toHaveProperty('vin');
    expect(JSON.stringify(voiceView('getVehicle', vehicle.data))).not.toContain(ROGUE.vin);
    expect(
      voiceView('searchKnowledge', [{ title: 'Warranty', url: 'https://x', text: 't' }]),
    ).toEqual([{ title: 'Warranty', text: 't' }]);
  });

  it('binds only the voice tools, asking for consent on the ones that save contact details', () => {
    const definitions = voiceToolDefinitions(session().executor.definitions());
    const names = definitions.map((tool) => tool.function.name);
    expect(new Set(names)).toEqual(VOICE_TOOLS);
    const lead = definitions.find((tool) => tool.function.name === 'createLead')!;
    expect((lead.function.parameters as { properties: object }).properties).toHaveProperty(
      'customerAgreed',
    );
  });

  it('refuses to save contact details without the caller’s yes', () => {
    const contact = { firstName: 'Marie', lastName: 'Leblanc', phone: '5065550111' };
    expect(voiceArguments('createLead', contact)).toEqual({
      ok: false,
      errorCode: 'CONSENT_REQUIRED',
    });
    expect(voiceArguments('createLead', { ...contact, customerAgreed: true })).toEqual({
      ok: true,
      arguments: contact,
    });
    expect(voiceArguments('updateLead', { budget: 30_000 })).toEqual({
      ok: true,
      arguments: { budget: 30_000 },
    });
  });
});

describe('vocal tags', () => {
  it('keeps one allowed tag at a sentence start, never on numbers or the disclosure', () => {
    expect(prepareSpeech('[cheerful] Great choice! [warmly] It has heated seats.')).toBe(
      '[cheerful] Great choice! It has heated seats.',
    );
    expect(
      prepareSpeech('[playfully] It is $275.72 every two weeks. [warmly] Want to see it?'),
    ).toBe('It is $275.72 every two weeks. [warmly] Want to see it?');
    expect(prepareSpeech(`[calmly] ${SPOKEN_DISCLOSURE}`)).toBe(SPOKEN_DISCLOSURE);
    expect(prepareSpeech('[laughs] Fair enough. Sounds [cheerful] good.')).toBe(
      'Fair enough. Sounds good.',
    );
    expect(prepareSpeech('[Shouting] Hi.')).toBe('Hi.');
  });

  it('strips every tag from captions and transcripts', () => {
    const text = stripTags('[warmly] Hi there! [laughs] I can help, [cheerful] sure.');
    expect(text).toBe('Hi there! I can help, sure.');
    expect(hasTags(text)).toBe(false);
  });
});

describe('the check before speech', () => {
  it('lets tool numbers and the caller’s own numbers through, and replaces invented ones', async () => {
    const quote = await rogueQuote();
    const payment = (quote.data as { payment: number }).payment;
    const context = { results: [quote], customerMessages: ['I can do $150 biweekly'] };
    expect(checkSentence(`It's ${spokenMoney(payment)} every two weeks.`, context)).toBeUndefined();
    expect(checkSentence('You wanted $150 every two weeks, right?', context)).toBeUndefined();
    expect(checkSentence('I could probably do $199 every two weeks.', context)).toMatchObject({
      violation: 'UNBACKED_PRICE',
    });
    expect(checkSentence('We could get you 3.99% APR.', context)).toMatchObject({
      violation: 'UNBACKED_RATE',
    });
  });

  it('refuses approval, final-sale and locked-rate promises', () => {
    const context = { results: [], customerMessages: [] };
    for (const sentence of [
      "Good news, you're approved!",
      'That rate is locked in.',
      "Congratulations, it's yours.",
      'I guarantee you will get financing.',
    ])
      expect(checkSentence(sentence, context)?.violation).toBe('PROMISED_APPROVAL');
    expect(checkSentence('Approval depends on the lender.', context)).toBeUndefined();
  });

  it('adds the disclosure to a quoted payment the model left it off', async () => {
    const quote = await rogueQuote();
    const payment = spokenMoney((quote.data as { payment: number }).payment);
    const context = { results: [quote], customerMessages: [] };
    expect(needsDisclosure(`That's ${payment} every two weeks.`, [quote])).toBe(true);
    expect(checkSpoken(`[cheerful] That's ${payment} every two weeks.`, context).speech).toBe(
      `[cheerful] That's ${payment} every two weeks. ${SPOKEN_DISCLOSURE}`,
    );
    expect(needsDisclosure(`That's ${payment}. ${SPOKEN_DISCLOSURE}`, [quote])).toBe(false);
  });

  it('speaks the fallback instead of a failing sentence', () => {
    const { speech, findings } = checkSpoken('Sure thing. It would be about $410 a month.', {
      results: [],
      customerMessages: [],
    });
    expect(speech).toBe(`Sure thing. ${SPOKEN_FALLBACK.UNBACKED_PRICE}`);
    expect(findings).toEqual([{ violation: 'UNBACKED_PRICE', detail: '$410' }]);
  });
});
