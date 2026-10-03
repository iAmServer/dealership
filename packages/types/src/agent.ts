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
  /** e.g. `VEHICLE_NOT_FOUND`, `SLOT_UNAVAILABLE`. */
  errorCode?: string;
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

/** Per-dealership model settings. */
export interface AIModelSettings {
  model: string;
  /** 0–1. Low by default: answers should be consistent and grounded. */
  temperature: number;
  maxOutputTokens: number;
}
