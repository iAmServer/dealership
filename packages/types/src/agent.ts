import type { RetrievedDocument } from './knowledge.js';
import type { Locale } from './locale.js';

/** Agents in the orchestrator graph (SPEC §11). */
export type AgentName = 'ORCHESTRATOR' | 'SALES' | 'SERVICE' | 'RECEPTION' | 'FOLLOW_UP';

export type AgentChannel = 'WEB_CHAT' | 'SMS' | 'VOICE';

/** A conversation turn as the agents see it: plain data, so state stays serializable (SPEC §12). */
export interface AgentMessage {
  role: 'user' | 'assistant' | 'tool' | 'human_agent';
  content: string;
  /** For tool messages. */
  toolName?: string;
  createdAt: string;
}

/** A tool's outcome: language-neutral codes and data; the agent writes the words (SPEC §46). */
export interface ToolResult {
  tool: string;
  ok: boolean;
  data?: unknown;
  /** e.g. `VEHICLE_NOT_FOUND`, `SLOT_UNAVAILABLE`, or an executor code (`ToolFailureCode`). */
  errorCode?: string;
  /** For INVALID_INPUT: what to fix, so the model can retry with correct arguments. */
  issues?: { path: string; message: string }[];
}

/** SPEC §12, plus the conversation language (§46). */
export interface DealershipAgentStateValues {
  dealershipId: string;
  conversationId: string;
  customerId?: string;
  leadId?: string;
  vehicleId?: string;
  channel: AgentChannel;
  locale: Locale;
  intent?: string;
  messages: AgentMessage[];
  retrievedDocuments: RetrievedDocument[];
  toolResults: ToolResult[];
  collectedInformation: Record<string, unknown>;
  requiresHuman: boolean;
  handoffReason?: string;
  response?: string;
}

/** A Groq model in the catalog, with what the runtime needs to call it correctly. */
export interface AIModelOption {
  id: string;
  label: string;
  /**
   * Reasons before answering, and the reasoning counts against the output limit
   * (e.g. GPT-OSS), so it is called with room beyond the reply itself.
   */
  reasoning: boolean;
}

/** One model's settings. The platform sets them for every dealership (environment). */
export interface AIModelSettings {
  model: string;
  /** 0–1. Low by default: answers should be consistent and grounded. */
  temperature: number;
  maxOutputTokens: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AIRunStart {
  dealershipId: string;
  conversationId?: string;
  agent: AgentName;
  model: string;
  /** `id@vN` (ADR-0007). */
  promptVersion?: string;
}

export interface AIRunOutcome {
  status: 'SUCCEEDED' | 'FAILED';
  /** The agent that answered and the model it used, when they differ from the start (model per agent). */
  agent?: AgentName;
  model?: string;
  usage?: TokenUsage;
  latencyMs: number;
  errorMessage?: string;
}

/** One recorded run (SPEC §31). Bound to its dealership; events and the outcome can't move it. */
export interface AIRunHandle {
  readonly id: string;
  event(type: string, payload?: unknown): Promise<void>;
  finish(outcome: AIRunOutcome): Promise<void>;
}

/** Port for recording AI runs; `@dealership/database` implements it with Prisma. */
export interface AIRunRecorder {
  start(run: AIRunStart): Promise<AIRunHandle>;
}

/** The models a run uses: each agent's, and the backup (null when none is set). */
export interface ResolvedAIModels {
  agents: Record<AgentName, AIModelSettings>;
  backup: AIModelSettings | null;
}

/** Why a call went to the backup model instead of the chosen one. */
export type ModelFallbackReason =
  | 'RATE_LIMITED'
  | 'PROVIDER_ERROR'
  | 'TIMEOUT'
  | 'CONNECTION'
  | 'MISSING_KEY'
  /** Groq refused the key (401/403). */
  | 'KEY_REJECTED'
  | 'CIRCUIT_OPEN';

/** Payload of a `model.fallback` AgentEvent. Models are `provider:model` (`groq:…`). */
export interface ModelFallback {
  agent: AgentName;
  reason: ModelFallbackReason;
  from: string;
  to: string;
}

/** Why a conversation goes to a person (SPEC §27). */
export type HandoffReason =
  | 'CUSTOMER_REQUEST'
  | 'COMPLAINT'
  | 'FINANCE'
  | 'SENSITIVE'
  | 'UNCERTAIN'
  | 'UNSUPPORTED'
  /** A technician or service advisor has to look at it (SPEC §14). */
  | 'TECHNICIAN_REVIEW'
  /** Service, warranty or billing for a vehicle already bought (sales agent). */
  | 'EXISTING_PURCHASE'
  /** A discount or deal terms above the assistant's limits. */
  | 'MANAGER_APPROVAL'
  /** The assistant tried twice and its tools could not answer. */
  | 'UNABLE_TO_ANSWER'
  | 'TOOL_FAILURES'
  | 'AI_UNAVAILABLE'
  | 'OTHER';

export type HandoffDepartment = 'SALES' | 'SERVICE' | 'RECEPTION' | 'FINANCE';

/**
 * What staff need to take over without reading the transcript (SPEC §27).
 * `conversationSummary` is written in `locale`, the staff member's language;
 * the transcript itself stays in the customer's language.
 */
export interface HandoffSummary {
  locale: Locale;
  customerLocale: Locale;
  reason: HandoffReason;
  recommendedDepartment: HandoffDepartment;
  intent?: string;
  customerId?: string;
  leadId?: string;
  vehicleId?: string;
  conversationSummary: string;
  informationCollected: Record<string, unknown>;
  toolsExecuted: string[];
  toolResults: ToolResult[];
}
