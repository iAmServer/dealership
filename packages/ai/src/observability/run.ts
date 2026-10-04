import type { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { AgentName, AIRunRecorder, AIRunStart } from '@dealership/types';
import { TokenUsageCollector } from './usage.js';

export interface RunContext {
  runId: string;
  /** Pass to every model/graph call so token usage is counted: `{ callbacks }`. */
  callbacks: BaseCallbackHandler[];
  /** Records an AgentEvent (payload redacted by the recorder). */
  event(type: string, payload?: unknown): Promise<void>;
  /** Credits the run to the agent that answered, and the model it used (model per agent). */
  attribute(agent: AgentName, model: string): void;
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
  let attribution: { agent?: AgentName; model?: string } = {};
  const outcome = (status: 'SUCCEEDED' | 'FAILED', errorMessage?: string) => ({
    ...attribution,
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
      attribute: (agent, model) => {
        attribution = { agent, model };
      },
    });
    await handle.finish(outcome('SUCCEEDED'));
    return result;
  } catch (error) {
    await handle.finish(outcome('FAILED', error instanceof Error ? error.message : String(error)));
    throw error;
  }
}
