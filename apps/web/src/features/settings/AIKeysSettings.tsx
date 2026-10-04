'use client';

import type { AIKeysResponse, AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { AIKeyRow } from './AIKeyRow';

/** The dealership's own provider keys (Stage 8.6): used instead of the platform's, billed to it. */
export function AIKeysSettings({ data }: { data: AISettingsResponse }) {
  const t = useTranslations('Settings');
  const query = useApiQuery<AIKeysResponse>('/ai/keys');
  return (
    <section className={uiStyles.card} aria-labelledby="ai-keys">
      <h2 id="ai-keys">{t('keysTitle')}</h2>
      <p className={uiStyles.muted}>{t('keysHint')}</p>
      <QueryState query={query}>
        {({ keys, canStoreKeys, platformKeysAllowed }) =>
          canStoreKeys ? (
            <>
              {!platformKeysAllowed && (
                <p className={`${uiStyles.muted} ${uiStyles.small}`}>{t('platformKeysOff')}</p>
              )}
              {data.providers.map((provider) => (
                <AIKeyRow
                  key={provider.id}
                  provider={provider}
                  stored={keys.find((key) => key.provider === provider.id)}
                />
              ))}
            </>
          ) : (
            <p className={uiStyles.muted}>{t('keysUnavailable')}</p>
          )
        }
      </QueryState>
    </section>
  );
}
