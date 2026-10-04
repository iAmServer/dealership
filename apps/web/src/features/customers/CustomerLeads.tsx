'use client';

import type { LeadListItem, LeadSource, Page } from '@dealership/types';
import { useTranslations } from 'next-intl';
import type { FormEvent } from 'react';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { useRouter } from '@/i18n/navigation';
import { LEAD_STATUS_TONE, personName } from '@/lib/format';

const SOURCES: LeadSource[] = ['PHONE', 'WALK_IN', 'WEBSITE_FORM', 'REFERRAL', 'OTHER'];

export function CustomerLeads({ customerId }: { customerId: string }) {
  const t = useTranslations('Leads');
  const tCustomers = useTranslations('Customers');
  const tStatus = useTranslations('Enums.LeadStatus');
  const tSource = useTranslations('Enums.LeadSource');
  const format = useFormat();
  const router = useRouter();
  const canManage = useCan('leads:manage');
  const query = useApiQuery<Page<LeadListItem>>('/leads', { customerId, pageSize: 20 });
  const create = useApiMutation<LeadListItem>(['/leads']);

  const columns: Column<LeadListItem>[] = [
    {
      key: 'status',
      header: t('status'),
      render: (l) => <Badge tone={LEAD_STATUS_TONE[l.status]}>{tStatus(l.status)}</Badge>,
    },
    { key: 'source', header: t('source'), render: (l) => tSource(l.source) },
    {
      key: 'assigned',
      header: t('assignedTo'),
      render: (l) => (l.assignedUser ? personName(l.assignedUser) : t('unassigned')),
    },
    { key: 'created', header: t('created'), render: (l) => format.date(l.createdAt) },
  ];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const notes = String(form.get('notes') ?? '').trim();
    create.mutate(
      {
        method: 'POST',
        path: '/leads',
        body: { customerId, source: form.get('source'), notes: notes || undefined },
      },
      { onSuccess: (lead) => router.push(`/leads/${lead.id}`) },
    );
  }

  return (
    <section className={uiStyles.card}>
      <h2>{tCustomers('leads')}</h2>
      <QueryState query={query}>
        {(page) =>
          page.items.length ? (
            <DataTable columns={columns} rows={page.items} rowHref={(l) => `/leads/${l.id}`} />
          ) : (
            <p className={uiStyles.muted}>{t('noLeads')}</p>
          )
        }
      </QueryState>
      {canManage && (
        <details>
          <summary>{t('newLead')}</summary>
          <form className={uiStyles.form} onSubmit={onSubmit}>
            <label className={uiStyles.field}>
              <span>{t('source')}</span>
              <select name="source" defaultValue="PHONE">
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {tSource(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className={`${uiStyles.field} ${uiStyles.grow}`}>
              <span>{t('notes')}</span>
              <input name="notes" maxLength={2000} />
            </label>
            <div className={uiStyles.actions}>
              <button type="submit" className={uiStyles.primaryButton} disabled={create.isPending}>
                {t('create')}
              </button>
            </div>
            {create.isError && <ErrorMessage error={create.error} />}
          </form>
        </details>
      )}
    </section>
  );
}
