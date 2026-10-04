'use client';

import type { LeadActivity } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { personName } from '@/lib/format';
import styles from './leads.module.scss';

/** The lead's history (newest first), with a note form for staff who manage leads. */
export function LeadActivityList({ leadId }: { leadId: string }) {
  const t = useTranslations('Leads');
  const tType = useTranslations('Enums.LeadActivityType');
  const tStatus = useTranslations('Enums.LeadStatus');
  const format = useFormat();
  const path = `/leads/${encodeURIComponent(leadId)}`;
  const query = useApiQuery<LeadActivity[]>(`${path}/activity`);
  const canManage = useCan('leads:manage');
  const [note, setNote] = useState('');
  const addNote = useApiMutation(['/leads']);

  const actor = (a: LeadActivity) =>
    a.actorType === 'AI' ? t('byAI') : a.actor ? personName(a.actor) : t('bySystem');
  const change = (a: LeadActivity) =>
    a.type === 'STATUS_CHANGED' || a.type === 'CREATED'
      ? [a.fromValue, a.toValue]
          .filter(Boolean)
          .map((s) => tStatus(s as never))
          .join(' → ')
      : (a.note ?? '');

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!note.trim()) return;
    addNote.mutate(
      { method: 'POST', path: `${path}/notes`, body: { note: note.trim() } },
      { onSuccess: () => setNote('') },
    );
  }

  return (
    <section className={uiStyles.card}>
      <h2>{t('activity')}</h2>
      {canManage && (
        <form className={uiStyles.form} onSubmit={onSubmit}>
          <label className={`${uiStyles.field} ${uiStyles.grow}`}>
            <span>{t('addNote')}</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className={uiStyles.actions}>
            <button type="submit" className={uiStyles.primaryButton} disabled={addNote.isPending}>
              {t('save')}
            </button>
          </div>
          {addNote.isError && <ErrorMessage error={addNote.error} />}
        </form>
      )}
      <QueryState query={query}>
        {(activities) =>
          activities.length ? (
            <ol className={styles.timeline}>
              {activities.map((a) => (
                <li key={a.id}>
                  <time dateTime={a.createdAt}>{format.dateTime(a.createdAt)}</time>
                  <strong>{tType(a.type)}</strong>
                  <span>{actor(a)}</span>
                  {change(a) && <p>{change(a)}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <p className={uiStyles.muted}>{t('noActivity')}</p>
          )
        }
      </QueryState>
    </section>
  );
}
