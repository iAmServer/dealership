import { createChatModel, draftFollowUp } from '@dealership/ai';
import { aiConfigFromEnv, type WorkerEnv } from '@dealership/config/node';
import type { FollowUpDeps } from '@dealership/database';

/**
 * The follow-up agent's drafts (Stage 9.2): the platform's FOLLOW_UP model (ADR-0010),
 * the same for every dealership. Without a usable model the approved template is
 * sent unchanged.
 */
export function createFollowUpDrafter(env: WorkerEnv): NonNullable<FollowUpDeps['draft']> {
  const { apiKey, models } = aiConfigFromEnv(env);
  return async (_dealershipId, request) => {
    try {
      const { text } = await draftFollowUp(
        createChatModel(models.agents.FOLLOW_UP, apiKey),
        request,
      );
      return text;
    } catch {
      return request.template;
    }
  };
}
