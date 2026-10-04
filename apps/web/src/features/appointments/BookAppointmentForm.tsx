'use client';

import type {
  AppointmentListItem,
  AppointmentType,
  CustomerDetail,
  Page,
  Vehicle,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useRouter } from '@/i18n/navigation';
import { vehicleName } from '@/lib/format';
import { SlotPicker } from './SlotPicker';

/** Books for one customer. Sales staff without `appointments:manage` can book test drives only. */
export function BookAppointmentForm({ customer }: { customer: CustomerDetail }) {
  const t = useTranslations('Appointments');
  const tType = useTranslations('Enums.AppointmentType');
  const router = useRouter();
  const canManage = useCan('appointments:manage');
  const types: AppointmentType[] = canManage
    ? ['SERVICE', 'TEST_DRIVE', 'SALES_VISIT']
    : ['TEST_DRIVE'];
  const [type, setType] = useState<AppointmentType>(types[0]!);
  const [startsAt, setStartsAt] = useState('');
  const inventory = useApiQuery<Page<Vehicle>>(
    '/vehicles',
    { status: 'AVAILABLE', pageSize: 100 },
    { enabled: type === 'TEST_DRIVE' },
  );
  const book = useApiMutation<AppointmentListItem>(['/appointments', '/customers']);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const optional = (name: string) => String(form.get(name) ?? '') || undefined;
    book.mutate(
      {
        method: 'POST',
        path: '/appointments',
        body: {
          customerId: customer.id,
          type,
          startsAt,
          vehicleId: type === 'TEST_DRIVE' ? optional('vehicleId') : undefined,
          customerVehicleId: type === 'SERVICE' ? optional('customerVehicleId') : undefined,
          notes: optional('notes'),
        },
      },
      { onSuccess: (appointment) => router.push(`/appointments/${appointment.id}`) },
    );
  }

  return (
    <form className={uiStyles.form} onSubmit={onSubmit}>
      <label className={uiStyles.field}>
        <span>{t('type')}</span>
        <select value={type} onChange={(e) => setType(e.target.value as AppointmentType)}>
          {types.map((value) => (
            <option key={value} value={value}>
              {tType(value)}
            </option>
          ))}
        </select>
      </label>
      <SlotPicker type={type} value={startsAt} onChange={setStartsAt} />
      {type === 'TEST_DRIVE' && (
        <label className={uiStyles.field}>
          <span>{t('inventoryVehicle')}</span>
          <select name="vehicleId" required>
            <option value="" />
            {(inventory.data?.items ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {vehicleName(v)} {v.stockNumber ? `(${v.stockNumber})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {type === 'SERVICE' && customer.vehicles.length > 0 && (
        <label className={uiStyles.field}>
          <span>{t('customerVehicle')}</span>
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
      <label className={`${uiStyles.field} ${uiStyles.grow}`}>
        <span>{t('notes')}</span>
        <input name="notes" maxLength={2000} />
      </label>
      <div className={uiStyles.actions}>
        <button
          type="submit"
          className={uiStyles.primaryButton}
          disabled={!startsAt || book.isPending}
        >
          {t('book')}
        </button>
      </div>
      {book.isError && <ErrorMessage error={book.error} />}
    </form>
  );
}
