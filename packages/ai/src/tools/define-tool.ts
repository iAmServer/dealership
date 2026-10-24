import type { ToolContext } from '@dealership/types';
import type { z } from 'zod';
import type { ToolServices } from './services.js';

/**
 * Fields that identify the tenant or conversation. They come from `ToolContext`
 * only: a tool may not declare them as input, and the executor refuses calls
 * where the model supplies them (SPEC §5, ADR-0005).
 */
export const RESERVED_ARGUMENTS = [
  'dealershipId',
  'dealership_id',
  'tenantId',
  'conversationId',
  'customerId',
  'leadId',
  'serviceRequestId',
  'customerVerified',
  'customerSaid',
  'spoken',
] as const;

export interface ToolInvocation {
  context: ToolContext;
  services: ToolServices;
  /** Aborted when the call times out. */
  signal: AbortSignal;
  /**
   * Keeps the customer or lead a tool identified or created for the rest of the
   * run (later tools read them from `context`). Only tools set these, never the model.
   */
  remember(
    update: Pick<ToolContext, 'customerId' | 'leadId' | 'serviceRequestId' | 'appliedDiscounts'>,
  ): void;
  /** Adds details to the recorded ToolCall only (`trace`), never to what the model sees. */
  trace(details: Record<string, unknown>): void;
}

export interface Tool<Input extends z.ZodObject = z.ZodObject, Output = unknown> {
  /** `^[a-zA-Z][a-zA-Z0-9_]{0,63}$`, shown to the model. */
  name: string;
  /** Shown to the model: when to use the tool, in English (ADR-0007). */
  description: string;
  /** The only part of a call the model controls. */
  input: Input;
  /** Default 10 s. */
  timeoutMs?: number;
  /** Returns language-neutral data; the agent writes the customer-facing text (SPEC §46). */
  handler(input: z.infer<Input>, invocation: ToolInvocation): Promise<Output>;
}

export class ToolDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolDefinitionError';
  }
}

/** Declares a tool, checking at startup that it can't take tenant fields as input. */
export function defineTool<Input extends z.ZodObject, Output>(
  tool: Tool<Input, Output>,
): Tool<Input, Output> {
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(tool.name))
    throw new ToolDefinitionError(`Invalid tool name "${tool.name}"`);
  const reserved = Object.keys(tool.input.shape).filter((key) =>
    (RESERVED_ARGUMENTS as readonly string[]).includes(key),
  );
  if (reserved.length)
    throw new ToolDefinitionError(
      `Tool ${tool.name} declares ${reserved.join(', ')}; tenant fields come from ToolContext`,
    );
  return tool;
}

/**
 * An expected outcome a tool reports instead of data, e.g. `VEHICLE_NOT_FOUND`.
 * The model sees the code and tells the customer; it doesn't count as a failure.
 */
export class ToolError extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message);
    this.name = 'ToolError';
  }
}

/**
 * A dependency (provider, vector store) is down. Counts toward handoff; with
 * `handoff`, hands off at once, e.g. when the dealership's system of record is down
 * and the agent must not answer from anything else (Stage 11.1).
 */
export class ToolUnavailableError extends Error {
  readonly handoff: boolean;

  constructor(message: string, options: { handoff?: boolean } = {}) {
    super(message);
    this.name = 'ToolUnavailableError';
    this.handoff = options.handoff ?? false;
  }
}
