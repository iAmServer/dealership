import type { ToolDefinition } from '@langchain/core/language_models/base';

/**
 * The tools a voice call may use (ADR-0011): the sales agent's, minus customer
 * look-ups a caller can't prove (findCustomer). Anything else is UNKNOWN_TOOL.
 */
export const VOICE_TOOLS: ReadonlySet<string> = new Set([
  'getDealershipInfo',
  'searchKnowledge',
  'requestHumanHandoff',
  'searchInventory',
  'getVehicle',
  'compareVehicles',
  'getDealRules',
  'calculatePayment',
  'comparePaymentOptions',
  'estimateTrade',
  'applyDiscount',
  'checkOffer',
  'findAppointmentAvailability',
  'createAppointment',
  'createLead',
  'updateLead',
  'recordTradeIn',
]);

/** A caller hears at most three options. */
export const MAX_SPOKEN_OPTIONS = 3;
const MAX_VOICE_SLOTS = 6;
/** Never read out: VINs, links and image lists. */
const UNSPOKEN_FIELDS = new Set(['vin', 'url', 'urls', 'images', 'image']);

function withoutUnspoken(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutUnspoken);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !UNSPOKEN_FIELDS.has(key))
      .map(([key, field]) => [key, withoutUnspoken(field)]),
  );
}

const firstOf = (list: unknown, count: number) =>
  Array.isArray(list) ? list.slice(0, count) : list;

/** What the voice model sees of a tool's data: fewer options, nothing it mustn't read out. */
export function voiceView(tool: string, data: unknown): unknown {
  const view = withoutUnspoken(data);
  if (!view || typeof view !== 'object' || Array.isArray(view)) return view;
  const record = view as Record<string, unknown>;
  switch (tool) {
    case 'searchInventory': {
      const vehicles = firstOf(record.vehicles, MAX_SPOKEN_OPTIONS);
      return {
        ...record,
        ...(Array.isArray(vehicles) && { count: vehicles.length, vehicles }),
        ...(record.suggestions !== undefined && {
          suggestions: firstOf(record.suggestions, MAX_SPOKEN_OPTIONS),
        }),
      };
    }
    case 'compareVehicles':
      return { ...record, vehicles: firstOf(record.vehicles, MAX_SPOKEN_OPTIONS) };
    case 'findAppointmentAvailability':
      return { ...record, slots: firstOf(record.slots, MAX_VOICE_SLOTS) };
    default:
      return record;
  }
}

/** Tools that save contact details: a caller must agree first. */
const CONSENT_TOOLS = new Set(['createLead', 'updateLead']);
const CONTACT_FIELDS = ['firstName', 'lastName', 'email', 'phone'];
const CONSENT_FIELD = 'customerAgreed';

/**
 * The definitions the voice model gets: the voice tools only, with a required
 * `customerAgreed` on the tools that save contact details.
 */
export function voiceToolDefinitions(definitions: ToolDefinition[]): ToolDefinition[] {
  return definitions
    .filter((tool) => VOICE_TOOLS.has(tool.function.name))
    .map((tool) => {
      if (!CONSENT_TOOLS.has(tool.function.name)) return tool;
      const parameters = tool.function.parameters as {
        properties?: Record<string, unknown>;
        required?: string[];
      };
      return {
        ...tool,
        function: {
          ...tool.function,
          parameters: {
            ...parameters,
            properties: {
              ...parameters.properties,
              [CONSENT_FIELD]: {
                type: 'boolean',
                description:
                  'true only if the caller said yes, in their own words, to the dealership saving their details and contacting them',
              },
            },
          },
        },
      };
    });
}

export type VoiceArguments =
  { ok: true; arguments: Record<string, unknown> } | { ok: false; errorCode: 'CONSENT_REQUIRED' };

/**
 * A voice tool call's arguments, as the shared tool expects them. Saving a name or
 * contact details without the caller's yes is refused with CONSENT_REQUIRED.
 */
export function voiceArguments(tool: string, raw: Record<string, unknown>): VoiceArguments {
  if (!CONSENT_TOOLS.has(tool)) return { ok: true, arguments: raw };
  const { [CONSENT_FIELD]: agreed, ...rest } = raw;
  const savesContact = CONTACT_FIELDS.some((field) => rest[field] !== undefined);
  if (savesContact && agreed !== true) return { ok: false, errorCode: 'CONSENT_REQUIRED' };
  return { ok: true, arguments: rest };
}
