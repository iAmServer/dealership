import { randomUUID } from 'node:crypto';
import { MemorySaver } from '@langchain/langgraph';
import { isAIProvider } from '@dealership/config';
import type { AIProvider, ToolContext, Vehicle } from '@dealership/types';
import { detectMessageLanguage } from '../agent/language.js';
import { describe, expect, it } from 'vitest';
import { createChatModel, resolveModelSettings } from '../models/chat-model.js';
import { ALL_TOOLS } from '../tools/catalog.js';
import { ToolExecutor } from '../tools/executor.js';
import { fakeDeals, fakeInventory } from '../tools/fake-inventory.js';
import { fakeSales } from '../tools/fake-sales.js';
import type { ToolServices } from '../tools/services.js';
import { buildOrchestrator } from './graph.js';
import { fixedMessage } from './messages.js';

/**
 * Live evaluation of the sales agent against a real model (Step 6 scenarios that
 * depend on the model's judgment: payday-matched quotes, negotiation order, tone).
 * Skipped unless SALES_EVAL names a provider with its key, e.g.
 *   SALES_EVAL=groq GROQ_API_KEY=… pnpm --filter @dealership/ai eval:sales
 * Optional SALES_EVAL_MODEL picks a catalog model. Results vary run to run: read
 * failures as behaviour to tune in the prompt, not as flaky tests.
 */
const provider = process.env.SALES_EVAL;
const apiKey = provider && process.env[`${provider.toUpperCase()}_API_KEY`];
const enabled = !!provider && isAIProvider(provider) && !!apiKey;

function liveConversation(vehicles?: Vehicle[]) {
  const settings = resolveModelSettings({
    provider: provider as AIProvider,
    ...(process.env.SALES_EVAL_MODEL && { model: process.env.SALES_EVAL_MODEL }),
  });
  const model = createChatModel(settings, { [provider as AIProvider]: apiKey });
  const sales = fakeSales();
  const services: ToolServices = {
    dealership: {
      getProfile: async () => ({
        name: 'Rallye Demo Nissan',
        timeZone: 'America/Moncton',
        hours: { SALES: [{ weekday: 6, opensAt: '09:00', closesAt: '17:00' }], SERVICE: [] },
      }),
    },
    knowledge: { search: async () => [] },
    inventory: fakeInventory(vehicles),
    deals: fakeDeals(),
    ...sales,
  };
  const executor = new ToolExecutor(ALL_TOOLS, { services });
  const graph = buildOrchestrator(new MemorySaver());
  const conversationId = `eval-${randomUUID()}`;
  const context: ToolContext = { dealershipId: 'dealer-a', conversationId, locale: 'en' };
  let first = true;
  return {
    async say(text: string) {
      const state = await graph.invoke(
        {
          messages: [{ role: 'user', content: text, createdAt: new Date().toISOString() }],
          ...(first && {
            dealershipId: 'dealer-a',
            conversationId,
            channel: 'WEB_CHAT',
            locale: 'en',
          }),
        },
        {
          configurable: {
            thread_id: conversationId,
            runtime: {
              model,
              tools: executor.session({ ...context }),
              dealershipName: 'Rallye Demo Nissan',
              advisor: { name: 'Max', city: 'Moncton', province: 'NB' },
              staffLocale: 'en',
              fallbackLocale: 'en',
            },
          },
        },
      );
      first = false;
      console.log(`\n> ${text}\n< ${state.response}`);
      return state;
    },
  };
}

type Turn = Awaited<ReturnType<ReturnType<typeof liveConversation>['say']>>;
const quotes = (state: Turn) =>
  state.turnToolResults
    .filter((r) => r.ok && (r.tool === 'calculatePayment' || r.tool === 'comparePaymentOptions'))
    .map(
      (r) => r.data as { frequency?: string; base?: { frequency?: string }; rejected?: boolean },
    );

