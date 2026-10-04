import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import { END, START, StateGraph, type BaseCheckpointSaver } from '@langchain/langgraph';
import type {
  AgentMessage,
  HandoffDepartment,
  HandoffReason,
  HandoffSummary,
  Locale,
  ToolResult,
} from '@dealership/types';
import { resolveConversationLocale } from '../agent/language.js';
import { DealershipAgentState, type DealershipAgentStateType } from '../agent/state.js';
import { getPrompt } from '../prompts/library.js';
import { languageInstruction, promptRef, renderPrompt } from '../prompts/prompt.js';
import type { ToolSession } from '../tools/executor.js';
import { checkReply } from './guardrails.js';
import { fixedMessage } from './messages.js';

export type Intent = 'SALES' | 'SERVICE' | 'RECEPTION' | 'HANDOFF';

/** Per-run dependencies, passed as `configurable.runtime` (not checkpointed). */
export interface OrchestratorRuntime {
  model: BaseChatModel;
  tools: ToolSession;
  dealershipName: string;
  /** Language of the handoff summary: the assigned staff member's, else the dealership default. */
  staffLocale: Locale;
  /** Page or dealership language, used when the first message gives no clue. */
  fallbackLocale: Locale;
  onEvent?: (type: string, payload?: unknown) => Promise<void> | void;
}

const MAX_TOOL_ROUNDS = 4;
const HISTORY_LIMIT = 20;
const AGENT_PROMPTS: Record<Exclude<Intent, 'HANDOFF'>, string> = {
  SALES: 'agent.sales',
  SERVICE: 'agent.service',
  RECEPTION: 'agent.reception',
};
/** "Can I talk to a person?" goes straight to staff, without asking the model (SPEC §27). */
const ASKS_FOR_HUMAN = [
  /\b(human|real person|live (agent|person)|representative|speak (to|with) (someone|a person|an agent)|talk (to|with) (someone|a person|an agent))\b/i,
  /\b(humain|vraie personne|conseiller|conseillère|représentant|parler (à|avec) (quelqu’un|quelqu'un|une personne))\b/i,
];

const runtimeOf = (config: RunnableConfig): OrchestratorRuntime =>
  (config.configurable as { runtime: OrchestratorRuntime }).runtime;

const lastUserMessage = (state: DealershipAgentStateType) =>
  [...state.messages].reverse().find((message) => message.role === 'user')?.content ?? '';

const now = () => new Date().toISOString();

const assistantMessage = (content: string): AgentMessage => ({
  role: 'assistant',
  content,
  createdAt: now(),
});

function history(state: DealershipAgentStateType): BaseMessage[] {
  return state.messages
    .filter((message) => message.role !== 'tool')
    .slice(-HISTORY_LIMIT)
    .map((message) =>
      message.role === 'user' ? new HumanMessage(message.content) : new AIMessage(message.content),
    );
}

function systemPrompt(
  state: DealershipAgentStateType,
  runtime: OrchestratorRuntime,
  intent: Intent,
) {
  const base = renderPrompt(getPrompt('assistant.base'), {
    dealershipName: runtime.dealershipName,
    languageInstruction: languageInstruction(state.locale),
  });
  const role = intent === 'HANDOFF' ? '' : `\n${getPrompt(AGENT_PROMPTS[intent]).text}`;
  return base + role;
}

/** Follows the customer's language (SPEC §46, ADR-0007). */
function languageNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const { fallbackLocale } = runtimeOf(config);
  const isFirst = state.messages.filter((m) => m.role === 'user').length <= 1;
  return {
    locale: resolveConversationLocale({
      current: isFirst ? undefined : state.locale,
      message: lastUserMessage(state),
      fallback: isFirst ? (state.locale ?? fallbackLocale) : state.locale,
    }),
    // Each turn starts clean; earlier turns' flags stay in the stored conversation.
    turnToolResults: [],
    guardrailViolation: undefined,
    response: undefined,
    requiresHuman: false,
    handoffReason: undefined,
    handoffSummary: undefined,
  };
}

export function parseIntent(text: string): Intent {
  const match = /\b(SALES|SERVICE|RECEPTION|HANDOFF)\b/i.exec(text);
  return (match?.[1]?.toUpperCase() as Intent | undefined) ?? 'RECEPTION';
}

async function routerNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const runtime = runtimeOf(config);
  const message = lastUserMessage(state);
  if (ASKS_FOR_HUMAN.some((pattern) => pattern.test(message)))
    return { intent: 'HANDOFF', requiresHuman: true, handoffReason: 'CUSTOMER_REQUEST' };
  const prompt = renderPrompt(getPrompt('orchestrator.router'), {
    dealershipName: runtime.dealershipName,
  });
  const answer = await runtime.model.invoke(
    [new SystemMessage(prompt), ...history(state).slice(-6)],
    config,
  );
  const intent = parseIntent(String(answer.content));
  await runtime.onEvent?.('router.intent', {
    intent,
    prompt: promptRef(getPrompt('orchestrator.router')),
  });
  return intent === 'HANDOFF'
    ? { intent, requiresHuman: true, handoffReason: 'OTHER' }
    : { intent };
}

