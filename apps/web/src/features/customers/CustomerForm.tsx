'use client';

import type { Customer } from '@dealership/types';
import { useTranslations } from 'next-intl';
import type { FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useRouter } from '@/i18n/navigation';

/** Creates a customer (then opens it), or edits one's contact details. */
export function CustomerForm({ customer }: { customer?: Customer }) {
  const t = useTranslations('Customers');
  const tLocale = useTranslations('Enums.Locale');
  const router = useRouter();
  const save = useApiMutation<Customer>(['/customers', '/conversations']);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const contact = (name: string) => text(name) || (customer ? null : undefined);
    const body = {
      firstName: text('firstName'),
      lastName: text('lastName'),
      email: contact('email'),
      phone: contact('phone'),
      preferredLocale: text('preferredLocale'),
    };
    save.mutate(
      customer
        ? { method: 'PATCH', path: `/customers/${encodeURIComponent(customer.id)}`, body }
        : { method: 'POST', path: '/customers', body },
      { onSuccess: (created) => !customer && router.push(`/customers/${created.id}`) },
    );
  }

  return (
    <form className={uiStyles.form} onSubmit={onSubmit}>
      <label className={uiStyles.field}>
        <span>{t('firstName')}</span>
        <input name="firstName" defaultValue={customer?.firstName} required maxLength={80} />
      </label>
      <label className={uiStyles.field}>
        <span>{t('lastName')}</span>
        <input name="lastName" defaultValue={customer?.lastName} required maxLength={80} />
      </label>
      <label className={uiStyles.field}>
        <span>{t('email')}</span>
        <input name="email" type="email" defaultValue={customer?.email} maxLength={254} />
      </label>
      <label className={uiStyles.field}>
        <span>{t('phone')}</span>
        <input name="phone" type="tel" defaultValue={customer?.phone} maxLength={30} />
      </label>
      <label className={uiStyles.field}>
        <span>{t('language')}</span>
        <select name="preferredLocale" defaultValue={customer?.preferredLocale ?? 'en'}>
          <option value="en">{tLocale('en')}</option>
          <option value="fr-CA">{tLocale('fr-CA')}</option>
        </select>
      </label>
      <div className={uiStyles.actions}>
        <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
          {customer ? t('save') : t('create')}
        </button>
        {save.isSuccess && customer && <span role="status">{t('saved')}</span>}
      </div>
      {save.isError && <ErrorMessage error={save.error} />}
    </form>
  );
}
