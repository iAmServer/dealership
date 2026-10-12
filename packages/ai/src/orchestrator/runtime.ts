import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  AIMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import type { AgentMessage, AgentName, Locale, ToolResult } from '@dealership/types';
import type { DealershipAgentStateType, DealershipAgentUpdate } from '../agent/state.js';
import { getPrompt } from '../prompts/library.js';
import { languageInstruction, renderPrompt } from '../prompts/prompt.js';
import { COMMON_TOOLS } from '../tools/catalog.js';
import { DEAL_TOOLS_LIST } from '../tools/deals.js';
import type { ToolSession } from '../tools/executor.js';
import { INVENTORY_TOOLS_LIST } from '../tools/inventory.js';
import { SALES_ACTION_TOOLS_LIST } from '../tools/sales.js';
import { SERVICE_TOOLS_LIST } from '../tools/service.js';

export type Intent = 'SALES' | 'SERVICE' | 'RECEPTION' | 'FINANCE' | 'HANDOFF';
export type AgentIntent = Exclude<Intent, 'HANDOFF' | 'FINANCE'>;

/** Per-run dependencies, passed as `configurable.runtime` (not checkpointed). */
export interface OrchestratorRuntime {
  /** The default model, used by any agent without its own. */
  model: BaseChatModel;
  /** Each agent's own model (Stage 8.4). */
  modelFor?: (agent: AgentName) => BaseChatModel;
  tools: ToolSession;
  dealershipName: string;
  /** Who the sales agent is and where (deal rules and dealership settings). */
  advisor?: { name: string; city: string; province: string };
  /** Language of the handoff summary: the assigned staff member's, else the dealership default. */
  staffLocale: Locale;
  /** Page or dealership language, used when the first message gives no clue. */
  fallbackLocale: Locale;
  onEvent?: (type: string, payload?: unknown) => Promise<void> | void;
}

/** Enough for rules → search → quote → compare in one turn. */
const MAX_TOOL_ROUNDS = 6;
const HISTORY_LIMIT = 20;
const AGENT_PROMPTS: Record<AgentIntent, string> = {
  SALES: 'agent.sales',
  SERVICE: 'agent.service',
  RECEPTION: 'agent.reception',
};

const names = (tools: readonly { name: string }[]) => tools.map((tool) => tool.name);
/** Each agent only sees, and may only call, its own tools (SPEC §11). */
export const AGENT_TOOLS: Record<AgentIntent, ReadonlySet<string>> = {
  SALES: new Set([
    ...names(COMMON_TOOLS),
    ...names(INVENTORY_TOOLS_LIST),
    ...names(SALES_ACTION_TOOLS_LIST),
    ...names(DEAL_TOOLS_LIST),
  ]),
  SERVICE: new Set([...names(COMMON_TOOLS), ...names(SERVICE_TOOLS_LIST)]),
  RECEPTION: new Set(names(COMMON_TOOLS)),
};

export const runtimeOf = (config: RunnableConfig): OrchestratorRuntime =>
  (config.configurable as { runtime: OrchestratorRuntime }).runtime;

/** The model an agent runs on: its own when configured, else the default. */
export const modelOf = (runtime: OrchestratorRuntime, agent: AgentName): BaseChatModel =>
  runtime.modelFor?.(agent) ?? runtime.model;

export const lastUserMessage = (state: DealershipAgentStateType) =>
  [...state.messages].reverse().find((message) => message.role === 'user')?.content ?? '';

export const assistantMessage = (content: string): AgentMessage => ({
  role: 'assistant',
  content,
  createdAt: new Date().toISOString(),
});

export function history(state: DealershipAgentStateType): BaseMessage[] {
  return state.messages
    .filter((message) => message.role !== 'tool')
    .slice(-HISTORY_LIMIT)
    .map((message) =>
      message.role === 'user' ? new HumanMessage(message.content) : new AIMessage(message.content),
    );
}

/** The agent's instructions, plus any per-turn variables its prompt takes. */
export function systemPrompt(
  state: DealershipAgentStateType,
  runtime: OrchestratorRuntime,
  intent: Intent,
  variables: Record<string, string> = {},
) {
  const base = renderPrompt(getPrompt('assistant.base'), {
    dealershipName: runtime.dealershipName,
    languageInstruction: languageInstruction(state.locale),
  });
  if (intent === 'HANDOFF' || intent === 'FINANCE') return base;
  const dealership = {
    advisorName: runtime.advisor?.name ?? 'the sales advisor',
    dealershipName: runtime.dealershipName,
    city: runtime.advisor?.city || 'our area',
    province: runtime.advisor?.province ?? '',
  };
  return `${base}\n${renderPrompt(getPrompt(AGENT_PROMPTS[intent]), { ...dealership, ...variables })}`;
}

