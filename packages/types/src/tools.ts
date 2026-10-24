import type { Locale } from './locale.js';

/**
 * Who a tool call is for. Set by the runtime from the authenticated conversation,
 * never by the LLM: it is not part of any tool's input schema (SPEC §5, ADR-0005).
 */
export interface ToolContext {
  dealershipId: string;
  conversationId?: string;
  customerId?: string;
  /** The lead created or updated in this conversation, when there is one. */
  leadId?: string;
  /** The service request created in this conversation, when there is one. */
  serviceRequestId?: string;
  /**
   * True only when the channel proved who the customer is (e.g. a signed-in
   * customer). Web chat never does: identifying someone by the email they type
   * doesn't. Tools that read a customer's records require it.
   */
  customerVerified?: boolean;
  /** Discounts approved by applyDiscount in this conversation, per vehicle id (total CAD). */
  appliedDiscounts?: Record<string, number>;
  locale: Locale;
  /** The AIRun the call belongs to; calls are recorded against it. */
  aiRunId?: string;
  /**
   * The customer's message this turn, verbatim, set by the runtime: what a consent
   * is checked against, never the model's account of it (Stage 5.3).
   */
  customerSaid?: string;
  /** This turn was spoken on a voice call. */
  spoken?: boolean;
}

/** Failures produced by the tool executor itself, not by a tool's business outcome. */
export type ToolFailureCode =
  'UNKNOWN_TOOL' | 'INVALID_INPUT' | 'FORBIDDEN_ARGUMENT' | 'TIMEOUT' | 'UNAVAILABLE' | 'INTERNAL';

export interface ToolCallRecord {
  dealershipId: string;
  aiRunId: string;
  tool: string;
  arguments: unknown;
  result?: unknown;
  status: 'SUCCEEDED' | 'FAILED';
  durationMs: number;
  errorMessage?: string;
  /** What the tool used that the model is not shown, e.g. the chunks a search returned (Stage 13.1). */
  trace?: unknown;
}

/** Port for recording ToolCalls (SPEC §31); `@dealership/database` implements it with Prisma. */
export interface ToolCallRecorder {
  record(call: ToolCallRecord): Promise<void>;
}
