import { ScriptedChatModel, type ScriptedCall } from '@dealership/ai';
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHAT_MODEL_FACTORY, CHECKPOINTER } from '../src/ai/ai.tokens.js';
import { CHAT_LIMITS, DEFAULT_CHAT_LIMITS } from '../src/chat/chat.tokens.js';
import { apiEnvSchema, parseEnv } from '@dealership/config/node';
import type { AIModelSettings } from '@dealership/types';
import { API_ENV } from '../src/config/api-env.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-turn-a-${runId}`;
const widgetKey = `wk_test_turn_${runId}`;
const leaEmail = `lea-${runId}@turn-test.example.com`;

/** Scripted model: answers by the customer's latest words. */
let failModel = false;
// The customer's words, not the guardrail's correction notes: a draft it sends back is
// repeated unchanged, so the turn ends on the safe fallback.
const lastHuman = (call: ScriptedCall) =>
  String(
    [...call.messages]
      .reverse()
      .find((m) => m instanceof HumanMessage && !String(m.content).startsWith('[Automatic'))
      ?.content ?? '',
  );
// The agent hands off with its note in the language its prompt names for staff.
const handOff = (system: string) =>
  new AIMessage({
    content: '',
    tool_calls: [
      {
        id: 'h1',
        name: 'requestHumanHandoff',
        args: {
          reason: 'CUSTOMER_REQUEST',
          summary: /summary in Canadian French/.test(system)
            ? 'Le client demande à parler à quelqu’un.'
            : 'The customer asked for a person.',
        },
      },
    ],
  });
const model = new ScriptedChatModel((call) => {
  if (failModel) throw new Error('provider timeout');
  const said = lastHuman(call);
  if (call.system.startsWith('Classify')) return /Rogue|contact/.test(said) ? 'SALES' : 'RECEPTION';
  if (call.system.startsWith('Extract')) return '{"topic": "OTHER"}';
  if (call.system.startsWith('Triage'))
    return said.includes('fermez') ? '{"topic": "HOURS_LOCATION"}' : '{"topic": "OTHER"}';
  if (call.system.startsWith('Summarize')) return 'Le client veut parler à une personne.';
  const usedTool = call.messages.at(-1)?.constructor.name === 'ToolMessage';
  // Reception looked the hours up before asking the model.
  if (said.includes('fermez')) return 'Nous fermons à 17 h le samedi.';
  if (said.includes('contact') && !usedTool)
    return new AIMessage({
      content: '',
      tool_calls: [
        {
          id: 'c2',
          name: 'createLead',
          args: { firstName: 'Léa', lastName: 'Gauvin', email: leaEmail },
        },
      ],
    });
  if (said.includes('real person') && !usedTool) return handOff(call.system);
  if (said.includes('contact')) return 'Thanks Léa, our sales team will reach out soon.';
  if (said.includes('Rogue')) return 'The 2024 Rogue is only $19,999 today!';
  return 'Happy to help.';
});

/** Which provider:model each built chat model was for. */
const built: string[] = [];
/** While set, every OpenAI call is rate-limited. */
let openaiDown = false;
const rateLimited = new ScriptedChatModel(() => {
  throw Object.assign(new Error('Rate limit reached'), { status: 429 });
});

let app: INestApplication;
const http = () => request(app.getHttpServer());
async function chat(locale: 'en' | 'fr-CA') {
  const { body } = await http().post('/chat/sessions').send({ widgetKey, locale }).expect(201);
  return {
    id: body.conversationId as string,
    say: (content: string) =>
      http()
        .post('/chat/messages')
        .set('X-Chat-Session', body.sessionToken)
        .send({ content })
        .expect(201),
  };
}

