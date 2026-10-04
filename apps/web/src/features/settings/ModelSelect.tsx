'use client';

import { AI_PROVIDERS } from '@dealership/config';
import type { AgentModelOverride, AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';

/** The empty value: no model of its own (follow the default, or no backup). */
export const NO_MODEL = '';

export const refOf = (choice?: AgentModelOverride | null) =>
  choice ? `${choice.provider}:${choice.model}` : NO_MODEL;

export function choiceOf(ref: string): AgentModelOverride | null {
  if (ref === NO_MODEL) return null;
  const [provider, ...model] = ref.split(':');
  return { provider, model: model.join(':') } as AgentModelOverride;
}

/** Every catalog model grouped by provider; providers without a key can't be picked. */
export function ModelSelect({
  data,
  label,
  emptyLabel,
  value,
  onChange,
  excludeProvider,
}: {
  data: AISettingsResponse;
  label: string;
  emptyLabel: string;
  value: string;
  onChange: (value: string) => void;
  /** A provider that can't be picked here (the backup can't use the default's). */
  excludeProvider?: string;
}) {
  const t = useTranslations('Settings');
  const configured = new Set(data.providers.filter((p) => p.configured).map((p) => p.id));
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value={NO_MODEL}>{emptyLabel}</option>
      {AI_PROVIDERS.map((provider) => (
        <optgroup key={provider.id} label={provider.label}>
          {data.models
            .filter((model) => model.provider === provider.id)
            .map((model) => (
              <option
                key={model.id}
                value={refOf({ provider: provider.id, model: model.id })}
                disabled={!configured.has(provider.id) || provider.id === excludeProvider}
              >
                {t('modelOption', { label: model.label, tier: t(`tier.${model.tier}`) })}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}
