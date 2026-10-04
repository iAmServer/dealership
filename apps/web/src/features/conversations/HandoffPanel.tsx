'use client';

import type { ConversationDetail, HandoffSummary } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { DetailList } from '@/components/ui/DetailList';
import uiStyles from '@/components/ui/ui.module.scss';
import styles from './conversations.module.scss';

/** The structured summary the assistant wrote for staff (SPEC §27). */
export function HandoffPanel({ conversation }: { conversation: ConversationDetail }) {
  const t = useTranslations('Conversations');
  const tReason = useTranslations('Enums.HandoffReason');
  const tDepartment = useTranslations('Enums.HandoffDepartment');
  const summary = conversation.handoffSummary as Partial<HandoffSummary>;
  const collected = Object.entries(summary.informationCollected ?? {});

  return (
    <section className={uiStyles.card}>
      <h2>{t('handoff')}</h2>
      <DetailList
        items={[
          [t('reason'), summary.reason ? tReason(summary.reason) : '—'],
          [
            t('department'),
            summary.recommendedDepartment ? tDepartment(summary.recommendedDepartment) : '—',
          ],
          [t('summary'), summary.conversationSummary ?? '—'],
        ]}
      />
      {collected.length > 0 && (
        <>
          <h3>{t('collected')}</h3>
          <pre className={styles.collected}>
            {JSON.stringify(summary.informationCollected, null, 2)}
          </pre>
        </>
      )}
    </section>
  );
}
