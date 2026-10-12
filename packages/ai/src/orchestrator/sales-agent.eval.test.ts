import { randomUUID } from 'node:crypto';
import { MemorySaver } from '@langchain/langgraph';
import { isAIProvider } from '@dealership/config';
import type { AIProvider, ToolContext } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { createChatModel, resolveModelSettings } from '../models/chat-model.js';
import { ALL_TOOLS } from '../tools/catalog.js';
import { ToolExecutor } from '../tools/executor.js';
import { fakeDeals, fakeInventory } from '../tools/fake-inventory.js';
import { fakeSales } from '../tools/fake-sales.js';
import type { ToolServices } from '../tools/services.js';
import { buildOrchestrator } from './graph.js';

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

function liveConversation() {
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
    inventory: fakeInventory(),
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
