import {
  createChatModel,
  draftFollowUp,
  resolveAgentModels,
  resolveModelSettings,
} from '@dealership/ai';
import { EnvKeyring, SecretBox, type WorkerEnv } from '@dealership/config/node';
import { resolveAIKeys, type FollowUpDeps, type PrismaClient } from '@dealership/database';
import type { AIModelSettings } from '@dealership/types';

/**
 * The follow-up agent's drafts (Stage 9.2): the dealership's FOLLOW_UP model (or its
 * default) with its own keys, as the API resolves them. Without a usable model the
 * approved template is sent unchanged.
 */
export function createFollowUpDrafter(
  prisma: PrismaClient,
  env: WorkerEnv,
): NonNullable<FollowUpDeps['draft']> {
  const keySettings = {
    platform: {
      openai: env.OPENAI_API_KEY,
      anthropic: env.ANTHROPIC_API_KEY,
      groq: env.GROQ_API_KEY,
      google: env.GOOGLE_API_KEY,
      mistral: env.MISTRAL_API_KEY,
    },
    allowPlatform: env.ALLOW_PLATFORM_AI_KEYS,
    box: env.SECRETS_MASTER_KEYS
      ? new SecretBox(new EnvKeyring(env.SECRETS_MASTER_KEYS, env.SECRETS_ACTIVE_KEY_ID))
      : null,
  };
  return async (dealershipId, request) => {
    try {
      const keys = await resolveAIKeys(prisma, keySettings, dealershipId);
      const row = await prisma.aISettings.findUnique({ where: { dealershipId } });
      const defaults = resolveModelSettings(row as Partial<AIModelSettings> | null);
      const settings = resolveAgentModels(defaults, row?.agentModels, (p) => !!keys[p]).FOLLOW_UP;
      const { text } = await draftFollowUp(createChatModel(settings, keys), request);
      return text;
    } catch {
      return request.template;
    }
  };
}
