'use client';

import { LEAD_ASSIGNEE_ROLES, LEAD_STATUS_TRANSITIONS } from '@dealership/config';
import type { AuthUser, LeadListItem } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useAuthStore } from '@/lib/auth-store';
import { personName } from '@/lib/format';

/**
 * Status changes follow LEAD_STATUS_TRANSITIONS; managers assign anyone in sales,
 * everyone else can only take or release a lead. The API enforces the same rules.
 */
export function LeadActions({ lead }: { lead: LeadListItem }) {
  const t = useTranslations('Leads');
  const tStatus = useTranslations('Enums.LeadStatus');
  const canAssign = useCan('leads:assign');
  const canListUsers = useCan('users:read');
  const canAssignOthers = canAssign && canListUsers;
  const me = useAuthStore((state) => state.user?.id);
  const update = useApiMutation([`/leads`]);
  const users = useApiQuery<AuthUser[]>('/users', undefined, { enabled: canAssignOthers });
  const next = LEAD_STATUS_TRANSITIONS[lead.status];
  const patch = (body: Record<string, unknown>) =>
    update.mutate({ method: 'PATCH', path: `/leads/${encodeURIComponent(lead.id)}`, body });
  const salesUsers = (users.data ?? []).filter((u) =>
    (LEAD_ASSIGNEE_ROLES as readonly string[]).includes(u.role),
  );

  return (
    <section className={uiStyles.card}>
      <h2>{t('actions')}</h2>
      <div className={uiStyles.form}>
        {next.length ? (
          <label className={uiStyles.field}>
            <span>{t('changeStatus')}</span>
            <select value="" onChange={(e) => e.target.value && patch({ status: e.target.value })}>
              <option value="">—</option>
              {next.map((status) => (
                <option key={status} value={status}>
                  {tStatus(status)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className={uiStyles.muted}>{t('finalStatus')}</p>
        )}
        {canAssignOthers ? (
          <label className={uiStyles.field}>
            <span>{t('assignTo')}</span>
            <select
              value={lead.assignedUser?.id ?? ''}
              onChange={(e) => patch({ assignedUserId: e.target.value || null })}
            >
              <option value="">{t('unassigned')}</option>
              {salesUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {personName(user)}
                </option>
              ))}
            </select>
          </label>
        ) : lead.assignedUser?.id === me ? (
          <button
            type="button"
            className={uiStyles.secondaryButton}
            onClick={() => patch({ assignedUserId: null })}
          >
            {t('unassignMe')}
          </button>
        ) : (
          !lead.assignedUser && (
            <button
              type="button"
              className={uiStyles.secondaryButton}
              onClick={() => patch({ assignedUserId: me })}
            >
              {t('assignToMe')}
            </button>
          )
        )}
      </div>
      {update.isError && <ErrorMessage error={update.error} />}
    </section>
  );
}
