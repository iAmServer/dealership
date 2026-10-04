import type { AgentName, AIProvider } from './agent.js';

/** One dealership's activity on one local day (SPEC §32). */
export interface DailyMetrics {
  /** `YYYY-MM-DD` in the dealership's time zone. */
  date: string;
  conversations: number;
  handoffs: number;
  aiRuns: number;
  failedRuns: number;
  totalTokens: number;
  avgLatencyMs?: number;
  guardrailBlocks: number;
  /** Model calls answered by the backup provider (Stage 8.5). */
  modelFallbacks: number;
  leadsCreated: number;
  leadsByAssistant: number;
  appointments: number;
}

/** Dashboard home and AI Activity totals. */
export interface AnalyticsOverview {
  /** Right now. */
  current: {
    activeConversations: number;
    pendingHandoffs: number;
    humanConversations: number;
    newLeads: number;
    upcomingAppointments: number;
  };
  /** Sums over `days` (today included), and the per-day rows, oldest first. */
  period: Omit<DailyMetrics, 'date'> & { days: number };
  daily: DailyMetrics[];
  /** Tokens per provider over the period, for billing (Stage 8.6). */
  usageByProvider: ProviderUsage[];
}

export interface ProviderUsage {
  provider: AIProvider;
  runs: number;
  totalTokens: number;
  /** The dealership has its own key for this provider now, so usage is billed to it. */
  dealershipKey: boolean;
}

export type AIRunStatus = 'RUNNING' | 'SUCCEEDED' | 'FAILED';

/** A run as AI Activity lists it. */
export interface AIRunListItem {
  id: string;
  agent: AgentName;
  model: string;
  promptVersion?: string;
  status: AIRunStatus;
  conversationId?: string;
  startedAt: string;
  latencyMs?: number;
  totalTokens?: number;
  toolCallCount: number;
  errorMessage?: string;
}

export interface AIRunDetail extends AIRunListItem {
  promptTokens?: number;
  completionTokens?: number;
  events: { id: string; type: string; payload?: unknown; createdAt: string }[];
  toolCalls: {
    id: string;
    tool: string;
    status: 'SUCCEEDED' | 'FAILED';
    durationMs: number;
    arguments: unknown;
    result?: unknown;
    errorMessage?: string;
    createdAt: string;
  }[];
}
