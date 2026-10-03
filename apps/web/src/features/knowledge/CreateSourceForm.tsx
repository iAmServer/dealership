'use client';

import type { KnowledgeDocumentType, KnowledgeSourceSummary } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useRouter } from '@/i18n/navigation';

const TYPES: KnowledgeDocumentType[] = [
  'WEBSITE',
  'FAQ',
  'PDF',
  'DOCX',
  'TEXT',
  'INTERNAL_DOCUMENT',
];

/** Adds a source, then opens it: websites start crawling, file sources take uploads. */
export function CreateSourceForm() {
  const t = useTranslations('Knowledge');
  const tCommon = useTranslations('Common');
  const tType = useTranslations('Enums.KnowledgeSourceType');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<KnowledgeDocumentType>('WEBSITE');
  const create = useApiMutation<KnowledgeSourceSummary>(['/knowledge']);

  if (!open)
    return (
      <p>
        <button type="button" className={uiStyles.primaryButton} onClick={() => setOpen(true)}>
          {t('newSource')}
        </button>
      </p>
    );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name'));
    const body = type === 'WEBSITE' ? { type, name, url: String(form.get('url')) } : { type, name };
    create.mutate(
      { method: 'POST', path: '/knowledge/sources', body },
      { onSuccess: (source) => router.push(`/knowledge/${source.id}`) },
    );
  }

  return (
    <section className={uiStyles.card}>
      <h2>{t('newSource')}</h2>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={uiStyles.field}>
          <span>{t('type')}</span>
          <select
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value as KnowledgeDocumentType)}
          >
            {TYPES.map((value) => (
              <option key={value} value={value}>
                {tType(value)}
              </option>
            ))}
          </select>
        </label>
        <label className={`${uiStyles.field} ${uiStyles.grow}`}>
          <span>{t('name')}</span>
          <input name="name" required maxLength={120} />
        </label>
        {type === 'WEBSITE' && (
          <label className={`${uiStyles.field} ${uiStyles.grow}`}>
            <span>{t('url')}</span>
            <input name="url" type="url" required placeholder="https://" />
          </label>
        )}
        <div className={uiStyles.actions}>
          <button type="submit" className={uiStyles.primaryButton} disabled={create.isPending}>
            {t('create')}
          </button>
          <button type="button" className={uiStyles.secondaryButton} onClick={() => setOpen(false)}>
            {tCommon('cancel')}
          </button>
        </div>
      </form>
      {create.isError && <ErrorMessage error={create.error} />}
    </section>
  );
}
