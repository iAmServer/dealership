import { integrationCredentialContext } from '@dealership/config';
import type { SecretBox } from '@dealership/config/node';
import type { IntegrationConnection } from './generated/prisma/client.js';

/**
 * A connection's credentials, decrypted (Stage 11.1, ADR-0008). They open only for
 * the dealership, side and system they were saved for; none saved gives `{}`.
 */
export async function openIntegrationCredentials(
  box: SecretBox | null,
  row:
    | Pick<IntegrationConnection, 'dealershipId' | 'side' | 'provider' | 'ciphertext' | 'keyId'>
    | null
    | undefined,
): Promise<Record<string, string>> {
  if (!row?.ciphertext || !row.keyId || !box) return {};
  const json = await box.open(
    { ciphertext: row.ciphertext, keyId: row.keyId },
    integrationCredentialContext(row.dealershipId, row.side, row.provider),
  );
  return JSON.parse(json) as Record<string, string>;
}
