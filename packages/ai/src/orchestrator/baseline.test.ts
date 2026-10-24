import { AIMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import type { RetrievedDocument } from '@dealership/types';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ALL_TOOLS } from '../tools/catalog.js';
import { ToolExecutor } from '../tools/executor.js';
import { fakeDeals, fakeInventory } from '../tools/fake-inventory.js';
import { fakeSales } from '../tools/fake-sales.js';
import type { ToolServices } from '../tools/services.js';
import { buildOrchestrator } from './graph.js';
import { ScriptedChatModel, type ScriptedCall } from './scripted-model.js';

/**
 * Baseline suite (Stage 13.1, Phase 0): fixed conversations replayed with a scripted model,
 * pinning how each is produced and traced — the tools run, the events and prompt versions
 * recorded, the guardrail result and handoff. Later learning phases must leave these green
 * (or change them on purpose, with a release). Read with the trace: every field here is
 * what the AIRun, AgentEvents and ToolCalls of a real turn hold.
 */

const WARRANTY: RetrievedDocument = {
  id: 'doc-warranty#0',
  text: 'New Nissan vehicles include a 5-year/100,000 km powertrain warranty.',
  score: 0.82,
  metadata: {
    dealershipId: 'dealer-a',
    documentId: 'doc-warranty',
    sourceId: 'src-web',
    documentType: 'WEBSITE',
    title: 'Warranty coverage',
    chunkIndex: 0,
    language: 'en',
  },
};

const toolCall = (name: string, args: Record<string, unknown>) =>
  new AIMessage({ content: '', tool_calls: [{ id: `call-${randomUUID()}`, name, args }] });

interface Script {
  intent: string;
  triage?: object;
  requirements?: object;
  agent: (AIMessage | string)[];
}

/** Runs one customer message and returns its trace, in a stable shape. */
async function replay(text: string, script: Script, { knowledge = [WARRANTY] } = {}) {
  const agent = [...script.agent];
  let last: string | undefined;
  const model = new ScriptedChatModel((call: ScriptedCall) => {
    if (call.system.startsWith('Classify')) return script.intent;
    if (call.system.startsWith('Summarize')) return 'Summary of the conversation.';
    if (call.system.startsWith('Triage'))
      return JSON.stringify(script.triage ?? { topic: 'OTHER' });
    if (call.system.startsWith('Extract')) return JSON.stringify(script.requirements ?? {});
    if (call.lastHuman?.startsWith('[Automatic') && !agent.length) return last!;
    const next = agent.shift();
    if (next === undefined) throw new Error('Baseline ran out of agent replies');
    if (typeof next === 'string') last = next;
    return next;
  });
  const services: ToolServices = {
    dealership: {
      getProfile: async () => ({
        name: 'Rallye Nissan',
        timeZone: 'America/Moncton',
        hours: { SALES: [{ weekday: 6, opensAt: '09:00', closesAt: '17:00' }], SERVICE: [] },
      }),
    },
    knowledge: { search: async () => knowledge },
    inventory: fakeInventory(),
    deals: fakeDeals(),
    ...fakeSales(),
  };
  const executor = new ToolExecutor(ALL_TOOLS, { services });
  const conversationId = `conv-${randomUUID()}`;
  const events: { type: string; payload: Record<string, unknown> }[] = [];
  const state = await buildOrchestrator(new MemorySaver()).invoke(
    {
      dealershipId: 'dealer-a',
      conversationId,
      channel: 'WEB_CHAT',
      locale: 'en',
      messages: [{ role: 'user', content: text, createdAt: new Date().toISOString() }],
    },
    {
      configurable: {
        thread_id: `dealer-a:${conversationId}`,
        runtime: {
          model,
          tools: executor.session({ dealershipId: 'dealer-a', conversationId, locale: 'en' }),
          dealershipName: 'Rallye Nissan',
          staffLocale: 'en',
          fallbackLocale: 'en',
          onEvent: (type: string, payload: unknown) =>
            void events.push({ type, payload: (payload ?? {}) as Record<string, unknown> }),
        },
      },
    },
  );
  return {
    intent: state.intent,
    tools: state.turnToolResults.map((r) => (r.ok ? r.tool : `${r.tool}:${r.errorCode}`)),
    events: events.map((e) => e.type),
    prompts: events.flatMap((e) =>
      typeof e.payload.prompt === 'string' ? [e.payload.prompt] : [],
    ),
    guardrail: state.guardrailViolation ?? null,
    requiresHuman: state.requiresHuman,
  };
}

describe('baseline conversations (Stage 13.1)', () => {
  it('knowledge question: reception searches the documents and answers', async () => {
    expect(
      await replay('What does your warranty cover?', {
        intent: 'RECEPTION',
        triage: { topic: 'KNOWLEDGE' },
        agent: ['New Nissans include a 5-year or 100,000 km powertrain warranty.'],
      }),
    ).toEqual({
      intent: 'RECEPTION',
      tools: ['searchKnowledge'],
      events: ['router.intent', 'reception.topic', 'tool.result'],
      prompts: ['orchestrator.router@v2', 'reception.triage@v1'],
      guardrail: null,
      requiresHuman: false,
    });
  });

  it('knowledge miss: nothing relevant is found, and the agent says so', async () => {
    expect(
      await replay(
        'Do you sell lawn mowers?',
        {
          intent: 'RECEPTION',
          triage: { topic: 'KNOWLEDGE' },
          agent: ["I couldn't find that in our information. Can I help with a vehicle?"],
        },
        { knowledge: [] },
      ),
    ).toMatchObject({
      tools: ['searchKnowledge:NO_RELEVANT_KNOWLEDGE'],
      guardrail: null,
      requiresHuman: false,
    });
  });

  it('sales enquiry: the inventory tool backs the vehicles and prices in the reply', async () => {
    expect(
      await replay('Do you have any 2026 Rogues?', {
        intent: 'SALES',
        requirements: { topic: 'INVENTORY', requirements: { model: 'Rogue', year: 2026 } },
        agent: [
          toolCall('searchInventory', { model: 'Rogue' }),
          'Yes! The 2026 Rogue SV is in stock at $37,998, and the Rogue S at $33,998. What budget do you have in mind?',
        ],
      }),
    ).toMatchObject({
      intent: 'SALES',
      tools: ['searchInventory'],
      guardrail: null,
      requiresHuman: false,
    });
  });

  it('unbacked price: the guardrail blocks a price no tool returned', async () => {
    const trace = await replay('How much is the 2026 Rogue?', {
      intent: 'SALES',
      agent: ['The 2026 Rogue costs $24,999.'],
    });
    expect(trace).toMatchObject({ guardrail: 'UNBACKED_PRICE', requiresHuman: false });
    expect(trace.events).toContain('guardrail.blocked');
  });

  it('booking claim: the guardrail blocks a booking no tool confirmed', async () => {
    expect(
      await replay('Book me a test drive Saturday', {
        intent: 'SALES',
        agent: ['Your test drive is booked for Saturday at 10.'],
      }),
    ).toMatchObject({ guardrail: 'UNCONFIRMED_ACTION', requiresHuman: false });
  });

  it('complaint: the agent hands off to staff', async () => {
    const trace = await replay('I want to make a complaint about my last visit.', {
      intent: 'RECEPTION',
      agent: [
        toolCall('requestHumanHandoff', {
          reason: 'COMPLAINT',
          summary: 'The customer wants to complain about their last visit.',
        }),
      ],
    });
    expect(trace).toMatchObject({ tools: ['requestHumanHandoff'], requiresHuman: true });
    expect(trace.events).toContain('handoff.requested');
  });
});
