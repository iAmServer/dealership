'use client';

import { AI_PROVIDERS, MODEL_AGENTS } from '@dealership/config';
import type { AgentModelOverride, AgentName, AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';

const DEFAULT = '';
const refOf = (override?: AgentModelOverride) =>
  override ? `${override.provider}:${override.model}` : DEFAULT;

function overrideOf(ref: string): AgentModelOverride | null {
  if (ref === DEFAULT) return null;
  const [provider, ...model] = ref.split(':');
  return { provider, model: model.join(':') } as AgentModelOverride;
}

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
  const configured = new Set(data.providers.filter((p) => p.configured).map((p) => p.id));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({
      method: 'PATCH',
      path: '/ai/settings',
      body: {
        agentModels: Object.fromEntries(
          MODEL_AGENTS.map((agent) => [agent, overrideOf(refs[agent])]),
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
            <select
              value={refs[agent]}
              onChange={(event) => setRefs({ ...refs, [agent]: event.target.value })}
            >
              <option value={DEFAULT}>{t('useDefaultModel')}</option>
              {AI_PROVIDERS.map((provider) => (
                <optgroup key={provider.id} label={provider.label}>
                  {data.models
                    .filter((model) => model.provider === provider.id)
                    .map((model) => (
                      <option
                        key={model.id}
                        value={refOf({ provider: provider.id, model: model.id })}
                        disabled={!configured.has(provider.id)}
                      >
                        {t('modelOption', { label: model.label, tier: t(`tier.${model.tier}`) })}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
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
