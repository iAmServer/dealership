import { END, START, StateGraph } from '@langchain/langgraph';
import type { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCheckpointer } from './checkpointer.js';
import { DealershipAgentState, threadIdFor } from './state.js';

const runId = randomUUID().slice(0, 8);
let saver: PostgresSaver;

/** Echoes the latest message, so each turn appends one assistant message. */
const graph = () =>
  new StateGraph(DealershipAgentState)
    .addNode('echo', (state) => ({
      messages: [
        {
          role: 'assistant' as const,
          content: `echo: ${state.messages.at(-1)?.content}`,
          createdAt: new Date().toISOString(),
        },
      ],
    }))
    .addEdge(START, 'echo')
    .addEdge('echo', END)
    .compile({ checkpointer: saver });

const turn = (content: string) => ({
  messages: [{ role: 'user' as const, content, createdAt: new Date().toISOString() }],
});

beforeAll(async () => {
  saver = await createCheckpointer(process.env.DATABASE_URL!);
});

afterAll(async () => {
  for (const dealer of ['a', 'b'])
    await saver?.deleteThread(threadIdFor(`dealer-${dealer}-${runId}`, 'conv-1'));
  await saver?.end();
});

describe('Postgres checkpointer (integration — needs PostgreSQL)', () => {
  it('keeps a conversation across separate graph runs, per dealership thread', async () => {
    const a = { configurable: { thread_id: threadIdFor(`dealer-a-${runId}`, 'conv-1') } };
    const b = { configurable: { thread_id: threadIdFor(`dealer-b-${runId}`, 'conv-1') } };
    const start = { conversationId: 'conv-1', channel: 'WEB_CHAT' as const };

    await graph().invoke({ ...start, dealershipId: `dealer-a-${runId}`, ...turn('Bonjour') }, a);
    // A new compiled graph (as after a restart) resumes from the stored checkpoint.
    const resumed = await graph().invoke(turn('Avez-vous des Rogue?'), a);
    expect(resumed.messages.map((m) => m.content)).toEqual([
      'Bonjour',
      'echo: Bonjour',
      'Avez-vous des Rogue?',
      'echo: Avez-vous des Rogue?',
    ]);
    expect(resumed.dealershipId).toBe(`dealer-a-${runId}`);

    // Same conversation id at another dealership: a separate thread, nothing shared.
    const other = await graph().invoke(
      { ...start, dealershipId: `dealer-b-${runId}`, ...turn('Hi') },
      b,
    );
    expect(other.messages.map((m) => m.content)).toEqual(['Hi', 'echo: Hi']);
  });
});