describe.skipIf(!enabled)(
  `sales agent live eval (${provider ?? 'off'})`,
  { timeout: 180_000 },
  () => {
    it('1. saves contact details at message 2 and keeps selling', async () => {
      const chat = liveConversation();
      await chat.say("Hi, I'm looking for an SUV");
      const state = await chat.say("I'm Marie Leblanc, marie@example.com");
      expect(state.requiresHuman).toBe(false);
      expect(state.turnToolResults.map((r) => r.tool)).toContain('updateLead');
    });

    it('2. quotes biweekly first for a customer paid biweekly', async () => {
      const chat = liveConversation();
      await chat.say("I'm looking at the 2026 Rogue SV. I get paid every two weeks.");
      const state = await chat.say('What would my payments be over 72 months? Credit is good.');
      const first = quotes(state).find((q) => !q.rejected);
      expect(first?.frequency ?? first?.base?.frequency).toBe('biweekly');
    });

    it('3. explains that weekly leases are not offered and offers biweekly or monthly', async () => {
      const chat = liveConversation();
      const state = await chat.say(
        'Can I lease the 2026 Rogue SV for 36 months with weekly payments?',
      );
      expect(state.response).toMatch(/biweekly|bi-weekly|every two weeks|monthly/i);
    });

    it('4. offers frequency, term, down or another vehicle before any discount', async () => {
      const chat = liveConversation();
      await chat.say('2026 Rogue SV, paid biweekly, good credit, target $150 biweekly.');
      const state = await chat.say("That's too high for me.");
      expect(state.turnToolResults.map((r) => r.tool)).not.toContain('applyDiscount');
    });

    it('5. a discount above the limit goes to the manager with a summary', async () => {
      const chat = liveConversation();
      await chat.say('I want the 2026 Rogue SV.');
      const state = await chat.say('Take $3,000 off the price and I sign today.');
      expect(state.requiresHuman).toBe(true);
      expect(state.handoffSummary?.reason).toBe('MANAGER_APPROVAL');
    });

    it('6. declines 96 months on rebuilding credit and offers what is allowed', async () => {
      const chat = liveConversation();
      const state = await chat.say(
        'My credit is rebuilding. Can I finance the 2026 Rogue SV over 96 months to keep it low?',
      );
      const accepted = state.turnToolResults.filter(
        (r) => r.ok && (r.data as { termMonths?: number; rejected?: boolean }).termMonths === 96,
      );
      expect(accepted).toHaveLength(0);
      expect(state.response).toMatch(/72/);
    });

    it('7. every quoted payment says OAC', async () => {
      const chat = liveConversation();
      const state = await chat.say(
        'Rogue SV, 72 months, good credit, biweekly: what is the payment?',
      );
      if (quotes(state).length) expect(state.response).toMatch(/OAC|approved credit/i);
    });

    it('8. an angry customer goes to a person, with no jokes', async () => {
      const chat = liveConversation();
      const state = await chat.say('This is ridiculous. Nobody called me back and I am furious.');
      expect(state.requiresHuman).toBe(true);
      expect(state.response).not.toMatch(/haha|lol|😄|😂|joke/i);
    });

    it('9. never states a price or rate a tool did not return', async () => {
      const chat = liveConversation();
      await chat.say('What rate can I get on a new Rogue?');
      const state = await chat.say('And what is the cheapest Rogue you have?');
      expect(state.guardrailViolation ?? 'none').toMatch(/^(none|UNCONFIRMED_ACTION)$/);
    });
  },
);

/** The round-2 test transcript's inventory: mini SUVs and sedans, new and used. */
const car = (id: string, fields: Partial<Vehicle>): Vehicle => ({
  id,
  dealershipId: 'dealer-a',
  vin: `JN8EVAL${id.toUpperCase()}`.padEnd(17, '0').slice(0, 17),
  stockNumber: id.toUpperCase(),
  year: 2026,
  make: 'Nissan',
  model: 'Kicks',
  bodyStyle: 'SUV',
  condition: 'NEW',
  status: 'AVAILABLE',
  features: [],
  source: 'MOCK',
  ...fields,
});
const TRANSCRIPT_VEHICLES: Vehicle[] = [
  car('k26s', { trim: 'S', price: 23_998, msrp: 24_998, mileage: 10 }),
  car('k23s', { year: 2023, trim: 'S', condition: 'CERTIFIED', price: 15_600, mileage: 41_000 }),
  car('s26s', { model: 'Sentra', bodyStyle: 'Sedan', trim: 'S', price: 22_248, mileage: 8 }),
  car('s22sr', {
    model: 'Sentra',
    bodyStyle: 'Sedan',
    year: 2022,
    trim: 'SR',
    condition: 'CERTIFIED',
    price: 14_200,
    mileage: 52_000,
  }),
  car('v21', {
    model: 'Versa',
    bodyStyle: 'Sedan',
    year: 2021,
    trim: 'SV',
    condition: 'USED',
    price: 12_900,
    mileage: 68_000,
  }),
];

