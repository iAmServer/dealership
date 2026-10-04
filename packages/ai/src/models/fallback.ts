import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from '@langchain/core/language_models/chat_models';
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base';
import type { AIMessage, AIMessageChunk, BaseMessage } from '@langchain/core/messages';
import type { ChatResult } from '@langchain/core/outputs';
import type { Runnable } from '@langchain/core/runnables';
import type { AgentName, ModelFallback, ModelFallbackReason } from '@dealership/types';
import { AINotConfiguredError } from './chat-model.js';

type ChatRunnable = Runnable<BaseLanguageModelInput, AIMessage | AIMessageChunk>;

const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function statusOf(error: Record<string, unknown>): number | undefined {
  for (const value of [
    error.status,
    error.statusCode,
    (error.response as { status?: unknown } | undefined)?.status,
  ])
    if (typeof value === 'number') return value;
  // Some SDKs only put it in the message, e.g. "[429 Too Many Requests]".
  const match = typeof error.message === 'string' && error.message.match(/\[(\d{3})[ \]]/);
  return match ? Number(match[1]) : undefined;
}

/**
 * Whether a failed call should go to the backup model, and why (Stage 8.5).
 * Outages, rate limits, timeouts, connection errors and a missing key do; a 4xx
 * validation error or a model's own refusal doesn't (`undefined`).
 */
export function fallbackReason(error: unknown): ModelFallbackReason | undefined {
  if (error instanceof AINotConfiguredError) return 'MISSING_KEY';
  if (!error || typeof error !== 'object') return undefined;
  const e = error as Record<string, unknown>;
  const status = statusOf(e);
  if (status === 429) return 'RATE_LIMITED';
  if (status === 408 || status === 504) return 'TIMEOUT';
  if (status !== undefined && status >= 500) return 'PROVIDER_ERROR';
  if (status !== undefined) return undefined;
  const name = String(e.name ?? '');
  const message = String(e.message ?? '');
  if (/timeout/i.test(name) || /timed? ?out/i.test(message)) return 'TIMEOUT';
  const code = String(e.code ?? (e.cause as { code?: unknown } | undefined)?.code ?? '');
  if (CONNECTION_CODES.has(code) || /connection/i.test(name) || message === 'fetch failed')
    return 'CONNECTION';
  return undefined;
}

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the breaker. */
  threshold?: number;
  /** How long calls go straight to the backup before the primary is tried again. */
  cooldownMs?: number;
  now?: () => number;
}

/**
 * Per dealership and provider (the caller's key). After `threshold` consecutive
 * failures it opens for `cooldownMs`; the next call then tries the primary again,
 * and one more failure reopens it straight away. In memory, per API process.
 */
export class ModelCircuitBreaker {
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly state = new Map<string, { failures: number; openUntil?: number }>();

  constructor({ threshold = 3, cooldownMs = 60_000, now = Date.now }: CircuitBreakerOptions = {}) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
    this.now = now;
  }

  isOpen(key: string): boolean {
    const openUntil = this.state.get(key)?.openUntil;
    return openUntil !== undefined && this.now() < openUntil;
  }

  recordFailure(key: string): void {
    const failures = (this.state.get(key)?.failures ?? 0) + 1;
    this.state.set(key, {
      failures,
      ...(failures >= this.threshold && { openUntil: this.now() + this.cooldownMs }),
    });
  }

  recordSuccess(key: string): void {
    this.state.delete(key);
  }
}

export interface FallbackModelOptions {
  agent: AgentName;
  /** The chosen model, or the reason it can't be built (no key). */
  primary: ChatRunnable | AINotConfiguredError;
  backup: ChatRunnable;
  /** `provider:model` of each, for the event. */
  primaryRef: string;
  backupRef: string;
  breaker: ModelCircuitBreaker;
  /** Usually `dealershipId:provider`. */
  breakerKey: string;
  onFallback?: (fallback: ModelFallback) => Promise<void> | void;
}

/**
 * A chat model that answers with the primary and switches to the backup when the
 * primary's provider is unavailable (Stage 8.5). Tool binding applies to both.
 * Inner calls run without the caller's callbacks, so token usage is counted once.
 */
export class FallbackChatModel extends BaseChatModel {
  constructor(private readonly options: FallbackModelOptions) {
    super({});
  }

  _llmType(): string {
    return 'fallback';
  }

  override bindTools(
    tools: BindToolsInput[],
    kwargs?: Partial<BaseChatModelCallOptions>,
  ): FallbackChatModel {
    const { primary, backup } = this.options;
    const bind = (model: ChatRunnable) =>
      (model as BaseChatModel).bindTools!(tools, kwargs) as ChatRunnable;
    return new FallbackChatModel({
      ...this.options,
      primary: primary instanceof AINotConfiguredError ? primary : bind(primary),
      backup: bind(backup),
    });
  }

  async _generate(
    messages: BaseMessage[],
    options: this['ParsedCallOptions'],
  ): Promise<ChatResult> {
    const { primary, breaker, breakerKey } = this.options;
    const call = { signal: options.signal };
    let reason: ModelFallbackReason;
    if (primary instanceof AINotConfiguredError) reason = 'MISSING_KEY';
    else if (breaker.isOpen(breakerKey)) reason = 'CIRCUIT_OPEN';
    else {
      try {
        const message = await primary.invoke(messages, call);
        breaker.recordSuccess(breakerKey);
        return result(message);
      } catch (error) {
        const why = fallbackReason(error);
        if (!why) throw error;
        breaker.recordFailure(breakerKey);
        reason = why;
      }
    }
    const { agent, primaryRef, backupRef, onFallback } = this.options;
    await onFallback?.({ agent, reason, from: primaryRef, to: backupRef });
    return result(await this.options.backup.invoke(messages, call));
  }
}

const result = (message: AIMessage | AIMessageChunk): ChatResult => ({
  generations: [{ message, text: typeof message.content === 'string' ? message.content : '' }],
});
