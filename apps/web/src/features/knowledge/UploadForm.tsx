'use client';

import { MAX_UPLOAD_BYTES } from '@dealership/config';
import type { Locale } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { ApiRequestError } from '@/lib/api-client';

const LANGUAGES: Locale[] = ['en', 'fr-CA'];

/** One file at a time; indexing happens in the background and the page polls for its status. */
export function UploadForm({ sourceId }: { sourceId: string }) {
  const t = useTranslations('Knowledge');
  const tLocale = useTranslations('Enums.Locale');
  const upload = useApiMutation(['/knowledge']);
  const [tooLarge, setTooLarge] = useState(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const file = form.get('file');
    // Checked here too, so a big file isn't sent only to be refused.
    setTooLarge(file instanceof File && file.size > MAX_UPLOAD_BYTES);
    if (file instanceof File && file.size > MAX_UPLOAD_BYTES) return;
    for (const key of ['title', 'language'])
      if (!String(form.get(key) ?? '').trim()) form.delete(key);
    upload.mutate(
      {
        method: 'POST',
        path: `/knowledge/sources/${encodeURIComponent(sourceId)}/documents`,
        body: form,
      },
      { onSuccess: () => element.reset() },
    );
  }

  return (
    <section className={uiStyles.card}>
      <h2>{t('upload')}</h2>
      <p className={uiStyles.muted}>{t('uploadHint')}</p>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={uiStyles.field}>
          <span>{t('file')}</span>
          <input name="file" type="file" required accept=".pdf,.docx,.txt,.md,.json,text/plain" />
        </label>
        <label className={`${uiStyles.field} ${uiStyles.grow}`}>
          <span>{t('documentTitle')}</span>
          <input name="title" maxLength={200} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('language')}</span>
          <select name="language" defaultValue="">
            <option value="">{t('autoDetect')}</option>
            {LANGUAGES.map((value) => (
              <option key={value} value={value}>
                {tLocale(value)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={uiStyles.primaryButton} disabled={upload.isPending}>
          {t('uploadButton')}
        </button>
      </form>
      {tooLarge && <ErrorMessage error={new ApiRequestError(413, 'FILE_TOO_LARGE')} />}
      {upload.isError && <ErrorMessage error={upload.error} />}
    </section>
  );
}
