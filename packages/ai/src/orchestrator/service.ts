import { SystemMessage } from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import type { ServiceIntake, ServiceUrgency } from '@dealership/types';
import { z } from 'zod';
import type { DealershipAgentStateType, DealershipAgentUpdate } from '../agent/state.js';
import { getPrompt } from '../prompts/library.js';
import { promptRef, renderPrompt } from '../prompts/prompt.js';
import { history, modelOf, runAgent, runtimeOf } from './runtime.js';

/** Key in `collectedInformation`; it also goes to the service advisor in the handoff summary. */
export const INTAKE_KEY = 'serviceIntake';

const phrase = z.string().trim().min(1).max(120);
const SERVICE_EXTRACTION = {
  category: z.enum([
    'BRAKES',
    'ENGINE',
    'TRANSMISSION',
    'ELECTRICAL',
    'STEERING_SUSPENSION',
    'TIRES_WHEELS',
    'HVAC',
    'EXHAUST',
    'FLUID_LEAK',
    'WARNING_LIGHT',
    'MAINTENANCE',
    'RECALL',
    'BODY_GLASS',
    'OTHER',
  ]),
  urgency: z.enum(['SAFETY', 'SOON', 'ROUTINE']),
  symptoms: z.array(phrase).max(10),
  warningLights: z.array(phrase).max(10),
  conditions: phrase,
  since: phrase,
  vehicle: z
    .object({
      year: z.number().int().min(1950).max(2100),
      make: phrase,
      model: phrase,
      mileageKm: z.number().int().nonnegative().max(2_000_000),
    })
    .partial(),
};

/**
 * Signs that a vehicle may be unsafe to drive, in English and French. They raise
 * the urgency whatever the model said: a missed safety warning costs more than an
 * unneeded one. No trailing \b: accented final letters aren't word characters.
 */
const SAFETY_SIGNS = [
  /\b(brakes?|braking|steering|smoke|smoking|overheat(s|ing)?|burning smell|airbag|flashing (check engine|engine light|light))/i,
  /\b(freins?|freinage|direction|volant|fumée|surchauffe|odeur de brûlé|coussin gonflable|voyant (moteur )?clignot)/i,
];
const URGENCY_RANK: Record<ServiceUrgency, number> = { ROUTINE: 0, SOON: 1, SAFETY: 2 };

export const knownIntake = (state: DealershipAgentStateType): ServiceIntake =>
  (state.collectedInformation[INTAKE_KEY] as ServiceIntake | undefined) ?? {
    symptoms: [],
    warningLights: [],
  };

const union = (a: string[], b: string[] = []) => [
  ...new Set([...a, ...b].map((item) => item.trim()).filter(Boolean)),
];

/** Reads the extraction answer field by field, dropping anything invalid. */
export function parseServiceExtraction(answer: string): Partial<ServiceIntake> {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? '{}') as Record<string, unknown>;
  } catch {
    raw = {};
  }
  const parsed: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(SERVICE_EXTRACTION)) {
    const result = schema.safeParse(raw[key]);
    if (result.success && raw[key] !== undefined) parsed[key] = result.data;
  }
  return parsed as Partial<ServiceIntake>;
}

/** Merges a turn's extraction into the intake; urgency never goes down, and safety signs force SAFETY. */
export function mergeIntake(
  known: ServiceIntake,
  update: Partial<ServiceIntake>,
  customerMessages: string[],
): ServiceIntake {
  const merged: ServiceIntake = {
    ...known,
    ...update,
    symptoms: union(known.symptoms, update.symptoms),
    warningLights: union(known.warningLights, update.warningLights),
    vehicle: { ...known.vehicle, ...update.vehicle },
  };
  if (!Object.keys(merged.vehicle!).length) delete merged.vehicle;
  const candidates: ServiceUrgency[] = [known.urgency, update.urgency].filter(
    (u): u is ServiceUrgency => u !== undefined,
  );
  if (
    merged.category === 'BRAKES' ||
    customerMessages.some((text) => SAFETY_SIGNS.some((sign) => sign.test(text)))
  )
    candidates.push('SAFETY');
  const urgency = candidates.sort((a, b) => URGENCY_RANK[b] - URGENCY_RANK[a])[0];
  if (urgency) merged.urgency = urgency;
  return merged;
}

/** Step 1: collect symptoms, classify the category and decide the urgency. */
export async function serviceIntakeNode(
  state: DealershipAgentStateType,
  config: RunnableConfig,
): Promise<DealershipAgentUpdate> {
  const runtime = runtimeOf(config);
  const prompt = getPrompt('service.intake');
  const known = knownIntake(state);
  const customerMessages = state.messages.filter((m) => m.role === 'user').map((m) => m.content);
  let update: Partial<ServiceIntake> = {};
  try {
    const answer = await modelOf(runtime, 'SERVICE').invoke(
      [
        new SystemMessage(renderPrompt(prompt, { known: JSON.stringify(known) })),
        ...history(state).slice(-8),
      ],
      config,
    );
    update = parseServiceExtraction(String(answer.content));
  } catch (error) {
    // The agent still answers, and the safety rules below still apply.
    await runtime.onEvent?.('service.intake_failed', { message: (error as Error).message });
  }
  const intake = mergeIntake(known, update, customerMessages);
  await runtime.onEvent?.('service.intake', {
    category: intake.category,
    urgency: intake.urgency,
    prompt: promptRef(prompt),
  });
  return { collectedInformation: { [INTAKE_KEY]: intake } };
}

/** What a clarifying question could still ask (in English; the agent replies in the customer's language). */
export function missingDetails(intake: ServiceIntake): string[] {
  const missing: string[] = [];
  if (!intake.symptoms.length && !intake.warningLights.length)
    missing.push('what they are noticing');
  if (!intake.conditions) missing.push('when it happens');
  if (!intake.since) missing.push('since when');
  if (!intake.vehicle?.model) missing.push('the vehicle (year, make and model)');
  return missing.slice(0, 2);
}

const SAFETY_INSTRUCTION =
  'This may be unsafe to drive: say so clearly and kindly, advise them not to drive it until it is inspected, and offer to connect them with a service advisor.';

/** Step 2: answer with an inspection recommendation and, if needed, one clarifying question. */
export async function serviceAgentNode(
  state: DealershipAgentStateType,
  config: RunnableConfig,
): Promise<DealershipAgentUpdate> {
  const intake = knownIntake(state);
  const missing = missingDetails(intake);
  return runAgent(state, config, {
    intent: 'SERVICE',
    variables: {
      intake: JSON.stringify(intake),
      safety: intake.urgency === 'SAFETY' ? SAFETY_INSTRUCTION : '',
      followUp: missing.length
        ? `Ask one short clarifying question about ${missing.join(' or ')}.`
        : '',
    },
  });
}
