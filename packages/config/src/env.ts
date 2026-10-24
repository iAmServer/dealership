import type { AgentName, ResolvedAIModels } from '@dealership/types';
import { z } from 'zod';
import { AI_MODEL_IDS, DEFAULT_AI_SETTINGS, MODEL_AGENTS } from './ai.js';
import { resolveFromRepoRoot } from './paths.js';

const optional = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

/** An empty value counts as unset, so a default applies. */
const blank = (value: unknown) => (typeof value === 'string' && value.trim()) || undefined;
const optionalModel = z.preprocess(blank, z.enum(AI_MODEL_IDS).optional());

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
};

/**
 * The assistant's models (ADR-0010): Groq is the only chat provider, and the
 * platform sets the models for every dealership. Shared by the API (chat, voice)
 * and the worker (follow-up drafts).
 */
const aiEnv = {
  /** Without it the assistant can't answer and conversations go to staff. Also serves voice calls. */
  GROQ_API_KEY: optional,
  /** Every agent's model in `single` mode; in `multi` mode, the model of agents without their own. */
  AI_MODEL: z.preprocess(blank, z.enum(AI_MODEL_IDS).default(DEFAULT_AI_SETTINGS.model)),
  /** `single`: AI_MODEL for every agent. `multi`: each agent's AI_MODEL_<AGENT> when set. */
  AI_MODEL_MODE: z.preprocess(blank, z.enum(['single', 'multi']).default('single')),
  AI_MODEL_ORCHESTRATOR: optionalModel,
  AI_MODEL_SALES: optionalModel,
  AI_MODEL_SERVICE: optionalModel,
  AI_MODEL_RECEPTION: optionalModel,
  AI_MODEL_FOLLOW_UP: optionalModel,
  /** The voice agent's model (Stage 12.2), in either mode; default AI_MODEL. */
  AI_MODEL_VOICE: optionalModel,
  /** Answers when the chosen model is rate-limited, down or times out (Stage 8.5). */
  AI_BACKUP_MODEL: optionalModel,
  AI_TEMPERATURE: z.preprocess(
    blank,
    z.coerce.number().min(0).max(1).default(DEFAULT_AI_SETTINGS.temperature),
  ),
  AI_MAX_OUTPUT_TOKENS: z.preprocess(
    blank,
    z.coerce.number().int().min(50).max(4000).default(DEFAULT_AI_SETTINGS.maxOutputTokens),
  ),
};

/** Secrets at rest (ADR-0008): integration credentials are sealed with these. */
const secretsEnv = {
  /**
   * Master keys: `id:<32 bytes base64>`, comma-separated. Without them integration
   * credentials can't be saved. Old keys stay until rotated out.
   */
  SECRETS_MASTER_KEYS: optional,
  /** The master key new secrets are sealed with; defaults to the first one. */
  SECRETS_ACTIVE_KEY_ID: optional,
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

/**
 * Voice calls over LiveKit (Stage 12.2, ADR-0011). LiveKit Cloud or a self-hosted server: only these
 * change. Calls are offered when all three LiveKit values, VOICE_AGENT_SECRET and GROQ_API_KEY are set.
 */
const livekitEnv = {
  /** `wss://<project>.livekit.cloud`, or `ws://localhost:7880` for `livekit-server --dev`. */
  LIVEKIT_URL: z.preprocess(blank, z.url({ protocol: /^(wss?|https?)$/ }).optional()),
  LIVEKIT_API_KEY: optional,
  LIVEKIT_API_SECRET: optional,
  /** Shared by the API and the voice agent: the agent's internal calls carry it. At least 32 characters. */
  VOICE_AGENT_SECRET: z.preprocess(blank, z.string().min(32).optional()),
};

/** The voice agent (`apps/voice-agent`): LiveKit and Groq are required, the API runs its tools. */
export const voiceAgentEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LIVEKIT_URL: z.url({ protocol: /^(wss?|https?)$/ }),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  VOICE_AGENT_SECRET: z.string().min(32),
  GROQ_API_KEY: z.string().min(1),
  AI_MODEL: aiEnv.AI_MODEL,
  AI_MODEL_VOICE: aiEnv.AI_MODEL_VOICE,
  AI_TEMPERATURE: aiEnv.AI_TEMPERATURE,
  /** The API the agent calls for tools and transcripts. */
  API_URL: z.preprocess(blank, z.url().default('http://localhost:3001')),
  /** Orpheus voice (canopylabs/orpheus-v1-english). */
  VOICE_TTS_VOICE: z.preprocess(blank, z.string().default('hannah')),
});

export type VoiceAgentEnv = z.infer<typeof voiceAgentEnvSchema>;

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  ...knowledgeEnv,
  ...aiEnv,
  ...secretsEnv,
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
  ...aiEnv,
  ...secretsEnv,
  ...notificationEnv,
  ...livekitEnv,
  /** The API's public base URL, e.g. `https://api.example.com`: Twilio signs inbound webhooks with it. */
  PUBLIC_API_URL: optional,
  /** Without Twilio, inbound SMS (e.g. from a test harness) must carry this in `X-Inbound-Secret`. */
  INBOUND_SMS_SECRET: optional,
  /** Signs access tokens. At least 32 characters; never shared with the frontend. */
  JWT_SECRET: z.string().min(32),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export type AIEnv = Pick<ApiEnv, keyof typeof aiEnv>;

export type LiveKitEnv = Pick<ApiEnv, keyof typeof livekitEnv>;

/** LiveKit and the agent's secret are all set (the Groq key is checked separately). */
export const livekitConfigured = (env: LiveKitEnv): boolean =>
  Boolean(
    env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.VOICE_AGENT_SECRET,
  );

/** What runs the assistant: the Groq key (none: AI replies are unavailable) and the models. */
export interface AIConfig {
  apiKey?: string;
  models: ResolvedAIModels;
  /** The voice agent's model (AI_MODEL_VOICE, else AI_MODEL), recorded on call runs. */
  voiceModel?: string;
}

/**
 * The models every dealership's assistant uses. In `single` mode every agent runs
 * AI_MODEL; in `multi` mode an agent with its own AI_MODEL_<AGENT> runs that one.
 * Creativity and reply length are the same for all, and the backup too.
 */
export function aiConfigFromEnv(env: AIEnv): AIConfig {
  const settings = (model: string) => ({
    model,
    temperature: env.AI_TEMPERATURE,
    maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
  });
  const agentModel = (agent: AgentName) =>
    (env.AI_MODEL_MODE === 'multi' && env[`AI_MODEL_${agent}`]) || env.AI_MODEL;
  return {
    apiKey: env.GROQ_API_KEY,
    models: {
      agents: Object.fromEntries(
        MODEL_AGENTS.map((agent) => [agent, settings(agentModel(agent))]),
      ) as ResolvedAIModels['agents'],
      backup: env.AI_BACKUP_MODEL ? settings(env.AI_BACKUP_MODEL) : null,
    },
    voiceModel: env.AI_MODEL_VOICE ?? env.AI_MODEL,
  };
}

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
