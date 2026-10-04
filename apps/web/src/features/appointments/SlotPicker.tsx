'use client';

import type { AppointmentSlot, AppointmentType } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { addDays, format, parseISO, startOfDay } from 'date-fns';
import { useState } from 'react';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';

const today = () => format(new Date(), 'yyyy-MM-dd');

/** Pick a date, then one of the open times the dealership's schedule offers that day. */
export function SlotPicker({
  type,
  value,
  onChange,
}: {
  type: AppointmentType;
  value: string;
  onChange: (startsAt: string) => void;
}) {
  const t = useTranslations('Appointments');
  const format = useFormat();
  const [date, setDate] = useState(today);
  const from = startOfDay(parseISO(date));
  const to = addDays(from, 1);
  const slots = useApiQuery<AppointmentSlot[]>(
    '/appointments/availability',
    { type, from: from.toISOString(), to: to.toISOString() },
    { enabled: Boolean(date) },
  );

  return (
    <>
      <label className={uiStyles.field}>
        <span>{t('date')}</span>
        <input
          type="date"
          min={today()}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            onChange('');
          }}
          required
        />
      </label>
      <label className={uiStyles.field}>
        <span>{t('slot')}</span>
        <select value={value} onChange={(e) => onChange(e.target.value)} required>
          <option value="">
            {slots.data && !slots.data.length ? t('noSlots') : t('pickSlot')}
          </option>
          {(slots.data ?? []).map((slot) => (
            <option key={slot.startsAt} value={slot.startsAt}>
              {format.time(slot.startsAt)}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
