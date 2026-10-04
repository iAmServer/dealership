import { createVectorStoreFactory } from '@dealership/ai';
import { parseEnv, workerEnvSchema } from '@dealership/config/node';
import { createPrismaClient } from '@dealership/database';
import { LocalFileStorage } from '@dealership/integrations';
import { join } from 'node:path';
import { seedDemoKnowledge } from './knowledge/seed-demo.js';

/** `pnpm knowledge:seed`: indexes the demo dealerships' knowledge documents. */
async function main(): Promise<void> {
  const env = parseEnv(workerEnvSchema);
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    const result = await seedDemoKnowledge({
      prisma,
      storage: new LocalFileStorage(env.FILE_STORAGE_DIR),
      vectorStores: createVectorStoreFactory({
        openAiApiKey: env.OPENAI_API_KEY,
        pineconeApiKey: env.PINECONE_API_KEY,
        pineconeIndex: env.PINECONE_INDEX,
        pineconeNamespace: env.PINECONE_NAMESPACE,
        embeddingsProvider: env.EMBEDDINGS_PROVIDER,
        localDirectory: join(env.FILE_STORAGE_DIR, '_vectors'),
      }),
    });
    console.log(
      `[knowledge:seed] indexed ${result.indexed} document(s), ${result.unchanged} unchanged`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('[knowledge:seed] failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
