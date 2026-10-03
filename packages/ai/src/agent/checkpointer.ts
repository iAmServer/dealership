import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';

/** Checkpoints live in their own schema, apart from Prisma's tables (no pgvector, SPEC §2). */
export const CHECKPOINT_SCHEMA = 'langgraph';

/**
 * LangGraph's Postgres checkpointer, so a conversation's graph state survives
 * restarts. Creates its tables on first use. Thread ids come from `threadIdFor`,
 * which keeps tenants apart.
 */
export async function createCheckpointer(connectionString: string): Promise<PostgresSaver> {
  const saver = PostgresSaver.fromConnString(connectionString, { schema: CHECKPOINT_SCHEMA });
  await saver.setup();
  return saver;
}
