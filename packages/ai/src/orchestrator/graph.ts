import { SystemMessage } from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import { END, START, StateGraph, type BaseCheckpointSaver } from '@langchain/langgraph';
import type { HandoffDepartment, HandoffReason, HandoffSummary } from '@dealership/types';
import { resolveConversationLocale } from '../agent/language.js';
import { DealershipAgentState, type DealershipAgentStateType } from '../agent/state.js';
import { getPrompt } from '../prompts/library.js';
import { languageInstruction, promptRef, renderPrompt } from '../prompts/prompt.js';
import { checkReply, findViolation, missingDisclosure } from './guardrails.js';
import { fixedMessage } from './messages.js';
import {
  assistantMessage,
  history,
  lastUserMessage,
  modelOf,
  runtimeOf,
  systemPrompt,
  type Intent,
  type OrchestratorRuntime,
} from './runtime.js';
import {
  afterTriage,
  receptionAgentNode,
  receptionLookupNode,
  receptionTriageNode,
} from './reception.js';
import { serviceAgentNode, serviceIntakeNode } from './service.js';
import {
  needsKnowledge,
  salesAgentNode,
  salesKnowledgeNode,
  salesRequirementsNode,
} from './sales.js';

export type { Intent, OrchestratorRuntime } from './runtime.js';

/**
 * "Can I talk to a person?" is recognized without the model (SPEC §27). The agent
 * then gets the customer's contact details and hands off with a time frame;
 * never a bare handoff with no way to reach them.
 */
