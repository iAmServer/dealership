import { AIMessage } from '@langchain/core/messages';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { ChatResult } from '@langchain/core/outputs';
import type { AIRunOutcome, AIRunRecorder, AIRunStart } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import { withAIRun } from './run.js';

/** Keeps runs in memory, as the Prisma recorder would store them. */
function memoryRecorder() {
  const runs: (AIRunStart & { events: [string, unknown][]; outcome?: AIRunOutcome })[] = [];
  const recorder: AIRunRecorder = {
    async start(input) {
      const run = {
        ...input,
        events: [] as [string, unknown][],
        outcome: undefined as AIRunOutcome | undefined,
      };
      runs.push(run);
      return {
        id: `run-${runs.length}`,
        event: async (type, payload) => void run.events.push([type, payload]),
        finish: async (outcome) => void (run.outcome = outcome),
      };
    },
  };
  return { recorder, runs };
}

/** Answers like ChatOpenAI's non-streaming path: usage on the generated message. */
class ScriptedChatModel extends BaseChatModel {
  constructor(private readonly replies: AIMessage[]) {
    super({});
  }

  _llmType() {
    return 'scripted';
  }

  async _generate(): Promise<ChatResult> {
    const message = this.replies.shift();
    if (!message) throw new Error('No scripted reply left');
    return { generations: [{ message, text: String(message.content) }] };
  }
}

const reply = (text: string, input: number, output: number) =>
  new AIMessage({
    content: text,
    usage_metadata: { input_tokens: input, output_tokens: output, total_tokens: input + output },
  });

const start: AIRunStart = {
  dealershipId: 'dealer-a',
  conversationId: 'conv-1',
  agent: 'RECEPTION',
  model: 'gpt-4.1-mini',
  promptVersion: 'assistant.base@v1',
};

describe('withAIRun', () => {
  it('records success with latency and token usage summed over every model call', async () => {
    const { recorder, runs } = memoryRecorder();
    const model = new ScriptedChatModel([reply('Hi', 120, 8), reply('We open at 8', 150, 12)]);
    let clock = 1_000;
    const result = await withAIRun(
      recorder,
      start,
      async ({ callbacks, event }) => {
        await model.invoke('hello', { callbacks });
        await event('retrieval', { query: 'hours', matches: 2 });
        clock += 250;
        return (await model.invoke('hours?', { callbacks })).content;
      },
      () => clock,
    );
    expect(result).toBe('We open at 8');
    expect(runs[0]).toMatchObject({
      ...start,
      events: [['retrieval', { query: 'hours', matches: 2 }]],
      outcome: {
        status: 'SUCCEEDED',
        latencyMs: 250,
        usage: { promptTokens: 270, completionTokens: 20, totalTokens: 290 },
      },
    });
  });

  it('records a failure and rethrows it', async () => {
    const { recorder, runs } = memoryRecorder();
    await expect(
      withAIRun(recorder, start, async () => {
        throw new Error('model timed out');
      }),
    ).rejects.toThrow('model timed out');
    expect(runs[0]?.outcome).toMatchObject({
      status: 'FAILED',
      errorMessage: 'model timed out',
      usage: undefined,
    });
  });

  it('attributes the run to the agent and model that answered', async () => {
    const { recorder, runs } = memoryRecorder();
    await withAIRun(recorder, { ...start, agent: 'ORCHESTRATOR' }, async ({ attribute }) =>
      attribute('SALES', 'anthropic:claude-haiku-4-5'),
    );
    expect(runs[0]?.outcome).toMatchObject({
      status: 'SUCCEEDED',
      agent: 'SALES',
      model: 'anthropic:claude-haiku-4-5',
    });
  });
});
