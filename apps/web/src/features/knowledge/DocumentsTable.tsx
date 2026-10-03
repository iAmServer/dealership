'use client';

import type { KnowledgeDocumentSummary, Locale } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useFormat } from '@/hooks/useFormat';
import { INGESTION_STATUS_TONE } from './status';

const LANGUAGES: Locale[] = ['en', 'fr-CA'];
const documentPath = (id: string) => `/knowledge/documents/${encodeURIComponent(id)}`;

export function DocumentsTable({
  documents,
  canManage,
}: {
  documents: KnowledgeDocumentSummary[];
  canManage: boolean;
}) {
  const t = useTranslations('Knowledge');
  const tStatus = useTranslations('Enums.IngestionStatus');
  const tFormat = useTranslations('Enums.DocumentFormat');
  const tLocale = useTranslations('Enums.Locale');
  const format = useFormat();
  const write = useApiMutation(['/knowledge']);

  if (!documents.length) return <p className={uiStyles.muted}>{t('noDocuments')}</p>;

  const language = (d: KnowledgeDocumentSummary) =>
    d.language ? tLocale(d.language as Locale) : t('unknownLanguage');

  const columns: Column<KnowledgeDocumentSummary>[] = [
    {
      key: 'title',
      header: t('documentName'),
      render: (d) =>
        d.url ? (
          <a href={d.url} target="_blank" rel="noreferrer">
            {d.title}
          </a>
        ) : (
          d.title
        ),
    },
    { key: 'format', header: t('format'), render: (d) => (d.format ? tFormat(d.format) : '—') },
    {
      key: 'language',
      header: t('language'),
      render: (d) =>
        canManage ? (
          <select
            aria-label={t('languageOf', { title: d.title })}
            value={d.languageOverride ?? ''}
            disabled={write.isPending}
            onChange={(event) =>
              write.mutate({
                method: 'PATCH',
                path: documentPath(d.id),
                body: { languageOverride: event.target.value || null },
              })
            }
          >
            <option value="">{t('detected', { language: language(d) })}</option>
            {LANGUAGES.map((value) => (
              <option key={value} value={value}>
                {tLocale(value)}
              </option>
            ))}
          </select>
        ) : (
          language(d)
        ),
    },
    {
      key: 'status',
      header: t('status'),
      render: (d) => (
        <span title={d.errorMessage}>
          <Badge tone={INGESTION_STATUS_TONE[d.status]}>{tStatus(d.status)}</Badge>
        </span>
      ),
    },
    { key: 'chunks', header: t('chunks'), render: (d) => format.number(d.chunkCount) },
    { key: 'size', header: t('size'), render: (d) => format.bytes(d.sizeBytes) },
    {
      key: 'indexed',
      header: t('lastIndexed'),
      render: (d) => (d.lastIndexedAt ? format.dateTime(d.lastIndexedAt) : t('never')),
    },
  ];

  if (canManage)
    columns.push({
      key: 'actions',
      header: t('actions'),
      render: (d) => (
        <span className={uiStyles.actions}>
          <button
            type="button"
            className={uiStyles.secondaryButton}
            disabled={write.isPending}
            onClick={() => write.mutate({ method: 'POST', path: `${documentPath(d.id)}/reindex` })}
          >
            {t('reindex')}
          </button>
          <button
            type="button"
            className={uiStyles.dangerButton}
            disabled={write.isPending}
            onClick={() => {
              if (window.confirm(t('confirmDeleteDocument', { title: d.title })))
                write.mutate({ method: 'DELETE', path: documentPath(d.id) });
            }}
          >
            {t('delete')}
          </button>
        </span>
      ),
    });

  return (
    <>
      <DataTable columns={columns} rows={documents} />
      {write.isError && <ErrorMessage error={write.error} />}
    </>
  );
}
