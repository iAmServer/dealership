'use client';

import { hasPermission } from '@dealership/config';
import type { EscalationSettings, HandoffDepartment, StaffUser } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { personName } from '@/lib/format';

const DEPARTMENTS: HandoffDepartment[] = ['SALES', 'SERVICE', 'FINANCE', 'RECEPTION'];

/** Who receives each department's handoffs; each change saves at once. */
export function EscalationSettingsForm() {
  const t = useTranslations('Settings');
  const tDepartment = useTranslations('Enums.HandoffDepartment');
  const settings = useApiQuery<EscalationSettings>('/escalation/settings');
  const users = useApiQuery<StaffUser[]>('/users');
  const save = useApiMutation(['/escalation']);
  const staff = (users.data ?? []).filter(
    (u) => u.isActive && hasPermission(u.role, 'conversations:read'),
  );

  return (
    <section className={uiStyles.card}>
      <h2>{t('escalationTitle')}</h2>
      <p className={uiStyles.muted}>{t('escalationHint')}</p>
      <QueryState query={settings}>
        {({ assignees }) => (
          <div className={uiStyles.form}>
            {DEPARTMENTS.map((department) => (
              <label key={department} className={uiStyles.field}>
                <span>{tDepartment(department)}</span>
                <select
                  value={assignees[department] ?? ''}
                  onChange={(e) =>
                    save.mutate({
                      method: 'PUT',
                      path: '/escalation/settings',
                      body: { assignees: { [department]: e.target.value || null } },
                    })
                  }
                >
                  <option value="">{t('nobody')}</option>
                  {staff.map((user) => (
                    <option key={user.id} value={user.id}>
                      {personName(user)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </QueryState>
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
