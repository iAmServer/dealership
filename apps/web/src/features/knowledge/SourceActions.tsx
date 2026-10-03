'use client';

import type { KnowledgeSourceDetail } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useRouter } from '@/i18n/navigation';

/** Crawl now (websites) and delete the whole source. */
export function SourceActions({ source }: { source: KnowledgeSourceDetail }) {
  const t = useTranslations('Knowledge');
  const router = useRouter();
  const crawl = useApiMutation(['/knowledge']);
  const remove = useApiMutation(['/knowledge']);
  const path = `/knowledge/sources/${encodeURIComponent(source.id)}`;

  function onDelete() {
    if (!window.confirm(t('confirmDeleteSource', { name: source.name }))) return;
    remove.mutate({ method: 'DELETE', path }, { onSuccess: () => router.push('/knowledge') });
  }

  return (
    <section className={uiStyles.card}>
      <div className={uiStyles.actions}>
        {source.type === 'WEBSITE' && (
          <button
            type="button"
            className={uiStyles.primaryButton}
            disabled={crawl.isPending}
            onClick={() => crawl.mutate({ method: 'POST', path: `${path}/crawl` })}
          >
            {t('crawlNow')}
          </button>
        )}
        <button
          type="button"
          className={uiStyles.dangerButton}
          disabled={remove.isPending}
          onClick={onDelete}
        >
          {t('deleteSource')}
        </button>
        {crawl.isSuccess && (
          <span role="status" className={uiStyles.muted}>
            {t('crawlQueued')}
          </span>
        )}
      </div>
      {crawl.isError && <ErrorMessage error={crawl.error} />}
      {remove.isError && <ErrorMessage error={remove.error} />}
    </section>
  );
}
