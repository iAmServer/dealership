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

/** LLM vendors a dealership can choose from. */
export type AIProvider = 'openai' | 'anthropic' | 'groq' | 'google' | 'mistral';

/** A model in the catalog, with what the runtime needs to call it correctly. */
export interface AIModelOption {
  id: string;
  provider: AIProvider;
  label: string;
  /** Rough positioning, for the settings UI. */
  tier: 'fast' | 'balanced' | 'best';
  /** False when the API rejects `temperature` (e.g. Claude Opus/Sonnet 5.5, which think adaptively). */
  supportsTemperature: boolean;
  /** False when `tool_choice` any/tool is rejected; agents must use `auto` (Stage 4.2+). */
  supportsForcedToolChoice: boolean;
  /**
   * Reasons before answering, and the reasoning counts against the output limit
   * (e.g. GPT-OSS on Groq), so it is called with room beyond the reply itself.
   */
  reasoning: boolean;
}

export interface AIProviderStatus {
  id: AIProvider;
  label: string;
  /** A recommended provider (OpenAI, Anthropic, Groq), listed first. */
  main: boolean;
  /** A key is available for this dealership (its own, or the platform's when allowed). */
  configured: boolean;
  /** Whose key is used: the dealership's own (billed to it) or the platform's. */
  keySource?: AIKeySource;
}

export type AIKeySource = 'DEALERSHIP' | 'PLATFORM';
export type AIKeyStatus = 'ACTIVE' | 'UNVERIFIED' | 'INVALID';

/** A dealership's own key as the API shows it (Stage 8.6): never the key itself. */
export interface AIKeySummary {
  provider: AIProvider;
  last4: string;
  status: AIKeyStatus;
  lastVerifiedAt?: string;
  updatedAt: string;
}

export interface AIKeysResponse {
  keys: AIKeySummary[];
  /** False when the platform has no master key, so keys can't be stored. */
  canStoreKeys: boolean;
  /** Whether providers without a dealership key fall back to the platform's. */
  platformKeysAllowed: boolean;
}

export interface SaveAIKeyRequest {
  apiKey: string;
}

/** Result of the cheap test call made when a key is saved. */
export type AIKeyCheck = 'VALID' | 'INVALID' | 'UNREACHABLE';

/** Per-dealership model settings. */
export interface AIModelSettings {
  provider: AIProvider;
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

/** One agent's own provider and model; creativity and reply length follow the dealership default. */
export type AgentModelOverride = Pick<AIModelSettings, 'provider' | 'model'>;

/** Overrides by agent; an agent without one uses the dealership default. */
export type AgentModelOverrides = Partial<Record<AgentName, AgentModelOverride>>;

export interface AISettingsResponse {
  settings: AIModelSettings;
  agentModels: AgentModelOverrides;
  /** Used when the chosen model's provider is down, rate-limited or has no key (Stage 8.5). */
  backup: AgentModelOverride | null;
  /**
   * One model for every assistant: per-agent overrides are kept but ignored, so
   * switching back restores them. The backup model still applies.
   */
  singleModel: boolean;
  /** Every provider, and whether it can be used on this platform. */
  providers: AIProviderStatus[];
  /** Models a dealership may choose from, across providers. */
  models: AIModelOption[];
  /** True when the dealership hasn't changed anything (platform defaults apply). */
  isDefault: boolean;
}

export type UpdateAISettingsRequest = Partial<AIModelSettings> & {
  /** `null` removes an agent's override. */
  agentModels?: Partial<Record<AgentName, AgentModelOverride | null>>;
  /** `null` removes the backup model. */
  backup?: AgentModelOverride | null;
  singleModel?: boolean;
};

/** The models a run uses: each agent's, and the backup (null when none is usable). */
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
  /** The provider refused the key (401/403), e.g. a revoked dealership key. */
  | 'KEY_REJECTED'
  | 'CIRCUIT_OPEN';

/** Payload of a `model.fallback` AgentEvent. Models are `provider:model`. */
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
