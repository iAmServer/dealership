'use client';

import type { Customer, Page } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { useListParams } from '@/hooks/useListParams';
import { personName } from '@/lib/format';
import { CustomerForm } from './CustomerForm';

const FILTERS = ['search'] as const;

export function CustomersView() {
  const t = useTranslations('Customers');
  const tLocale = useTranslations('Enums.Locale');
  const format = useFormat();
  const { params, update } = useListParams(FILTERS);
  const query = useApiQuery<Page<Customer>>('/customers', params);
  const canManage = useCan('customers:manage');

  const columns: Column<Customer>[] = [
    { key: 'name', header: t('name'), render: (c) => personName(c) },
    { key: 'email', header: t('email'), render: (c) => c.email ?? '—' },
    { key: 'phone', header: t('phone'), render: (c) => format.phone(c.phone) },
    { key: 'language', header: t('language'), render: (c) => tLocale(c.preferredLocale) },
  ];

  return (
    <>
      <PageHeader title={t('title')} />
      {canManage && (
        <details className={uiStyles.card}>
          <summary>{t('newCustomer')}</summary>
          <CustomerForm />
        </details>
      )}
      <div className={uiStyles.filters}>
        <SearchInput
          value={params.search}
          placeholder={t('searchPlaceholder')}
          onSearch={(search) => update({ search })}
        />
      </div>
      <QueryState query={query}>
        {(page) => (
          <>
            <DataTable columns={columns} rows={page.items} rowHref={(c) => `/customers/${c.id}`} />
            <Pagination page={page} onChange={(next) => update({ page: next })} />
          </>
        )}
      </QueryState>
    </>
  );
}