beforeAll(async () => {
  await createDealership(prisma, A);
  await prisma.dealership.update({
    where: { id: A },
    data: { defaultLocale: 'fr-CA', phone: '+15065550100' },
  });
  await prisma.chatWidget.create({ data: { dealershipId: A, key: widgetKey } });
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(CHAT_MODEL_FACTORY)
      .useValue((settings: AIModelSettings) => {
        built.push(`${settings.provider}:${settings.model}`);
        return openaiDown && settings.provider === 'openai' ? rateLimited : model;
      })
      // Anthropic has a platform key, so a per-agent Claude override is usable.
      .overrideProvider(API_ENV)
      .useValue(parseEnv(apiEnvSchema, { ...process.env, ANTHROPIC_API_KEY: 'sk-ant-test' }))
      .overrideProvider(CHECKPOINTER)
      .useValue(new MemorySaver())
      .overrideProvider(CHAT_LIMITS)
      .useValue({ ...DEFAULT_CHAT_LIMITS, keyPrefix: `test-${runId}:ratelimit` }),
  );
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: A } });
  await prisma.aISettings.deleteMany({ where: { dealershipId: A } });
  await prisma.conversation.deleteMany({ where: { dealershipId: A } });
  await cleanup(prisma, [A], []);
  await prisma.$disconnect();
});

