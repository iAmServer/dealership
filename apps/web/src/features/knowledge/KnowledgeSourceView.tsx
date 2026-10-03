'use client';

import type { KnowledgeSourceDetail } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { CrawlHistory } from './CrawlHistory';
import { CrawlSettingsForm } from './CrawlSettingsForm';
import { DocumentsTable } from './DocumentsTable';
import { SourceActions } from './SourceActions';
import { INGESTION_STATUS_TONE, pollWhileBusy } from './status';
import { UploadForm } from './UploadForm';

const busy = (source: KnowledgeSourceDetail | undefined) =>
  source?.crawls?.[0]?.status === 'RUNNING' ? 3_000 : pollWhileBusy(source?.status);

export function KnowledgeSourceView({ id }: { id: string }) {
  const t = useTranslations('Knowledge');
  const tCommon = useTranslations('Common');
  const canManage = useCan('knowledge:manage');
  const query = useApiQuery<KnowledgeSourceDetail>(
    `/knowledge/sources/${encodeURIComponent(id)}`,
    undefined,
    { refetchInterval: busy },
  );

  return (
    <QueryState query={query}>
      {(source) => (
        <>
          <PageHeader title={source.name}>
            <Link href="/knowledge">{tCommon('backToList')}</Link>
          </PageHeader>
          <SourceSummary source={source} />
          {canManage && <SourceActions source={source} />}
          {canManage && source.type !== 'WEBSITE' && <UploadForm sourceId={source.id} />}
          <section className={uiStyles.card}>
            <h2>{t('documents')}</h2>
            <DocumentsTable documents={source.documents} canManage={canManage} />
          </section>
          {source.config && canManage && (
            <CrawlSettingsForm sourceId={source.id} config={source.config} />
          )}
          {source.crawls && <CrawlHistory crawls={source.crawls} />}
        </>
      )}
    </QueryState>
  );
}

function SourceSummary({ source }: { source: KnowledgeSourceDetail }) {
  const t = useTranslations('Knowledge');
  const tStatus = useTranslations('Enums.IngestionStatus');
  const tType = useTranslations('Enums.KnowledgeSourceType');
  const format = useFormat();
  return (
    <section className={uiStyles.card}>
      <DetailList
        items={[
          [t('type'), tType(source.type)],
          [
            t('status'),
            <Badge key="status" tone={INGESTION_STATUS_TONE[source.status]}>
              {tStatus(source.status)}
            </Badge>,
          ],
          ...(source.url
            ? ([
                [
                  t('url'),
                  <a key="url" href={source.url} target="_blank" rel="noreferrer">
                    {source.url}
                  </a>,
                ],
              ] as [string, React.ReactNode][])
            : []),
          [t('documents'), format.number(source.documentCount)],
          [t('chunks'), format.number(source.chunkCount)],
          [
            t('lastIndexed'),
            source.lastIndexedAt ? format.dateTime(source.lastIndexedAt) : t('never'),
          ],
        ]}
      />
      {source.errorMessage && (
        <p className={`${uiStyles.muted} ${uiStyles.small}`}>
          {t('errorDetail', { message: source.errorMessage })}
        </p>
      )}
    </section>
  );
}