export interface AgentTurn {
  intent: AgentIntent;
  /** Variables for the agent's prompt. */
  variables?: Record<string, string>;
  /** Context the agent reads but must not quote as instructions (retrieved documents). */
  context?: string;
  /** Results gathered earlier this turn (by a retrieval node), which back the reply too. */
  earlierResults?: ToolResult[];
  /** Tools this turn doesn't need, e.g. document search for an inventory question (SPEC §25). */
  exclude?: string[];
}

/** What a successful call tells staff, for the handoff summary (SPEC §27). */
function learnedFrom(tool: string, args: unknown): DealershipAgentUpdate {
  const input = args as Record<string, unknown>;
  if (tool === 'getVehicle' && typeof input.vehicleId === 'string')
    return { vehicleId: input.vehicleId };
  if (tool === 'recordTradeIn') return { collectedInformation: { tradeIn: input } };
  if (tool === 'updateLead') {
    const {
      firstName: _f,
      lastName: _l,
      email: _e,
      phone: _p,
      note: _n,
      status: _s,
      ...profile
    } = input;
    return Object.keys(profile).length ? { collectedInformation: { salesProfile: profile } } : {};
  }
  if (tool === 'calculatePayment' || tool === 'comparePaymentOptions')
    return { collectedInformation: { lastQuoteRequest: input } };
  return {};
}

/** One agent turn: the model may call its tools (up to 4 rounds), then answers. */
export async function runAgent(
  state: DealershipAgentStateType,
  config: RunnableConfig,
  { intent, variables, context, earlierResults = [], exclude = [] }: AgentTurn,
): Promise<DealershipAgentUpdate> {
  const runtime = runtimeOf(config);
  // Discounts approved in earlier turns still bind this turn's quotes (server-side, not the prompt).
  const approved = state.collectedInformation.appliedDiscounts as
    Record<string, number> | undefined;
  if (approved && !runtime.tools.context.appliedDiscounts)
    runtime.tools.context.appliedDiscounts = approved;
  const allowed = new Set([...AGENT_TOOLS[intent]].filter((name) => !exclude.includes(name)));
  const model = modelOf(runtime, intent).bindTools!(runtime.tools.definitionsFor(allowed));
  const conversation: BaseMessage[] = [
    new SystemMessage(systemPrompt(state, runtime, intent, variables)),
    ...(context ? [new SystemMessage(context)] : []),
    ...history(state),
  ];
  const results: ToolResult[] = [...earlierResults];
  const learned: DealershipAgentUpdate = {};
  // What tools taught us this turn; the sales profile accumulates across calls and turns.
  const collected: Record<string, unknown> = {};
  const collect = ({ salesProfile, ...rest }: Record<string, unknown> = {}) => {
    Object.assign(collected, rest);
    if (salesProfile)
      collected.salesProfile = {
        ...((collected.salesProfile ?? state.collectedInformation.salesProfile) as
          object | undefined),
        ...(salesProfile as object),
      };
  };
  const done = (update: DealershipAgentUpdate = {}): DealershipAgentUpdate => {
    // Set by tools (findCustomer, createLead), never by the model.
    const { customerId, leadId, appliedDiscounts } = runtime.tools.context;
    if (appliedDiscounts) collected.appliedDiscounts = appliedDiscounts;
    return {
      ...update,
      ...learned,
      ...(Object.keys(collected).length && { collectedInformation: collected }),
      ...(customerId && { customerId }),
      ...(leadId && { leadId }),
      turnToolResults: results,
      toolResults: results.slice(earlierResults.length),
    };
  };
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const reply = (await model.invoke(conversation, config)) as AIMessage;
    conversation.push(reply);
    const calls = round < MAX_TOOL_ROUNDS ? (reply.tool_calls ?? []) : [];
    if (!calls.length) return done({ response: String(reply.content) });
    for (const call of calls) {
      const result = await runtime.tools.call(call.name, call.args, allowed);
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
        return done({
          requiresHuman: true,
          handoffReason: handoff
            ? String((call.args as { reason?: string }).reason ?? 'OTHER')
            : 'TOOL_FAILURES',
          handoffDepartment: handoff
            ? (call.args as { department?: string }).department
            : undefined,
          handoffNote: handoff ? (call.args as { summary?: string }).summary : undefined,
        });
      if (result.ok) {
        const { collectedInformation, ...update } = learnedFrom(call.name, call.args);
        Object.assign(learned, update);
        collect(collectedInformation as Record<string, unknown> | undefined);
      }
    }
  }
  return done();
}
