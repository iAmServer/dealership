import { z } from 'zod';
import { resolveFromRepoRoot } from './paths.js';

const optional = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

/** Knowledge base settings, shared by the API (uploads, deletes, search) and the worker (indexing). */
const knowledgeEnv = {
  /** Uploaded files. Relative to the repo root unless absolute. */
  FILE_STORAGE_DIR: z.string().default('.data/files').transform(resolveFromRepoRoot),
  OPENAI_API_KEY: optional,
  PINECONE_API_KEY: optional,
  PINECONE_INDEX: optional,
  PINECONE_NAMESPACE: optional,
  /** Chat providers a dealership can pick (OPENAI_API_KEY above also serves chat). Each is optional. */
  ANTHROPIC_API_KEY: optional,
  GROQ_API_KEY: optional,
  GOOGLE_API_KEY: optional,
  MISTRAL_API_KEY: optional,
};

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  ...knowledgeEnv,
  /** Pause between page loads of one crawl. */
  CRAWLER_DELAY_MS: z.coerce.number().int().min(0).default(1000),
  /**
   * Lets the crawler load private and loopback addresses. Only for local testing:
   * in production a dealership's URL must never reach internal services (SSRF).
   */
  CRAWLER_ALLOW_PRIVATE_HOSTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  ...knowledgeEnv,
  /** Signs access tokens. At least 32 characters; never shared with the frontend. */
  JWT_SECRET: z.string().min(32),
  /** Phase 10. While false, no dealership can use the Keyloop provider. */
  KEYLOOP_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/**
 * Validates environment variables against a schema and fails fast with a
 * readable list of problems. Never echoes values, since they may be secrets.
 */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined> = process.env,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
