'use client';

import { MODEL_AGENTS } from '@dealership/config';
import type { AgentName, AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { choiceOf, ModelSelect, refOf } from './ModelSelect';

/** Lets each agent use its own provider and model; the rest follow the default above. */
export function AgentModelsForm({ data }: { data: AISettingsResponse }) {
  const t = useTranslations('Settings');
  const tEnums = useTranslations('Enums');
  const [refs, setRefs] = useState<Record<AgentName, string>>(
    () =>
      Object.fromEntries(
        MODEL_AGENTS.map((agent) => [agent, refOf(data.agentModels[agent])]),
      ) as Record<AgentName, string>,
  );
  const save = useApiMutation(['/ai/settings']);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({
      method: 'PATCH',
      path: '/ai/settings',
      body: {
        agentModels: Object.fromEntries(
          MODEL_AGENTS.map((agent) => [agent, choiceOf(refs[agent])]),
        ),
      },
    });
  }

  return (
    <section className={uiStyles.card} aria-labelledby="agent-models">
      <h2 id="agent-models">{t('agentModelsTitle')}</h2>
      <p className={uiStyles.muted}>{t('agentModelsHint')}</p>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        {MODEL_AGENTS.map((agent) => (
          <label key={agent} className={uiStyles.field}>
            <span>{tEnums(`AgentName.${agent}`)}</span>
            <ModelSelect
              data={data}
              label={tEnums(`AgentName.${agent}`)}
              emptyLabel={t('useDefaultModel')}
              value={refs[agent]}
              onChange={(value) => setRefs({ ...refs, [agent]: value })}
            />
          </label>
        ))}
        <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
          {t('save')}
        </button>
        {save.isSuccess && (
          <span role="status" className={uiStyles.muted}>
            {t('saved')}
          </span>
        )}
      </form>
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