/** One agent turn: the model may call tools (up to 4 rounds), then answers. */
async function agentNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const runtime = runtimeOf(config);
  const intent = (state.intent as Intent | undefined) ?? 'RECEPTION';
  const model = runtime.model.bindTools!(runtime.tools.definitions);
  const conversation: BaseMessage[] = [
    new SystemMessage(systemPrompt(state, runtime, intent)),
    ...history(state),
  ];
  const results: ToolResult[] = [];
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const reply = (await model.invoke(conversation, config)) as AIMessage;
    conversation.push(reply);
    const calls = round < MAX_TOOL_ROUNDS ? (reply.tool_calls ?? []) : [];
    if (!calls.length)
      return { response: String(reply.content), turnToolResults: results, toolResults: results };
    for (const call of calls) {
      const result = await runtime.tools.call(call.name, call.args);
      results.push(result);
      await runtime.onEvent?.('tool.result', {
        tool: call.name,
        ok: result.ok,
        errorCode: result.errorCode,
      });
      conversation.push(
        new ToolMessage({ content: JSON.stringify(result), tool_call_id: call.id ?? call.name }),
      );
      const handoff = call.name === 'requestHumanHandoff' && result.ok;
      if (handoff || runtime.tools.needsHuman)
        return {
          requiresHuman: true,
          handoffReason: handoff
            ? String((call.args as { reason?: string }).reason ?? 'OTHER')
            : 'TOOL_FAILURES',
          turnToolResults: results,
          toolResults: results,
        };
    }
  }
  return { turnToolResults: results, toolResults: results };
}

/** SPEC §28: replace replies that state what no tool backed up, or leak the prompt. */
async function guardrailNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const runtime = runtimeOf(config);
  const reply = state.response?.trim() || fixedMessage('guardrailFallback', state.locale);
  const intent = (state.intent as Intent | undefined) ?? 'RECEPTION';
  const violation = checkReply(reply, state.turnToolResults, systemPrompt(state, runtime, intent));
  if (violation) await runtime.onEvent?.('guardrail.blocked', { violation, reply });
  const response = violation ? fixedMessage('guardrailFallback', state.locale) : reply;
  return { response, guardrailViolation: violation, messages: [assistantMessage(response)] };
}

const DEPARTMENT: Record<Intent, HandoffDepartment> = {
  SALES: 'SALES',
  SERVICE: 'SERVICE',
  RECEPTION: 'RECEPTION',
  HANDOFF: 'RECEPTION',
};

async function summarize(
  state: DealershipAgentStateType,
  runtime: OrchestratorRuntime,
  config: RunnableConfig,
) {
  const prompt = renderPrompt(getPrompt('handoff.summary'), {
    dealershipName: runtime.dealershipName,
    languageInstruction: languageInstruction(runtime.staffLocale),
  });
  try {
    const answer = await runtime.model.invoke(
      [new SystemMessage(prompt), ...history(state)],
      config,
    );
    const text = String(answer.content).trim();
    if (text) return text;
  } catch (error) {
    await runtime.onEvent?.('handoff.summary_failed', { message: (error as Error).message });
  }
  // Without a model, staff still get the customer's own words.
  return state.messages
    .filter((m) => m.role === 'user')
    .slice(-3)
    .map((m) => `“${m.content}”`)
    .join(' ');
}

/** Hands the conversation to staff with a structured summary (SPEC §27). */
async function handoffNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const runtime = runtimeOf(config);
  const reason = (state.handoffReason ?? 'OTHER') as HandoffReason;
  const intent = (state.intent as Intent | undefined) ?? 'HANDOFF';
  const summary: HandoffSummary = {
    locale: runtime.staffLocale,
    customerLocale: state.locale,
    reason,
    recommendedDepartment: reason === 'FINANCE' ? 'FINANCE' : DEPARTMENT[intent],
    intent: state.intent,
    customerId: state.customerId,
    vehicleId: state.vehicleId,
    conversationSummary: await summarize(state, runtime, config),
    informationCollected: state.collectedInformation,
    toolsExecuted: [...new Set(state.toolResults.map((r) => r.tool))],
    toolResults: state.toolResults.slice(-10),
  };
  const response = fixedMessage('handoff', state.locale);
  await runtime.onEvent?.('handoff.requested', {
    reason,
    department: summary.recommendedDepartment,
  });
  return {
    requiresHuman: true,
    handoffSummary: summary,
    response,
    messages: [assistantMessage(response)],
  };
}

/**
 * The orchestrator (SPEC §11): language → router → (sales | service | reception
 * agent with tools → guardrails) or handoff. Agent-specific graphs replace the
 * shared agent node in Phases 5–7.
 */
export function buildOrchestrator(checkpointer?: BaseCheckpointSaver) {
  return new StateGraph(DealershipAgentState)
    .addNode('language', languageNode)
    .addNode('router', routerNode)
    .addNode('agent', agentNode)
    .addNode('guardrails', guardrailNode)
    .addNode('handoff', handoffNode)
    .addEdge(START, 'language')
    .addEdge('language', 'router')
    .addConditionalEdges('router', (state) => (state.requiresHuman ? 'handoff' : 'agent'), [
      'handoff',
      'agent',
    ])
    .addConditionalEdges('agent', (state) => (state.requiresHuman ? 'handoff' : 'guardrails'), [
      'handoff',
      'guardrails',
    ])
    .addEdge('guardrails', END)
    .addEdge('handoff', END)
    .compile({ checkpointer });
}

export type Orchestrator = ReturnType<typeof buildOrchestrator>;