describe('assistant replies through the web chat (integration — needs PostgreSQL and Redis)', () => {
  it('answers in French from the hours it looked up, and records the run, the tool calls and the transcript', async () => {
    const conversation = await chat('en');
    const { body } = await conversation.say('À quelle heure fermez-vous samedi?');
    expect(body).toMatchObject({
      reply: { role: 'ASSISTANT', content: 'Nous fermons à 17 h le samedi.' },
      handedOff: false,
    });

    const stored = await prisma.conversation.findUniqueOrThrow({
      where: { id: conversation.id },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
        aiRuns: { include: { toolCalls: true } },
      },
    });
    expect(stored).toMatchObject({ locale: 'fr-CA', activeAgent: 'RECEPTION', status: 'ACTIVE' });
    expect(stored.messages.map((m) => m.role)).toEqual(['USER', 'TOOL', 'TOOL', 'ASSISTANT']);
    expect(stored.aiRuns).toEqual([
      expect.objectContaining({
        status: 'SUCCEEDED',
        agent: 'RECEPTION',
        model: 'openai:gpt-4.1-mini',
        promptVersion: 'assistant.base@v1',
        // Read back unordered: both are recorded within the same moment.
        toolCalls: expect.arrayContaining([
          expect.objectContaining({ tool: 'getDealershipInfo', status: 'SUCCEEDED' }),
          // No documents in this test dealership: the search reports nothing relevant.
          expect.objectContaining({ tool: 'searchKnowledge' }),
        ]),
      }),
    ]);
  });

  it('hands off to staff with a summary in the staff language, then stays quiet', async () => {
    const conversation = await chat('en');
    const handoff = await conversation.say('Can I talk to a real person?');
    expect(handoff.body).toMatchObject({
      reply: {
        content:
          "I'm connecting you with a member of our team. Someone will follow up with you shortly.",
      },
      handedOff: true,
    });
    const stored = await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } });
    expect(stored).toMatchObject({
      status: 'AWAITING_HUMAN',
      handoffReason: 'CUSTOMER_REQUEST',
      // No assignee yet: the dealership's default language (fr-CA) for staff.
      handoffSummary: {
        locale: 'fr-CA',
        customerLocale: 'en',
        conversationSummary: 'Le client demande à parler à quelqu’un.',
      },
    });
    const after = await conversation.say('Hello?');
    expect(after.body).toMatchObject({ handedOff: true });
    expect(after.body.reply).toBeUndefined();
  });

  it('saves a lead from the chat and links the conversation to the new customer', async () => {
    const conversation = await chat('en');
    const { body } = await conversation.say(`Please contact me, Léa Gauvin, ${leaEmail}`);
    expect(body.reply.content).toBe('Thanks Léa, our sales team will reach out soon.');
    const saved = await prisma.conversation.findUniqueOrThrow({
      where: { id: conversation.id },
      include: { customer: { include: { leads: true } } },
    });
    expect(saved.customer).toMatchObject({ email: leaEmail, preferredLocale: 'en' });
    expect(saved.customer!.leads).toEqual([
      expect.objectContaining({ source: 'WEB_CHAT', status: 'NEW' }),
    ]);
  });

  it('replaces an invented price with a safe answer and marks it', async () => {
    const conversation = await chat('en');
    const { body } = await conversation.say('How much is the 2024 Rogue?');
    expect(body.reply.content).toBe(
      "I'm sorry, I can't confirm that right now. I can connect you with a member of our team who can help.",
    );
    const reply = await prisma.message.findUniqueOrThrow({ where: { id: body.reply.id } });
    expect(reply.metadata).toMatchObject({ guardrail: 'UNBACKED_PRICE' });
  });

  it('falls back to staff when the model fails, and records the failed run', async () => {
    const conversation = await chat('fr-CA');
    failModel = true;
    try {
      const { body } = await conversation.say('Bonjour');
      expect(body).toMatchObject({
        reply: { content: 'Merci de votre message! Notre équipe vous répondra sous peu.' },
        handedOff: true,
      });
    } finally {
      failModel = false;
    }
    const run = await prisma.aIRun.findFirstOrThrow({ where: { conversationId: conversation.id } });
    expect(run).toMatchObject({ status: 'FAILED', errorMessage: 'provider timeout' });
  });

  it("uses the sales agent's own model and attributes the run to it", async () => {
    await prisma.aISettings.create({
      data: {
        dealershipId: A,
        provider: 'openai',
        model: 'gpt-4.1-mini',
        temperature: 0.2,
        maxOutputTokens: 800,
        agentModels: {
          SALES: { provider: 'anthropic', model: 'claude-haiku-4-5' },
          // No platform key for Groq: this override is ignored.
          RECEPTION: { provider: 'groq', model: 'openai/gpt-oss-20b' },
        },
      },
    });
    built.length = 0;
    const conversation = await chat('en');
    await conversation.say('Is the Rogue still around?');
    expect([...new Set(built)]).toEqual(['openai:gpt-4.1-mini', 'anthropic:claude-haiku-4-5']);
    const run = await prisma.aIRun.findFirstOrThrow({ where: { conversationId: conversation.id } });
    expect(run).toMatchObject({
      status: 'SUCCEEDED',
      agent: 'SALES',
      model: 'anthropic:claude-haiku-4-5',
    });
  });

  it('answers with the backup model when the chosen provider is rate-limited, and records the switch', async () => {
    await prisma.aISettings.update({
      where: { dealershipId: A },
      data: { agentModels: {}, backupProvider: 'anthropic', backupModel: 'claude-haiku-4-5' },
    });
    const conversation = await chat('fr-CA');
    openaiDown = true;
    try {
      const { body } = await conversation.say('À quelle heure fermez-vous samedi?');
      expect(body).toMatchObject({
        reply: { content: 'Nous fermons à 17 h le samedi.' },
        handedOff: false,
      });
    } finally {
      openaiDown = false;
    }
    const run = await prisma.aIRun.findFirstOrThrow({
      where: { conversationId: conversation.id },
      include: { events: { where: { type: 'model.fallback' } } },
    });
    expect(run).toMatchObject({
      status: 'SUCCEEDED',
      agent: 'RECEPTION',
      model: 'anthropic:claude-haiku-4-5',
    });
    // Events written in the same instant have no order: look for each, not at a position.
    expect(run.events.map((e) => e.payload)).toContainEqual({
      agent: 'ORCHESTRATOR',
      reason: 'RATE_LIMITED',
      from: 'openai:gpt-4.1-mini',
      to: 'anthropic:claude-haiku-4-5',
    });
    expect(run.events.map((e) => (e.payload as { agent: string }).agent)).toContain('RECEPTION');
  });
});
