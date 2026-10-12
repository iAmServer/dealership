'use client';

import type {
  IntegrationConnectionView,
  IntegrationProviderInfo,
  IntegrationSide,
  IntegrationsResponse,
  IntegrationStatus,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useFormat } from '@/hooks/useFormat';

const TONE: Record<IntegrationStatus, BadgeTone> = {
  NOT_TESTED: 'neutral',
  CONNECTED: 'positive',
  ERROR: 'negative',
};

/** One side (CRM, inventory or DMS): which system, its credentials (never shown back), and a connection test. */
export function IntegrationSideForm({
  side,
  connection,
  providers,
}: {
  side: IntegrationSide;
  connection: IntegrationConnectionView;
  providers: IntegrationProviderInfo[];
}) {
  const t = useTranslations('Settings');
  const format = useFormat();
  const [providerId, setProviderId] = useState(connection.provider);
  const save = useApiMutation<IntegrationsResponse>(['/integrations']);
  const test = useApiMutation<IntegrationsResponse>(['/integrations']);
  const options = providers.filter((p) => p.sides.includes(side));
  const selected = options.find((p) => p.id === providerId);
  const sameProvider = providerId === connection.provider;

  const hostedCrm = side === 'CRM' && providerId === 'HUBSPOT';
  const [mappingError, setMappingError] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = Object.fromEntries(
      (selected?.credentialFields ?? []).map((field) => [
        field.name,
        String(form.get(field.name) ?? ''),
      ]),
    );
    const mappingText = String(form.get('fieldMapping') ?? '').trim();
    let fieldMapping: unknown;
    try {
      fieldMapping = hostedCrm && mappingText ? JSON.parse(mappingText) : undefined;
    } catch {
      setMappingError(true);
      return;
    }
    setMappingError(false);
    save.mutate({
      method: 'PUT',
      path: `/integrations/${side}`,
      body: { provider: providerId, credentials, fieldMapping },
    });
  }

  return (
    <form className={uiStyles.card} onSubmit={onSubmit} aria-label={t(`side${side}`)}>
      <h3>{t(`side${side}`)}</h3>
      <p className={uiStyles.muted}>
        <Badge tone={TONE[connection.status]}>{t(`integrationStatus.${connection.status}`)}</Badge>
        {connection.lastTestedAt &&
          ` · ${t('lastTested', { date: format.dateTime(connection.lastTestedAt) })}`}
        {connection.lastSyncAt &&
          ` · ${t('lastSync', { date: format.dateTime(connection.lastSyncAt) })}`}
      </p>
      {connection.lastError && (
        <p role="alert" className={uiStyles.muted}>
          {t('lastError', { error: connection.lastError })}
        </p>
      )}
      <div className={uiStyles.form}>
        <label className={uiStyles.field}>
          <span>{t('integrationSystem')}</span>
          <select
            value={providerId}
            onChange={(event) => setProviderId(event.target.value as typeof providerId)}
          >
            {options.map((option) => (
              <option
                key={option.id}
                value={option.id}
                disabled={option.availability !== 'AVAILABLE'}
              >
                {option.availability !== 'AVAILABLE'
                  ? t('gated', { provider: option.label })
                  : option.simulated
                    ? t('simulated', { provider: option.label })
                    : option.label}
              </option>
            ))}
          </select>
        </label>
        {selected?.simulated && (
          <p className={uiStyles.muted}>{t('simulatedHint', { provider: selected.label })}</p>
        )}
        {selected?.credentialFields.map((field) => (
          <label key={field.name} className={uiStyles.field}>
            <span>{t(`credential.${field.name}` as Parameters<typeof t>[0])}</span>
            <input
              name={field.name}
              type={field.secret ? 'password' : 'text'}
              autoComplete="off"
              placeholder={
                sameProvider && connection.savedFields.includes(field.name) ? t('savedValue') : ''
              }
            />
          </label>
        ))}
      </div>
      {hostedCrm && (
        <details>
          <summary>{t('fieldMapping')}</summary>
          <p className={`${uiStyles.muted} ${uiStyles.small}`}>{t('fieldMappingHint')}</p>
          <label className={uiStyles.field}>
            <span>{t('fieldMappingJson')}</span>
            <textarea
              name="fieldMapping"
              rows={5}
              spellCheck={false}
              defaultValue={
                sameProvider && connection.fieldMapping
                  ? JSON.stringify(connection.fieldMapping, null, 2)
                  : ''
              }
            />
          </label>
          {mappingError && (
            <p role="alert" className={uiStyles.muted}>
              {t('fieldMappingInvalid')}
            </p>
          )}
        </details>
      )}
      <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
        {t('save')}
      </button>{' '}
      <button
        type="button"
        className={uiStyles.secondaryButton}
        disabled={test.isPending || !sameProvider}
        onClick={() => test.mutate({ method: 'POST', path: `/integrations/${side}/test` })}
      >
        {t('testConnection')}
      </button>
      {save.isSuccess && (
        <span role="status" className={uiStyles.muted}>
          {t('saved')}
        </span>
      )}
      {save.isError && <ErrorMessage error={save.error} />}
      {test.isError && <ErrorMessage error={test.error} />}
    </form>
  );
}
