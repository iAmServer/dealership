import type { ToolDefinition } from '@langchain/core/language_models/base';
import { redactSecrets } from '@dealership/config';
import type { ToolCallRecorder, ToolContext, ToolFailureCode, ToolResult } from '@dealership/types';
import { z } from 'zod';
import { RESERVED_ARGUMENTS, ToolError, ToolUnavailableError, type Tool } from './define-tool.js';
import type { ToolServices } from './services.js';

const DEFAULT_TIMEOUT_MS = 10_000;

/** Handoff rule input (SPEC §27): this many failures in a row, or in total, means a person should step in. */
export const CONSECUTIVE_FAILURES_FOR_HANDOFF = 2;
export const TOTAL_FAILURES_FOR_HANDOFF = 3;

const FAILURE_CODES = new Set<string>([
  'UNKNOWN_TOOL',
  'INVALID_INPUT',
  'FORBIDDEN_ARGUMENT',
  'TIMEOUT',
  'UNAVAILABLE',
  'INTERNAL',
] satisfies ToolFailureCode[]);

class ToolTimeoutError extends Error {}

/** What the model sees, plus the real error for the ToolCall record only. */
interface Outcome {
  result: ToolResult;
  internalError?: string;
  /** A person must take over now (an unavailable system of record). */
  handoff?: boolean;
  /** Set by the tool with `invocation.trace`, for the ToolCall record only. */
  trace?: Record<string, unknown>;
}

const failure = (
  tool: string,
  errorCode: ToolFailureCode,
  issues?: ToolResult['issues'],
): Outcome => ({
  result: issues ? { tool, ok: false, errorCode, issues } : { tool, ok: false, errorCode },
});

/** Raw arguments from the model, as an object (some providers send a JSON string). */
function argumentsObject(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw === 'string') {
    try {
      return argumentsObject(JSON.parse(raw));
    } catch {
      return undefined;
    }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : undefined;
}

export interface ToolExecutorOptions {
  services: ToolServices;
  recorder?: ToolCallRecorder;
  /** Unexpected errors go here (with the full message); the model only sees a code. */
  onError?: (tool: string, error: unknown) => void;
  /** Turns a dependency's own error (e.g. its provider is down) into UNAVAILABLE. */
  mapError?: (error: unknown) => ToolUnavailableError | undefined;
}

/**
 * One run's tool calls for one conversation. Keeps the failure counters that
 * feed the handoff rules; create it with `executor.session(context)`.
 */
export class ToolSession {
  failures = 0;
  consecutiveFailures = 0;
  handoff = false;

  constructor(
    private readonly executor: ToolExecutor,
    readonly context: ToolContext,
  ) {}

  /** The tool definitions to bind to the model. */
  get definitions(): ToolDefinition[] {
    return this.executor.definitions();
  }

  /** Definitions of only the tools one agent may use. */
  definitionsFor(allowed: ReadonlySet<string>): ToolDefinition[] {
    return this.executor.definitions().filter((tool) => allowed.has(tool.function.name));
  }

  /** Repeated tool failures, or one that needs a person now: hand off (SPEC §27). */
  get needsHuman(): boolean {
    return (
      this.handoff ||
      this.consecutiveFailures >= CONSECUTIVE_FAILURES_FOR_HANDOFF ||
      this.failures >= TOTAL_FAILURES_FOR_HANDOFF
    );
  }

  /** With `allowed`, a tool not bound for this agent is refused as UNKNOWN_TOOL. */
  async call(
    name: string,
    rawArguments: unknown,
    allowed?: ReadonlySet<string>,
  ): Promise<ToolResult> {
    const { result, handoff } = await this.executor.executeOutcome(
      name,
      rawArguments,
      this.context,
      allowed,
    );
    this.handoff ||= !!handoff;
    // Business outcomes (a ToolError like VEHICLE_NOT_FOUND) are answers, not failures.
    const failed = !result.ok && isFailureCode(result.errorCode);
    this.failures += failed ? 1 : 0;
    this.consecutiveFailures = failed ? this.consecutiveFailures + 1 : 0;
    return result;
  }
}

export const isFailureCode = (code: string | undefined): boolean =>
  !!code && FAILURE_CODES.has(code);

/**
 * Runs tools for the agents (SPEC §18–19): validates the model's arguments before
 * anything reaches a service, injects the tenant from `ToolContext`, applies a
 * timeout, normalizes errors to codes, and records a ToolCall per call.
 */
export class ToolExecutor {
  private readonly tools = new Map<string, Tool>();

  constructor(
    tools: readonly Tool[],
    private readonly options: ToolExecutorOptions,
  ) {
    for (const tool of tools) {
      if (this.tools.has(tool.name)) throw new Error(`Duplicate tool ${tool.name}`);
      this.tools.set(tool.name, tool);
    }
  }