const ASKS_FOR_HUMAN = [
  /\b(human|real person|live (agent|person)|representative|sales ?(person|rep|man|woman)|someone (real|from (sales|service))|speak (to|with) (someone|somebody|a person|an agent)|talk (to|with) (someone|somebody|a person|an agent))\b/i,
  /\b(humain|vraie personne|vendeur|vendeuse|conseiller|conseillère|représentant|parler (à|avec) (quelqu['’]un|une personne|un vendeur))/i,
];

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
    salesTopic: undefined,
    receptionTopic: undefined,
    guardrailViolation: undefined,
    guardrailDetail: undefined,
    response: undefined,
    requiresHuman: false,
    handoffReason: undefined,
    handoffDepartment: undefined,
    handoffNote: undefined,
    handoffMessage: undefined,
    handoffSummary: undefined,
  };
}

export function parseIntent(text: string): Intent {
  const match = /\b(SALES|SERVICE|RECEPTION|FINANCE|HANDOFF)\b/i.exec(text);
  return (match?.[1]?.toUpperCase() as Intent | undefined) ?? 'RECEPTION';
}

/**
 * A short follow-up (a yes, a time, a contact detail) continues the current sales
 * or service conversation instead of being classified on its own: "10 works,
 * marie@example.com" must reach the agent that offered the time.
 */
const CONTINUES = [
  /^\s*(yes|yeah|yep|ok(ay)?|sure|sounds good|perfect|great|that works|no|nope|oui|non|d['’]accord|parfait|bien sûr|super|ça marche)\b/i,
  /[\w.+-]+@[\w-]+\.[\w.]+/,
  /\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/,
  /\b\d{1,2}(:\d{2})?\s?(am|pm|h\d{0,2})\b/i,
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain)\b/i,
  // Greetings and thanks, typos included ("Bonjuor"): the conversation goes on, with its context.
  /^\s*(hi|hello|hey|thanks?|thank you|merci|bonj\w*|bonsoir|salut|all[oô]|yo)\b/i,
  // Follow-ups on the same deal: "what about a sedan?", "options of lowering it", "et pour…".
  /^\s*(what about|how about|and (if|what|for)|wait|actually|options?|lower|cheaper|et (si|pour)|pis|pour (un|une)|moins cher|plus bas)\b/i,
  // A budget or payday answer: "$150 biweekly", "around 30k", "aux deux semaines".
  /\$\s?\d|\d\s?\$|\b\d+\s?k\b/i,
  /\b(weekly|bi-?weekly|monthly|every (two|2) weeks|hebdo(madaire)?|aux deux semaines|mensuel(lement)?)\b/i,
];
const STICKY_INTENTS = new Set(['SALES', 'SERVICE']);
const CONTINUATION_MAX_LENGTH = 120;

export function continuesConversation(previousIntent: string | undefined, message: string) {
  return (
    STICKY_INTENTS.has(previousIntent ?? '') &&
    message.length <= CONTINUATION_MAX_LENGTH &&
    CONTINUES.some((pattern) => pattern.test(message))
  );
}

async function routerNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const runtime = runtimeOf(config);
  const message = lastUserMessage(state);
  if (ASKS_FOR_HUMAN.some((pattern) => pattern.test(message))) {
    // The agent already in the conversation (else reception) takes the request.
    const intent = STICKY_INTENTS.has(state.intent ?? '') ? state.intent : 'RECEPTION';
    await runtime.onEvent?.('router.intent', { intent, personRequested: true });
    return { intent, personRequested: true };
  }
  if (continuesConversation(state.intent, message)) {
    await runtime.onEvent?.('router.intent', { intent: state.intent, continued: true });
    return { intent: state.intent };
  }
  const routerPrompt = getPrompt('orchestrator.router');
  const answer = await modelOf(runtime, 'ORCHESTRATOR').invoke(
    [
      new SystemMessage(renderPrompt(routerPrompt, { dealershipName: runtime.dealershipName })),
      ...history(state).slice(-6),
    ],
    config,
  );
  const intent = parseIntent(String(answer.content));
  await runtime.onEvent?.('router.intent', { intent, prompt: promptRef(routerPrompt) });
  // Payments, rates and approval questions are the sales agent's to structure; it hands
  // off itself for a credit application, contract or legal question.
  if (intent === 'FINANCE') return { intent: 'SALES' };
  return intent === 'HANDOFF'
    ? { intent, requiresHuman: true, handoffReason: 'OTHER' }
    : { intent };
}

/** SPEC §28: replace replies that state what no tool backed up, or leak the prompt. */
async function guardrailNode(state: DealershipAgentStateType, config: RunnableConfig) {
  const runtime = runtimeOf(config);
  const reply = state.response?.trim() || fixedMessage('guardrailFallback', state.locale);
  if (!state.response?.trim())
    await runtime.onEvent?.('guardrail.blocked', {
      violation: 'EMPTY_REPLY',
      detail: 'the agent gave no answer after its corrections',
    });
  const intent = (state.intent as Intent | undefined) ?? 'RECEPTION';
  // Only the fixed instructions count as the prompt: requirements and intake are the customer's own words.
  const finding = findViolation(
    reply,
    state.turnToolResults,
    systemPrompt(state, runtime, intent, {
      requirements: '',
      followUp: '',
      intake: '',
      safety: '',
    }),
    {
      forbidDiagnosis: intent === 'SERVICE',
      earlierResults: state.toolResults,
      customerMessages: state.messages.filter((m) => m.role === 'user').map((m) => m.content),
    },
  );
  const violation = finding?.violation;
  // The cause goes on the run: which rule, and what text tripped it.
  if (finding) await runtime.onEvent?.('guardrail.blocked', { ...finding, reply });
  const disclosure = violation
    ? undefined
    : missingDisclosure(reply, state.turnToolResults, state.locale);
  const response = violation
    ? fixedMessage(
        violation === 'DEFINITIVE_DIAGNOSIS' ? 'inspectionFallback' : 'guardrailFallback',
        state.locale,
      )
    : disclosure
      ? `${reply}\n\n${disclosure}`
      : reply;
  return {
    response,
    guardrailViolation: violation ?? (state.response?.trim() ? undefined : 'EMPTY_REPLY'),
    guardrailDetail: finding?.detail,
    messages: [assistantMessage(response)],
  };
}

const DEPARTMENT: Record<Intent, HandoffDepartment> = {
  FINANCE: 'FINANCE',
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
    const answer = await modelOf(runtime, 'ORCHESTRATOR').invoke(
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
    recommendedDepartment:
      reason === 'FINANCE'
        ? 'FINANCE'
        : ((state.handoffDepartment as HandoffDepartment | undefined) ?? DEPARTMENT[intent]),
    intent: state.intent,
    customerId: state.customerId,
    leadId: state.leadId,
    vehicleId: state.vehicleId,
    conversationSummary: state.handoffNote ?? (await summarize(state, runtime, config)),
    informationCollected: state.collectedInformation,
    toolsExecuted: [...new Set(state.toolResults.map((r) => r.tool))],
    toolResults: state.toolResults.slice(-10),
  };
  // The agent's own words when it wrote them (who will reach out, how, when) and they pass
  // the checks; otherwise the fixed acknowledgement.
  const own = state.handoffMessage?.trim();
  const response =
    own && !checkReply(own, state.turnToolResults, '', { earlierResults: state.toolResults })
      ? own
      : fixedMessage('handoff', state.locale);
  await runtime.onEvent?.('handoff.requested', {
    reason,
    department: summary.recommendedDepartment,
  });
  return {
    requiresHuman: true,
    personRequested: false,
    handoffSummary: summary,
    response,
    messages: [assistantMessage(response)],
  };
}

/** Where each intent's own graph starts. */
const FIRST_NODE: Record<string, 'salesRequirements' | 'serviceIntake' | 'receptionTriage'> = {
  SALES: 'salesRequirements',
  SERVICE: 'serviceIntake',
  RECEPTION: 'receptionTriage',
};

const afterAgent = (state: DealershipAgentStateType) =>
  state.requiresHuman ? 'handoff' : 'guardrails';

/**
 * The orchestrator (SPEC §11): language → router → one of
 * - sales: requirements → documents (policy questions only) → sales agent with inventory tools
 * - service: intake (symptoms, category, urgency) → service agent, which recommends an inspection
 * - reception: triage → (dealership details and documents) → reception agent, or on to sales,
 *   service or a person
 * - handoff
 * Every agent reply then passes the guardrails, unless the agent handed off.
 */
export function buildOrchestrator(checkpointer?: BaseCheckpointSaver) {
  return new StateGraph(DealershipAgentState)
    .addNode('language', languageNode)
    .addNode('router', routerNode)
    .addNode('salesRequirements', salesRequirementsNode)
    .addNode('salesKnowledge', salesKnowledgeNode)
    .addNode('salesAgent', salesAgentNode)
    .addNode('serviceIntake', serviceIntakeNode)
    .addNode('serviceAgent', serviceAgentNode)
    .addNode('receptionTriage', receptionTriageNode)
    .addNode('receptionLookup', receptionLookupNode)
    .addNode('receptionAgent', receptionAgentNode)
    .addNode('guardrails', guardrailNode)
    .addNode('handoff', handoffNode)
    .addEdge(START, 'language')
    .addEdge('language', 'router')
    .addConditionalEdges(
      'router',
      (state) =>
        state.requiresHuman ? 'handoff' : (FIRST_NODE[state.intent ?? ''] ?? 'receptionTriage'),
      ['handoff', 'salesRequirements', 'serviceIntake', 'receptionTriage'],
    )
    .addConditionalEdges('receptionTriage', afterTriage, [
      'handoff',
      'salesRequirements',
      'serviceIntake',
      'receptionLookup',
      'receptionAgent',
    ])
    .addEdge('receptionLookup', 'receptionAgent')
    .addConditionalEdges('receptionAgent', afterAgent, ['handoff', 'guardrails'])
    .addEdge('serviceIntake', 'serviceAgent')
    .addConditionalEdges('serviceAgent', afterAgent, ['handoff', 'guardrails'])
    .addConditionalEdges(
      'salesRequirements',
      (state) => (needsKnowledge(state) ? 'salesKnowledge' : 'salesAgent'),
      ['salesKnowledge', 'salesAgent'],
    )
    .addEdge('salesKnowledge', 'salesAgent')
    .addConditionalEdges('salesAgent', afterAgent, ['handoff', 'guardrails'])
    .addEdge('guardrails', END)
    .addEdge('handoff', END)
    .compile({ checkpointer });
}

export type Orchestrator = ReturnType<typeof buildOrchestrator>;
