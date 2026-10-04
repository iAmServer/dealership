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
  /**
   * Who turns documents into vectors: `openai` (text-embedding-3-small, 1536 dimensions)
   * or `pinecone` (multilingual-e5-large, 1024). Default: OpenAI when OPENAI_API_KEY is
   * set, otherwise Pinecone. The Pinecone index's dimension must match.
   */
  EMBEDDINGS_PROVIDER: z.preprocess(
    (value) => (typeof value === 'string' && value.trim()) || undefined,
    z.enum(['openai', 'pinecone']).optional(),
  ),
  /** Chat providers a dealership can pick (OPENAI_API_KEY above also serves chat). Each is optional. */
  ANTHROPIC_API_KEY: optional,
  GROQ_API_KEY: optional,
  GOOGLE_API_KEY: optional,
  MISTRAL_API_KEY: optional,
};

/** Dealerships' own AI keys (Stage 8.6): the API stores them, the API and worker read them. */
const aiKeyEnv = {
  /**
   * Master keys for secrets at rest (ADR-0008): `id:<32 bytes base64>`, comma-separated.
   * Without them dealerships can't save their own AI keys. Old keys stay until rotated out.
   */
  SECRETS_MASTER_KEYS: optional,
  /** The master key new secrets are sealed with; defaults to the first one. */
  SECRETS_ACTIVE_KEY_ID: optional,
  /** Whether a dealership without its own key for a provider may use the platform's. */
  ALLOW_PLATFORM_AI_KEYS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
};

/** SMS (Stage 9.1): Twilio when both are set, otherwise the mock provider (nothing is sent). */
const notificationEnv = {
  TWILIO_ACCOUNT_SID: optional,
  TWILIO_AUTH_TOKEN: optional,
  /** Email (Stage 11.6, ADF/XML leads): SMTP when set, e.g. `smtps://user:pass@smtp.example.com`. */
  SMTP_URL: optional,
  /** The sender when a dealership has no email address of its own. */
  EMAIL_FROM: z.string().default('no-reply@dealership.local'),
};

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  ...knowledgeEnv,
  ...aiKeyEnv,
  ...notificationEnv,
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
  ...aiKeyEnv,
  ...notificationEnv,
  /** The API's public base URL, e.g. `https://api.example.com`: Twilio signs inbound webhooks with it. */
  PUBLIC_API_URL: optional,
  /** Without Twilio, inbound SMS (e.g. from a test harness) must carry this in `X-Inbound-Secret`. */
  INBOUND_SMS_SECRET: optional,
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
