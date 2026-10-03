'use client';

import type { KnowledgeSourceSummary } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { CreateSourceForm } from './CreateSourceForm';
import { KnowledgeSearch } from './KnowledgeSearch';
import { INGESTION_STATUS_TONE, pollWhileBusy } from './status';

const anyBusy = (sources: KnowledgeSourceSummary[] | undefined) =>
  sources?.some((s) => pollWhileBusy(s.status)) ? 3_000 : false;

export function KnowledgeView() {
  const t = useTranslations('Knowledge');
  const tStatus = useTranslations('Enums.IngestionStatus');
  const tType = useTranslations('Enums.KnowledgeSourceType');
  const format = useFormat();
  const canManage = useCan('knowledge:manage');
  const query = useApiQuery<KnowledgeSourceSummary[]>('/knowledge/sources', undefined, {
    refetchInterval: anyBusy,
  });

  const columns: Column<KnowledgeSourceSummary>[] = [
    { key: 'name', header: t('name'), render: (s) => s.name },
    { key: 'type', header: t('type'), render: (s) => tType(s.type) },
    {
      key: 'status',
      header: t('status'),
      render: (s) => <Badge tone={INGESTION_STATUS_TONE[s.status]}>{tStatus(s.status)}</Badge>,
    },
    { key: 'documents', header: t('documents'), render: (s) => format.number(s.documentCount) },
    { key: 'chunks', header: t('chunks'), render: (s) => format.number(s.chunkCount) },
    {
      key: 'indexed',
      header: t('lastIndexed'),
      render: (s) => (s.lastIndexedAt ? format.dateTime(s.lastIndexedAt) : t('never')),
    },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      {canManage && <CreateSourceForm />}
      <QueryState query={query}>
        {(sources) =>
          sources.length ? (
            <DataTable columns={columns} rows={sources} rowHref={(s) => `/knowledge/${s.id}`} />
          ) : (
            <p className={uiStyles.muted}>{t('noSources')}</p>
          )
        }
      </QueryState>
      {canManage && <KnowledgeSearch />}
    </>
  );
}