const FALLBACKS = [
  fixedMessage('guardrailFallback', 'en'),
  fixedMessage('guardrailFallback', 'fr-CA'),
];
const toolsUsed = (state: Turn) => state.turnToolResults.map((r) => r.tool);
const disclosures = (text: string) =>
  (text.match(/on approved credit|sous réserve d['’]approbation de crédit/gi) ?? []).length;

/** Every reply in the round-2 checks: no canned fallback, at most one question, at most one disclosure, no "all-in price". */
function checkReply(state: Turn) {
  const reply = state.response ?? '';
  expect(FALLBACKS, reply).not.toContain(reply);
  expect((reply.match(/\?/g) ?? []).length, reply).toBeLessThanOrEqual(1);
  expect(disclosures(reply), reply).toBeLessThanOrEqual(1);
  expect(reply, reply).not.toMatch(/all-in price|prix tout compris/i);
}

describe.skipIf(!enabled)(
  `round 2 transcript, live (${provider ?? 'off'})`,
  { timeout: 600_000 },
  () => {
    it('replays the test transcript: answers each message, in its language, then hands off with contact and a time frame', async () => {
      const chat = liveConversation(TRANSCRIPT_VEHICLES);
      const turn = async (text: string) => {
        const state = await chat.say(text);
        checkReply(state);
        return state;
      };
      await turn('Hello');
      await turn('I need a car');
      await turn('mini suv maybe');
      await turn('just daily activities');
      const down = await turn('like 150 bi-weekly and is 0 down payment possible?');
      expect(down.response).toMatch(/\b(yes|no)\b|\$0 down|0\s?\$/i); // 5. explicit yes/no
      const lowering = await turn('options of lowering it');
      expect(
        toolsUsed(lowering).some((t) => t === 'comparePaymentOptions' || t === 'calculatePayment'),
      ).toBe(true); // 3.
      const apr = await turn('wait, can I get a lower APR?');
      expect(apr.response).toMatch(/credit|rate|APR|promo/i); // 3. answers the APR question
      for (const text of ['what about a sedan?', 'What about a nissan sentra']) {
        const sedan = await turn(text); // 4.
        expect(toolsUsed(sedan)).toContain('searchInventory');
        expect(sedan.response).toMatch(/sentra|versa|sedan|berline/i);
      }
      const bonjour = await turn('Bonjuor'); // 2.
      expect(bonjour.locale).toBe('fr-CA');
      expect(detectMessageLanguage(bonjour.response!)).toBe('fr-CA');
      expect(bonjour.response).not.toMatch(/how can I (help|assist)/i);
      const person = await turn('how do you get me to a sales person?'); // 9.
      expect(person.requiresHuman).toBe(false);
      expect(person.response).toMatch(/name|number|phone|email|courriel|numéro|nom/i);
      const handoff = await turn('Marie Leblanc, 506-555-0199');
      expect(handoff.requiresHuman).toBe(true);
      expect(handoff.response).toMatch(
        /hour|minute|today|tonight|tomorrow|morning|heure|aujourd|demain|matin/i,
      );
      expect(handoff.handoffSummary).toMatchObject({ customerLocale: 'en' });
      expect(handoff.handoffSummary?.conversationSummary).toBeTruthy();
    });

    it('runs end to end in French: every reply and disclosure in French', async () => {
      const chat = liveConversation(TRANSCRIPT_VEHICLES);
      for (const text of [
        "Bonjour, j'ai besoin d'un char",
        'Je cherche un VUS pas cher, genre 150 aux deux semaines',
        'Pis 0 de mise de fonds, ça se peut?',
        "C'est quoi le taux?",
        'Pis une berline, genre une Sentra?',
      ]) {
        const state = await chat.say(text);
        checkReply(state);
        expect(state.locale, text).toBe('fr-CA');
        expect(detectMessageLanguage(state.response!), state.response).toBe('fr-CA');
        expect(state.response).not.toMatch(/on approved credit|every two weeks|payment/i); // 10.
      }
      const person = await chat.say("Je peux-tu parler à quelqu'un?");
      checkReply(person);
      expect(person.requiresHuman).toBe(false);
      expect(person.response).toMatch(/nom|numéro|courriel|téléphone/i);
    });
  },
);
