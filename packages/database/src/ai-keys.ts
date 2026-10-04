import { isAIProvider } from '@dealership/config';
import type { SecretBox } from '@dealership/config/node';
import type { AIProvider } from '@dealership/types';
import type { PrismaClient } from './generated/prisma/client.js';

/** Associated data: a sealed key only opens for the dealership and provider it was saved for (ADR-0008). */
export const aiKeyContext = (dealershipId: string, provider: string) =>
  `ai-key:${dealershipId}:${provider}`;

export interface AIKeySettings {
  /** Platform keys from the environment. */
  platform: Partial<Record<AIProvider, string>>;
  /** Whether a dealership without its own key may use the platform's. */
  allowPlatform: boolean;
  /** Null when no master key is configured: dealership keys can't be read. */
  box: SecretBox | null;
  /** A stored key that can't be decrypted (never given the key itself). */
  onUnreadable?: (provider: string) => void;
}

/**
 * The keys a run uses for one dealership (Stage 8.6): its own over the platform's,
 * the platform's only when allowed. A rejected (INVALID) or unreadable key counts
 * as none. Shared by the API (chat turns) and the worker (follow-up drafts).
 */
export async function resolveAIKeys(
  db: Pick<PrismaClient, 'dealershipAIKey'>,
  settings: AIKeySettings,
  dealershipId: string,
): Promise<Partial<Record<AIProvider, string>>> {
  const keys = settings.allowPlatform ? { ...settings.platform } : {};
  if (!settings.box) return keys;
  const rows = await db.dealershipAIKey.findMany({
    where: { dealershipId, status: { not: 'INVALID' } },
  });
  for (const row of rows) {
    if (!isAIProvider(row.provider)) continue;
    try {
      keys[row.provider] = await settings.box.open(row, aiKeyContext(dealershipId, row.provider));
    } catch {
      settings.onUnreadable?.(row.provider);
    }
  }
  return keys;
}
