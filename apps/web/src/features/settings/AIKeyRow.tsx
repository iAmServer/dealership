'use client';

import type { AIKeyStatus, AIKeySummary, AIProviderStatus } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useRef, type FormEvent } from 'react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useFormat } from '@/hooks/useFormat';

const STATUS_TONE: Record<AIKeyStatus, BadgeTone> = {
  ACTIVE: 'positive',
  UNVERIFIED: 'warning',
  INVALID: 'negative',
};
/** Saving or removing a key changes which providers settings and runs can use. */
const INVALIDATES = ['/ai/keys', '/ai/settings'];

/** One provider: its key's status (never the key), and a field to save or replace it. */
export function AIKeyRow({
  provider,
  stored,
}: {
  provider: AIProviderStatus;
  stored?: AIKeySummary;
}) {
  const t = useTranslations('Settings');
  const format = useFormat();
  const input = useRef<HTMLInputElement>(null);
  const save = useApiMutation<AIKeySummary>(INVALIDATES);
  const remove = useApiMutation(INVALIDATES);
  const path = `/ai/keys/${provider.id}`;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const apiKey = input.current?.value.trim();
    if (!apiKey) return;
    save.mutate(
      { method: 'PUT', path, body: { apiKey } },
      // The key leaves the page once sent; only its status comes back.
      { onSettled: () => void (input.current && (input.current.value = '')) },
    );
  }

  return (
    <div className={uiStyles.card} role="group" aria-label={provider.label}>
      <h3>{provider.label}</h3>
      <p className={uiStyles.muted}>
        {stored ? (
          <>
            <Badge tone={STATUS_TONE[stored.status]}>{t(`keyStatus.${stored.status}`)}</Badge>{' '}
            {t('keyEnding', { last4: stored.last4 })}
            {stored.lastVerifiedAt &&
              ` · ${t('keyVerified', { date: format.dateTime(stored.lastVerifiedAt) })}`}
          </>
        ) : provider.keySource === 'PLATFORM' ? (
          t('usingPlatformKey')
        ) : (
          t('noKey')
        )}
      </p>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={uiStyles.field}>
          <span>{stored ? t('replaceKey') : t('newKey')}</span>
          <input ref={input} type="password" autoComplete="off" spellCheck={false} minLength={8} />
        </label>
        <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
          {t('saveKey')}
        </button>
        {stored && (
          <button
            type="button"
            className={uiStyles.secondaryButton}
            disabled={remove.isPending}
            onClick={() => remove.mutate({ method: 'DELETE', path })}
          >
            {t('removeKey')}
          </button>
        )}
      </form>
      {save.isError && <ErrorMessage error={save.error} />}
      {remove.isError && <ErrorMessage error={remove.error} />}
    </div>
  );
}
