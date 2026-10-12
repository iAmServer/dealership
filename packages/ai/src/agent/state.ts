import { Annotation } from '@langchain/langgraph';
import type {
  AgentChannel,
  AgentMessage,
  HandoffSummary,
  Locale,
  RetrievedDocument,
  ToolResult,
} from '@dealership/types';

export class ScopeViolationError extends Error {
  constructor(field: string) {
    super(`${field} is fixed for a conversation and cannot be changed by a node`);
    this.name = 'ScopeViolationError';
  }
}

/** Set once when the run starts; any later change is a bug (or an attempt to switch tenant). */
function fixed<T>(field: string) {
  return Annotation<T>({
    reducer: (current, next) => {
      if (current !== undefined && next !== undefined && next !== current)
        throw new ScopeViolationError(field);
      return current ?? next;
    },
    default: () => undefined as T,
  });
}

/** Last write wins. */
const latest = <T>(initial: () => T) =>
  Annotation<T>({ reducer: (_current, next) => next, default: initial });

/**
 * LangGraph state for a dealership conversation (SPEC §12, §46). Plain data only,
 * so checkpoints serialize cleanly; no clients, services or Prisma objects. The
 * tenant and conversation can't change during a run.
 */
export const DealershipAgentState = Annotation.Root({
  dealershipId: fixed<string>('dealershipId'),
  conversationId: fixed<string>('conversationId'),
  channel: fixed<AgentChannel>('channel'),
  /** This turn was spoken on a voice call: the reply will be read aloud (set on every turn). */
  spoken: latest<boolean>(() => false),
  customerId: latest<string | undefined>(() => undefined),
  leadId: latest<string | undefined>(() => undefined),
  vehicleId: latest<string | undefined>(() => undefined),
  /** The customer's language; follows them if they switch (SPEC §46). */
  locale: latest<Locale>(() => 'en'),
  intent: latest<string | undefined>(() => undefined),
  /** What this turn's sales message is about: decides whether documents are retrieved (SPEC §25). */
  salesTopic: latest<string | undefined>(() => undefined),
  /** What this turn's reception message needs (details, documents, another agent, a person). */
  receptionTopic: latest<string | undefined>(() => undefined),
  /** Appended to by each node. */
  messages: Annotation<AgentMessage[]>({
    reducer: (current, next) => current.concat(next),
    default: () => [],
  }),
  /** Replaced by each retrieval: only the latest question's context matters. */
  retrievedDocuments: latest<RetrievedDocument[]>(() => []),
  toolResults: Annotation<ToolResult[]>({
    reducer: (current, next) => current.concat(next),
    default: () => [],
  }),
  /** Facts gathered so far (name, phone, vehicle of interest…), merged key by key. */
  collectedInformation: Annotation<Record<string, unknown>>({
    reducer: (current, next) => ({ ...current, ...next }),
    default: () => ({}),
  }),
  requiresHuman: latest<boolean>(() => false),
  handoffReason: latest<string | undefined>(() => undefined),
  /** The department the agent asked to hand off to, when it named one. */
  handoffDepartment: latest<string | undefined>(() => undefined),
  /** The agent's own summary for staff, given with requestHumanHandoff. */
  handoffNote: latest<string | undefined>(() => undefined),
  /** What the agent tells the customer when it hands off: who will reach out, and when. */
  handoffMessage: latest<string | undefined>(() => undefined),
  /** The customer asked for a person: the agent gets contact details, then hands off (until it does). */
  personRequested: latest<boolean>(() => false),
  handoffSummary: latest<HandoffSummary | undefined>(() => undefined),
  /** This turn's tool results only: what the guardrails check the reply against (SPEC §28). */
  turnToolResults: latest<ToolResult[]>(() => []),
  /** Set when the guardrails replaced the model's reply. */
  guardrailViolation: latest<string | undefined>(() => undefined),
  /** What tripped it (the amount, rate or phrase), for logs. */
  guardrailDetail: latest<string | undefined>(() => undefined),
  response: latest<string | undefined>(() => undefined),
});

export type DealershipAgentStateType = typeof DealershipAgentState.State;
export type DealershipAgentUpdate = typeof DealershipAgentState.Update;

/**
 * LangGraph thread for a conversation. Prefixed with the dealership so two
 * tenants can never share checkpoints, even with colliding conversation ids.
 */
export const threadIdFor = (dealershipId: string, conversationId: string) =>
  `${dealershipId}:${conversationId}`;
