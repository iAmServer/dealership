'use client';

import type { ClosingSettings as Settings } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ProtectionProductsForm } from './ProtectionProductsForm';

const PATH = '/closing/settings';

const textOrNull = (value: FormDataEntryValue | null) => String(value ?? '').trim() || null;

/** What the assistant offers at the close: the credit application link and delivery (Stage 5.3). */
export function ClosingSettings() {
  const t = useTranslations('Settings');
  const settings = useApiQuery<Settings>(PATH);
  const save = useApiMutation<Settings>([PATH]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fee = textOrNull(form.get('deliveryFee'));
    save.mutate({
      method: 'PUT',
      path: PATH,
      body: {
        creditApplicationUrl: textOrNull(form.get('creditApplicationUrl')),
        deliveryEnabled: form.get('deliveryEnabled') === 'on',
        deliveryFee: fee === null ? null : Number(fee),
        deliveryArea: textOrNull(form.get('deliveryArea')),
      },
    });
  }

  return (
    <section className={uiStyles.card} aria-labelledby="closing">
      <h2 id="closing">{t('closingTitle')}</h2>
      <p className={uiStyles.muted}>{t('closingHint')}</p>
      <QueryState query={settings}>
        {(current) => (
          <form className={uiStyles.form} onSubmit={onSubmit} aria-label={t('closingTitle')}>
            <label className={uiStyles.field}>
              <span>{t('creditApplicationUrl')}</span>
              <input
                name="creditApplicationUrl"
                type="url"
                pattern="https://.*"
                placeholder="https://"
                defaultValue={current.creditApplicationUrl ?? ''}
              />
            </label>
            <p className={`${uiStyles.muted} ${uiStyles.small}`}>{t('creditApplicationHint')}</p>
            <label className={uiStyles.field}>
              <input
                type="checkbox"
                name="deliveryEnabled"
                defaultChecked={current.deliveryEnabled}
              />
              <span>{t('deliveryEnabled')}</span>
            </label>
            <label className={uiStyles.field}>
              <span>{t('deliveryFee')}</span>
              <input
                name="deliveryFee"
                type="number"
                min={0}
                step="0.01"
                defaultValue={current.deliveryFee ?? ''}
              />
            </label>
            <label className={uiStyles.field}>
              <span>{t('deliveryArea')}</span>
              <input
                name="deliveryArea"
                maxLength={200}
                placeholder={t('deliveryAreaPlaceholder')}
                defaultValue={current.deliveryArea ?? ''}
              />
            </label>
            <div>
              <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
                {t('save')}
              </button>
              {save.isSuccess && (
                <span role="status" className={uiStyles.muted}>
                  {t('saved')}
                </span>
              )}
            </div>
            {save.isError && <ErrorMessage error={save.error} />}
          </form>
        )}
      </QueryState>
      <ProtectionProductsForm />
    </section>
  );
}
