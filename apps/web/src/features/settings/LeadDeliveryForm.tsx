'use client';

import type { IntegrationsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';

/** Where ADF/XML copies of the assistant's leads go (Stage 11.6); empty turns it off. */
export function LeadDeliveryForm({ adfEmail }: { adfEmail?: string }) {
  const t = useTranslations('Settings');
  const save = useApiMutation<IntegrationsResponse>(['/integrations']);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('adfEmail') ?? '').trim();
    save.mutate({
      method: 'PUT',
      path: '/integrations/lead-delivery',
      body: { adfEmail: value || null },
    });
  }

  return (
    <form className={uiStyles.card} onSubmit={onSubmit} aria-label={t('leadDeliveryTitle')}>
      <h3>{t('leadDeliveryTitle')}</h3>
      <p className={uiStyles.muted}>{t('leadDeliveryHint')}</p>
      <label className={uiStyles.field}>
        <span>{t('adfEmail')}</span>
        <input name="adfEmail" type="email" defaultValue={adfEmail ?? ''} autoComplete="off" />
      </label>
      <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
        {t('save')}
      </button>
      {save.isSuccess && (
        <span role="status" className={uiStyles.muted}>
          {t('saved')}
        </span>
      )}
      {save.isError && <ErrorMessage error={save.error} />}
    </form>
  );
}