  session(context: ToolContext): ToolSession {
    return new ToolSession(this, context);
  }

  /** What the model sees: name, description and the input schema only, never the context. */
  definitions(): ToolDefinition[] {
    return [...this.tools.values()].map((tool) => {
      const { $schema: _ignored, ...parameters } = z.toJSONSchema(tool.input.strict(), {
        // What the model sends, before transforms such as phone normalization.
        io: 'input',
      }) as Record<string, unknown>;
      return {
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters },
      };
    });
  }

  async execute(
    name: string,
    rawArguments: unknown,
    context: ToolContext,
    allowed?: ReadonlySet<string>,
  ): Promise<ToolResult> {
    return (await this.executeOutcome(name, rawArguments, context, allowed)).result;
  }

  /** As `execute`, plus whether a person must take over now (for the session). */
  async executeOutcome(
    name: string,
    rawArguments: unknown,
    context: ToolContext,
    allowed?: ReadonlySet<string>,
  ): Promise<{ result: ToolResult; handoff?: boolean }> {
    const started = Date.now();
    const args = argumentsObject(rawArguments);
    const outcome =
      allowed && !allowed.has(name)
        ? failure(name, 'UNKNOWN_TOOL')
        : await this.run(name, args, context);
    await this.record(context, name, args ?? rawArguments, outcome, Date.now() - started);
    return { result: outcome.result, handoff: outcome.handoff };
  }

  private async run(
    name: string,
    args: Record<string, unknown> | undefined,
    context: ToolContext,
  ): Promise<Outcome> {
    const tool = this.tools.get(name);
    if (!tool) return failure(name, 'UNKNOWN_TOOL');
    if (!args)
      return failure(name, 'INVALID_INPUT', [{ path: '', message: 'Arguments must be an object' }]);
    const forbidden = Object.keys(args).filter((key) =>
      (RESERVED_ARGUMENTS as readonly string[]).includes(key),
    );
    if (forbidden.length)
      return failure(
        name,
        'FORBIDDEN_ARGUMENT',
        forbidden.map((path) => ({ path, message: 'Set by the system; do not pass it' })),
      );
    const parsed = tool.input.strict().safeParse(args);
    if (!parsed.success)
      return failure(
        name,
        'INVALID_INPUT',
        parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
    return this.invoke(tool, parsed.data, context);
  }

  private async invoke(
    tool: Tool,
    input: Record<string, unknown>,
    context: ToolContext,
  ): Promise<Outcome> {
    const controller = new AbortController();
    let trace: Record<string, unknown> | undefined;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        // Settle as a timeout first: a handler may resolve as soon as it sees the abort.
        reject(new ToolTimeoutError());
        controller.abort();
      }, tool.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    });
    try {
      const data = await Promise.race([
        tool.handler(input, {
          context,
          services: this.options.services,
          signal: controller.signal,
          // The session's own context object, so the update lasts for the rest of the run.
          remember: ({ customerId, leadId, serviceRequestId, appliedDiscounts }) =>
            Object.assign(
              context,
              customerId && { customerId },
              leadId && { leadId },
              serviceRequestId && { serviceRequestId },
              appliedDiscounts && { appliedDiscounts },
            ),
          trace: (details) => {
            trace = { ...trace, ...details };
          },
        }),
        timeout,
      ]);
      return { result: { tool: tool.name, ok: true, data }, trace };
    } catch (error) {
      if (error instanceof ToolError)
        return { result: { tool: tool.name, ok: false, errorCode: error.code }, trace };
      if (error instanceof ToolTimeoutError) return failure(tool.name, 'TIMEOUT');
      this.options.onError?.(tool.name, error);
      const unavailable =
        error instanceof ToolUnavailableError ? error : this.options.mapError?.(error);
      return {
        ...failure(tool.name, unavailable ? 'UNAVAILABLE' : 'INTERNAL'),
        internalError: error instanceof Error ? error.message : String(error),
        handoff: unavailable?.handoff,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private async record(
    context: ToolContext,
    tool: string,
    args: unknown,
    { result, internalError, trace }: Outcome,
    durationMs: number,
  ): Promise<void> {
    if (!this.options.recorder || !context.aiRunId) return;
    await this.options.recorder.record({
      dealershipId: context.dealershipId,
      aiRunId: context.aiRunId,
      tool,
      arguments: redactSecrets(args),
      result: result.ok ? redactSecrets(result.data) : undefined,
      status: result.ok ? 'SUCCEEDED' : 'FAILED',
      durationMs,
      errorMessage: result.ok ? undefined : (internalError ?? result.errorCode),
      ...(trace && { trace: redactSecrets(trace) }),
    });
  }
}
