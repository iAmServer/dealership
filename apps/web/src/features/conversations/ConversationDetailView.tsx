'use client';

import type { ConversationDetail, MessageFeedback } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import { useApiQuery } from '@/hooks/useApiQuery';
import { FALLBACK_POLL_MS, useStaffEvents } from '@/hooks/useStaffEvents';
import { Link } from '@/i18n/navigation';
import { CONVERSATION_STATUS_TONE, personName } from '@/lib/format';
import styles from './conversations.module.scss';
import { CustomerPanel } from './CustomerPanel';
import { HandoffPanel } from './HandoffPanel';
import { InboxActions } from './InboxActions';
import { LiveIndicator } from './LiveIndicator';
import { ReplyForm } from './ReplyForm';
import { Transcript } from './Transcript';

export function ConversationDetailView({ id }: { id: string }) {
  const t = useTranslations('Conversations');
  const tCommon = useTranslations('Common');
  const tStatus = useTranslations('Enums.ConversationStatus');
  const live = useStaffEvents();
  const path = `/conversations/${encodeURIComponent(id)}`;
  const query = useApiQuery<ConversationDetail>(path, undefined, {
    refetchInterval: live ? false : FALLBACK_POLL_MS,
  });
  // The signed-in person's own ratings of the assistant's replies (Stage 13.1).
  const feedback = useApiQuery<Record<string, MessageFeedback>>(`${path}/feedback`);

  return (
    <QueryState query={query}>
      {(c) => (
        <>
          <PageHeader title={c.customer ? personName(c.customer) : t('visitor')}>
            <Badge tone={CONVERSATION_STATUS_TONE[c.status]}>{tStatus(c.status)}</Badge>
            <LiveIndicator live={live} />
            <Link href="/conversations">{tCommon('backToList')}</Link>
          </PageHeader>
          <p className={styles.state}>{t(`state${c.status}`)}</p>
          <div className={styles.layout}>
            <div className={styles.main}>
              <Transcript messages={c.messages} path={path} feedback={feedback.data} />
              {c.status !== 'CLOSED' && <ReplyForm path={path} />}
            </div>
            <aside className={styles.side}>
              <InboxActions conversation={c} path={path} />
              {c.handoffSummary !== undefined && <HandoffPanel conversation={c} />}
              <CustomerPanel conversation={c} />
            </aside>
          </div>
        </>
      )}
    </QueryState>
  );
}
