'use client';

import type { AIModelOption, AIProvider, AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';

const modelsOf = (models: AIModelOption[], provider: AIProvider) =>
  models.filter((model) => model.provider === provider);

/** Which LLM the dealership's assistant uses. Providers without a platform key can't be picked. */
export function AISettingsForm({ data }: { data: AISettingsResponse }) {
  const t = useTranslations('Settings');
  const [provider, setProvider] = useState<AIProvider>(data.settings.provider);
  const [model, setModel] = useState(data.settings.model);
  const save = useApiMutation(['/ai/settings']);
  const options = modelsOf(data.models, provider);
  const selected = options.find((option) => option.id === model) ?? options[0];

  function onProviderChange(next: AIProvider) {
    setProvider(next);
    setModel(modelsOf(data.models, next)[0]?.id ?? '');
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save.mutate({
      method: 'PATCH',
      path: '/ai/settings',
      body: {
        provider,
        model: selected?.id,
        maxOutputTokens: Number(form.get('maxOutputTokens')),
        ...(selected?.supportsTemperature && { temperature: Number(form.get('temperature')) }),
      },
    });
  }

  return (
    <section className={uiStyles.card} aria-labelledby="ai-settings">
      <h2 id="ai-settings">{t('aiTitle')}</h2>
      <p className={uiStyles.muted}>{t('aiHint')}</p>
      {data.isDefault && (
        <p className={`${uiStyles.muted} ${uiStyles.small}`}>{t('usingDefaults')}</p>
      )}
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={uiStyles.field}>
          <span>{t('provider')}</span>
          <select
            value={provider}
            onChange={(event) => onProviderChange(event.target.value as AIProvider)}
          >
            {[true, false].map((main) => (
              <optgroup key={String(main)} label={t(main ? 'mainProviders' : 'otherProviders')}>
                {data.providers
                  .filter((option) => option.main === main)
                  .map((option) => (
                    <option key={option.id} value={option.id} disabled={!option.configured}>
                      {option.configured
                        ? option.label
                        : t('notAvailable', { provider: option.label })}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className={uiStyles.field}>
          <span>{t('model')}</span>
          <select value={selected?.id ?? ''} onChange={(event) => setModel(event.target.value)}>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {t('modelOption', { label: option.label, tier: t(`tier.${option.tier}`) })}
              </option>
            ))}
          </select>
        </label>
        <label className={uiStyles.field}>
          <span>{t('temperature')}</span>
          <input
            name="temperature"
            type="number"
            min={0}
            max={1}
            step={0.1}
            defaultValue={data.settings.temperature}
            disabled={!selected?.supportsTemperature}
          />
        </label>
        <label className={uiStyles.field}>
          <span>{t('maxOutputTokens')}</span>
          <input
            name="maxOutputTokens"
            type="number"
            min={50}
            max={4000}
            step={50}
            defaultValue={data.settings.maxOutputTokens}
          />
        </label>
        <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
          {t('save')}
        </button>
        {save.isSuccess && (
          <span role="status" className={uiStyles.muted}>
            {t('saved')}
          </span>
        )}
      </form>
      {selected && !selected.supportsTemperature && (
        <p className={`${uiStyles.muted} ${uiStyles.small}`}>{t('temperatureUnsupported')}</p>
      )}
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
