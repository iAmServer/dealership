'use client';

import type {
  CustomerDetail,
  Page,
  ServiceRecord,
  ServiceRequestListItem,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import type { FormEvent } from 'react';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useServiceColumns } from '@/features/service/ServiceRequestsView';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { vehicleName } from '@/lib/format';

/** The customer's service requests, completed work, and a form for a new request. */
export function CustomerService({ customer }: { customer: CustomerDetail }) {
  const t = useTranslations('Customers');
  const tService = useTranslations('Service');
  const format = useFormat();
  const canManage = useCan('service:manage');
  const requests = useApiQuery<Page<ServiceRequestListItem>>('/service-requests', {
    customerId: customer.id,
    pageSize: 20,
  });
  const history = useApiQuery<ServiceRecord[]>('/service-history', { customerId: customer.id });
  const create = useApiMutation(['/service-requests']);
  // The description leads (and links), since every request here is this customer's.
  const serviceColumns = useServiceColumns();
  const requestColumns = ['description', 'status', 'category', 'vehicle', 'created'].map((key) =>
    serviceColumns.find((column) => column.key === key)!,
  );
  const vehicles = new Map(customer.vehicles.map((v) => [v.id, vehicleName(v)]));
  const historyColumns: Column<ServiceRecord>[] = [
    { key: 'date', header: tService('date'), render: (r) => format.date(r.serviceDate) },
    {
      key: 'vehicle',
      header: tService('vehicle'),
      render: (r) => vehicles.get(r.vehicleId) ?? '—',
    },
    { key: 'mileage', header: tService('mileage'), render: (r) => format.number(r.mileage) },
    { key: 'description', header: tService('description'), render: (r) => r.description },
    { key: 'cost', header: tService('cost'), render: (r) => format.money(r.totalCost) },
  ];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const optional = (name: string) => String(form.get(name) ?? '').trim() || undefined;
    create.mutate(
      {
        method: 'POST',
        path: '/service-requests',
        body: {
          customerId: customer.id,
          customerVehicleId: optional('customerVehicleId'),
          category: optional('category'),
          description: optional('description'),
        },
      },
      { onSuccess: () => element.reset() },
    );
  }

  return (
    <section className={uiStyles.card}>
      <h2>{t('serviceRequests')}</h2>
      <QueryState query={requests}>
        {(page) =>
          page.items.length ? (
            <DataTable
              columns={requestColumns}
              rows={page.items}
              rowHref={(r) => `/service/${r.id}`}
            />
          ) : (
            <p className={uiStyles.muted}>{t('noServiceRequests')}</p>
          )
        }
      </QueryState>
      {canManage && (
        <details>
          <summary>{t('newServiceRequest')}</summary>
          <form className={uiStyles.form} onSubmit={onSubmit}>
            {customer.vehicles.length > 0 && (
              <label className={uiStyles.field}>
                <span>{tService('vehicle')}</span>
                <select name="customerVehicleId">
                  <option value="" />
                  {customer.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {vehicleName(v)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={uiStyles.field}>
              <span>{tService('category')}</span>
              <input name="category" maxLength={80} />
            </label>
            <label className={`${uiStyles.field} ${uiStyles.grow}`}>
              <span>{tService('description')}</span>
              <textarea name="description" rows={2} maxLength={4000} required />
            </label>
            <div className={uiStyles.actions}>
              <button type="submit" className={uiStyles.primaryButton} disabled={create.isPending}>
                {tService('create')}
              </button>
            </div>
            {create.isError && <ErrorMessage error={create.error} />}
          </form>
        </details>
      )}
      <h2>{t('serviceHistory')}</h2>
      <QueryState query={history}>
        {(records) =>
          records.length ? (
            <DataTable columns={historyColumns} rows={records} />
          ) : (
            <p className={uiStyles.muted}>{t('noServiceHistory')}</p>
          )
        }
      </QueryState>
    </section>
  );
}
