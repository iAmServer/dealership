import { SystemMessage } from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import { z } from 'zod';
import type { DealershipAgentStateType, DealershipAgentUpdate } from '../agent/state.js';
import { getPrompt } from '../prompts/library.js';
import { promptRef, renderPrompt } from '../prompts/prompt.js';
import { preload, preloadedContext } from './context.js';
import { history, lastUserMessage, modelOf, runAgent, runtimeOf } from './runtime.js';

/**
 * What a reception message needs (SPEC §16, §25): dealership details, documents,
 * another agent, or a person.
 */
export type ReceptionTopic =
  'HOURS_LOCATION' | 'KNOWLEDGE' | 'SALES' | 'SERVICE' | 'FINANCE' | 'PERSON' | 'OTHER';

const TOPIC = z
  .enum(['HOURS_LOCATION', 'KNOWLEDGE', 'SALES', 'SERVICE', 'FINANCE', 'PERSON', 'OTHER'])
  .catch('OTHER');

/** Used when the model can't triage: hours, address and contact questions, in both languages. */
const ASKS_HOURS_OR_LOCATION = [
  /\b(hours?|open|close[sd]?|closing|address|located|location|directions?|where are you|phone|call you|email|contact)\b/i,
  /\b(heures?|ouvert|ouvrez|ferm(é|ez|ez-vous|e)|adresse|situé|où êtes-vous|itinéraire|téléphone|courriel|joindre)/i,
];

export function parseReceptionTopic(answer: string): ReceptionTopic {
  try {
    const json = /\{[\s\S]*\}/.exec(answer)?.[0];
    return TOPIC.parse(json ? (JSON.parse(json) as { topic?: unknown }).topic : undefined);
  } catch {
    return 'OTHER';
  }
}

/** Step 1: decide what this message needs. */
export async function receptionTriageNode(
  state: DealershipAgentStateType,
  config: RunnableConfig,
): Promise<DealershipAgentUpdate> {
  const runtime = runtimeOf(config);
  const prompt = getPrompt('reception.triage');
  let topic: ReceptionTopic = 'OTHER';
  try {
    const answer = await modelOf(runtime, 'RECEPTION').invoke(
      [new SystemMessage(renderPrompt(prompt, {})), ...history(state).slice(-6)],
      config,
    );
    topic = parseReceptionTopic(String(answer.content));
  } catch (error) {
    await runtime.onEvent?.('reception.triage_failed', { message: (error as Error).message });
  }
  if (topic === 'OTHER' && ASKS_HOURS_OR_LOCATION.some((p) => p.test(lastUserMessage(state))))
    topic = 'HOURS_LOCATION';
  await runtime.onEvent?.('reception.topic', { topic, prompt: promptRef(prompt) });
  return routeFromReception(topic);
}

/** Reception hands a message to the right graph, or to a person. */
function routeFromReception(topic: ReceptionTopic): DealershipAgentUpdate {
  switch (topic) {
    case 'SALES':
    case 'SERVICE':
      return { intent: topic, receptionTopic: topic };
    case 'FINANCE':
      // Payments and rates are structured by the sales agent, which hands off itself when needed.
      return { intent: 'SALES', receptionTopic: topic };
    case 'PERSON':
      // The reception agent gets contact details first, then hands off (requestHumanHandoff).
      return { receptionTopic: topic, personRequested: true };
    default:
      return { receptionTopic: topic };
  }
}

/** Where reception goes next. */
export function afterTriage(
  state: DealershipAgentStateType,
): 'handoff' | 'salesRequirements' | 'serviceIntake' | 'receptionLookup' | 'receptionAgent' {
  if (state.requiresHuman) return 'handoff';
  if (state.intent === 'SALES') return 'salesRequirements';
  if (state.intent === 'SERVICE') return 'serviceIntake';
  return state.receptionTopic === 'HOURS_LOCATION' || state.receptionTopic === 'KNOWLEDGE'
    ? 'receptionLookup'
    : 'receptionAgent';
}

/** Step 2: hours and location come from the dealership's settings and its documents; policies from documents. */
export const receptionLookupNode = (state: DealershipAgentStateType, config: RunnableConfig) =>
  preload(
    state,
    config,
    state.receptionTopic === 'HOURS_LOCATION'
      ? ['getDealershipInfo', 'searchKnowledge']
      : ['searchKnowledge'],
  );

/** Step 3: answer from what was looked up, with the common tools if more is needed. */
export const receptionAgentNode = (state: DealershipAgentStateType, config: RunnableConfig) =>
  runAgent(state, config, {
    intent: 'RECEPTION',
    context: preloadedContext(state.turnToolResults),
    earlierResults: state.turnToolResults,
  });
