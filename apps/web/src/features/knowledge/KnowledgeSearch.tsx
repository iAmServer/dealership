'use client';

import type { KnowledgeSearchResponse, Locale } from '@dealership/types';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';

const LANGUAGES: Locale[] = ['en', 'fr-CA'];

/** Shows what retrieval returns for a question, so admins can check their content (SPEC §25). */
export function KnowledgeSearch() {
  const t = useTranslations('Knowledge');
  const tCommon = useTranslations('Common');
  const tLocale = useTranslations('Enums.Locale');
  const format = useFormatter();
  const [language, setLanguage] = useState('');
  const search = useApiMutation<KnowledgeSearchResponse>([]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('query'));
    search.mutate({
      method: 'POST',
      path: '/knowledge/search',
      body: { query, topK: 5, ...(language && { languages: [language] }) },
    });
  }

  return (
    <section className={uiStyles.card} aria-labelledby="knowledge-search">
      <h2 id="knowledge-search">{t('searchTitle')}</h2>
      <p className={uiStyles.muted}>{t('searchHint')}</p>
      <form className={uiStyles.form} onSubmit={onSubmit}>
        <label className={`${uiStyles.field} ${uiStyles.grow}`}>
          <span>{t('query')}</span>
          <input name="query" required maxLength={500} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('language')}</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="">{tCommon('all')}</option>
            {LANGUAGES.map((value) => (
              <option key={value} value={value}>
                {tLocale(value)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={uiStyles.primaryButton} disabled={search.isPending}>
          {tCommon('search')}
        </button>
      </form>
      {search.isError && <ErrorMessage error={search.error} />}
      {search.data &&
        (search.data.results.length ? (
          <ol>
            {search.data.results.map((result) => (
              <li key={result.id}>
                <p>
                  <strong>{result.metadata.title}</strong>{' '}
                  <span className={`${uiStyles.muted} ${uiStyles.small}`}>
                    {t('score', {
                      score: format.number(result.score, { maximumFractionDigits: 2 }),
                    })}
                    {result.metadata.language &&
                      ` · ${tLocale(result.metadata.language as Locale)}`}
                  </span>
                </p>
                <p className={uiStyles.small}>{result.text}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className={uiStyles.muted}>{t('noResults')}</p>
        ))}
    </section>
  );
}
