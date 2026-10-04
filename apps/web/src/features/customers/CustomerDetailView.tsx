'use client';

import type { CustomerDetail, CustomerVehicle } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { personName, vehicleName } from '@/lib/format';
import { CustomerAppointments } from './CustomerAppointments';
import { CustomerConsent } from './CustomerConsent';
import { CustomerForm } from './CustomerForm';
import { CustomerLeads } from './CustomerLeads';
import { CustomerService } from './CustomerService';

export function CustomerDetailView({ id }: { id: string }) {
  const t = useTranslations('Customers');
  const tCommon = useTranslations('Common');
  const tLocale = useTranslations('Enums.Locale');
  const format = useFormat();
  const query = useApiQuery<CustomerDetail>(`/customers/${encodeURIComponent(id)}`);
  const canManage = useCan('customers:manage');
  const canReadLeads = useCan('leads:read');
  const canReadAppointments = useCan('appointments:read');
  const canReadService = useCan('service:read');

  const vehicleColumns: Column<CustomerVehicle>[] = [
    { key: 'vehicle', header: t('vehicles'), render: (v) => vehicleName(v) },
    { key: 'vin', header: t('vin'), render: (v) => v.vin },
    { key: 'mileage', header: t('mileage'), render: (v) => format.number(v.mileage) },
  ];

  return (
    <QueryState query={query}>
      {(c) => (
        <>
          <PageHeader title={personName(c)}>
            <Link href="/customers">{tCommon('backToList')}</Link>
          </PageHeader>
          <section className={uiStyles.card}>
            <DetailList
              items={[
                [t('email'), c.email ?? '—'],
                [t('phone'), format.phone(c.phone)],
                [t('language'), tLocale(c.preferredLocale)],
              ]}
            />
          </section>
          <CustomerConsent customerId={c.id} />
          {canManage && (
            <details className={uiStyles.card}>
              <summary>{t('edit')}</summary>
              <CustomerForm customer={c} />
            </details>
          )}
          <section className={uiStyles.card}>
            <h2>{t('vehicles')}</h2>
            {c.vehicles.length ? (
              <DataTable columns={vehicleColumns} rows={c.vehicles} />
            ) : (
              <p className={uiStyles.muted}>{t('noVehicles')}</p>
            )}
          </section>
          {canReadLeads && <CustomerLeads customerId={c.id} />}
          {canReadAppointments && <CustomerAppointments customer={c} />}
          {canReadService && <CustomerService customer={c} />}
        </>
      )}
    </QueryState>
  );
}
