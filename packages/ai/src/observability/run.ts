import type { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { AIRunRecorder, AIRunStart } from '@dealership/types';
import { TokenUsageCollector } from './usage.js';

export interface RunContext {
  runId: string;
  /** Pass to every model/graph call so token usage is counted: `{ callbacks }`. */
  callbacks: BaseCallbackHandler[];
  /** Records an AgentEvent (payload redacted by the recorder). */
  event(type: string, payload?: unknown): Promise<void>;
}

/**
 * Runs `work` as one recorded AIRun (SPEC §31): status, latency and token usage
 * are stored whether it succeeds or fails. Errors are recorded and rethrown.
 */
export async function withAIRun<T>(
  recorder: AIRunRecorder,
  run: AIRunStart,
  work: (context: RunContext) => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const handle = await recorder.start(run);
  const usage = new TokenUsageCollector();
  const started = now();
  const outcome = (status: 'SUCCEEDED' | 'FAILED', errorMessage?: string) => ({
    status,
    latencyMs: now() - started,
    usage: usage.calls ? usage.usage : undefined,
    errorMessage,
  });
  try {
    const result = await work({
      runId: handle.id,
      callbacks: [usage],
      event: (type, payload) => handle.event(type, payload),
    });
    await handle.finish(outcome('SUCCEEDED'));
    return result;
  } catch (error) {
    await handle.finish(outcome('FAILED', error instanceof Error ? error.message : String(error)));
    throw error;
  }
}
