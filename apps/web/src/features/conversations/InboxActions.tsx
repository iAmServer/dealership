'use client';

import type { AuthUser, ConversationDetail } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useAuthStore } from '@/lib/auth-store';
import { personName } from '@/lib/format';
import styles from './conversations.module.scss';

/** Take over, hand back, close and (for managers) assign. The API checks every rule again. */
export function InboxActions({
  conversation,
  path,
}: {
  conversation: ConversationDetail;
  path: string;
}) {
  const t = useTranslations('Conversations');
  const canManage = useCan('conversations:manage');
  const canListUsers = useCan('users:read');
  const me = useAuthStore((state) => state.user?.id);
  const write = useApiMutation(['/conversations']);
  const users = useApiQuery<AuthUser[]>('/users', undefined, { enabled: canListUsers });
  if (!canManage || conversation.status === 'CLOSED') return null;

  const post = (action: string) => write.mutate({ method: 'POST', path: `${path}/${action}` });
  const mine = conversation.status === 'HUMAN_ACTIVE' && conversation.assignedUser?.id === me;

  return (
    <section className={`${uiStyles.card} ${styles.actions}`}>
      {!mine && (
        <button type="button" className={uiStyles.primaryButton} onClick={() => post('take-over')}>
          {t('takeOver')}
        </button>
      )}
      {conversation.status !== 'ACTIVE' && (
        <button
          type="button"
          className={uiStyles.secondaryButton}
          onClick={() => post('hand-back')}
        >
          {t('handBack')}
        </button>
      )}
      <button type="button" className={uiStyles.dangerButton} onClick={() => post('close')}>
        {t('close')}
      </button>
      {canListUsers && users.data && (
        <label className={uiStyles.field}>
          <span>{t('assignTo')}</span>
          <select
            value={conversation.assignedUser?.id ?? ''}
            onChange={(event) =>
              write.mutate({
                method: 'PUT',
                path: `${path}/assignment`,
                body: { assignedUserId: event.target.value || null },
              })
            }
          >
            <option value="">{t('unassigned')}</option>
            {users.data.map((user) => (
              <option key={user.id} value={user.id}>
                {personName(user)}
              </option>
            ))}
          </select>
        </label>
      )}
      {write.isError && <ErrorMessage error={write.error} />}
    </section>
  );
}
