'use client';

import type { AISettingsResponse } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { choiceOf, ModelSelect, refOf } from './ModelSelect';

/** The model used when the chosen one's provider is down, rate-limited or has no key. */
export function BackupModelForm({ data }: { data: AISettingsResponse }) {
  const t = useTranslations('Settings');
  const [ref, setRef] = useState(refOf(data.backup));
  const save = useApiMutation(['/ai/settings']);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({ method: 'PATCH', path: '/ai/settings', body: { backup: choiceOf(ref) } });
  }

  return (
    <section className={uiStyles.card} aria-labelledby="backup-model">
      <h2 id="backup-model">{t('backupTitle')}</h2>
      <p className={uiStyles.muted}>{t('backupHint')}</p>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={uiStyles.field}>
          <span>{t('backupModel')}</span>
          <ModelSelect
            data={data}
            label={t('backupModel')}
            emptyLabel={t('noBackup')}
            value={ref}
            onChange={setRef}
            excludeProvider={data.settings.provider}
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
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
