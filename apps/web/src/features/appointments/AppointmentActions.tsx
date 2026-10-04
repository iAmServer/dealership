'use client';

import { APPOINTMENT_OUTCOME_TRANSITIONS } from '@dealership/config';
import type { AppointmentListItem, AppointmentOutcome } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useCan } from '@/hooks/useCan';
import { SlotPicker } from './SlotPicker';

const OUTCOME_LABEL: Record<AppointmentOutcome, 'confirm' | 'complete' | 'noShow'> = {
  CONFIRMED: 'confirm',
  COMPLETED: 'complete',
  NO_SHOW: 'noShow',
};
const ACTIVE = ['SCHEDULED', 'CONFIRMED'];

/** Outcomes, rescheduling and cancelling, for staff with `appointments:manage`. */
export function AppointmentActions({ appointment }: { appointment: AppointmentListItem }) {
  const t = useTranslations('Appointments');
  const canManage = useCan('appointments:manage');
  const [startsAt, setStartsAt] = useState('');
  const [reason, setReason] = useState('');
  const write = useApiMutation(['/appointments', '/customers']);
  if (!canManage) return null;
  if (!ACTIVE.includes(appointment.status)) return <p className={uiStyles.muted}>{t('final')}</p>;

  const path = `/appointments/${encodeURIComponent(appointment.id)}`;
  const reschedule = (event: FormEvent) => {
    event.preventDefault();
    write.mutate(
      { method: 'POST', path: `${path}/reschedule`, body: { startsAt } },
      { onSuccess: () => setStartsAt('') },
    );
  };

  return (
    <section className={uiStyles.card}>
      <h2>{t('actions')}</h2>
      <div className={uiStyles.actions}>
        {APPOINTMENT_OUTCOME_TRANSITIONS[appointment.status].map((status) => (
          <button
            key={status}
            type="button"
            className={uiStyles.secondaryButton}
            onClick={() =>
              write.mutate({ method: 'POST', path: `${path}/status`, body: { status } })
            }
          >
            {t(OUTCOME_LABEL[status])}
          </button>
        ))}
      </div>
      <form className={uiStyles.form} onSubmit={reschedule}>
        <SlotPicker type={appointment.type} value={startsAt} onChange={setStartsAt} />
        <div className={uiStyles.actions}>
          <button type="submit" className={uiStyles.primaryButton} disabled={!startsAt}>
            {t('reschedule')}
          </button>
        </div>
      </form>
      <form
        className={uiStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          write.mutate({
            method: 'POST',
            path: `${path}/cancel`,
            body: reason.trim() ? { reason: reason.trim() } : {},
          });
        }}
      >
        <label className={`${uiStyles.field} ${uiStyles.grow}`}>
          <span>{t('cancelReason')}</span>
          <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className={uiStyles.actions}>
          <button type="submit" className={uiStyles.dangerButton}>
            {t('cancel')}
          </button>
        </div>
      </form>
      {write.isError && <ErrorMessage error={write.error} />}
    </section>
  );
}
