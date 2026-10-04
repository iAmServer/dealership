'use client';

import type { ConversationMessage } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useFormat } from '@/hooks/useFormat';
import styles from './conversations.module.scss';

/** The tool name and outcome stored with a tool message: `{"tool","ok","errorCode"}`. */
function toolOutcome(content: string): { tool: string; ok: boolean } {
  try {
    const parsed = JSON.parse(content) as { tool?: string; ok?: boolean };
    return { tool: parsed.tool ?? '?', ok: parsed.ok !== false };
  } catch {
    return { tool: '?', ok: true };
  }
}

/** Customer, assistant and team messages, with the assistant's tool calls as small notes. */
export function Transcript({ messages }: { messages: ConversationMessage[] }) {
  const t = useTranslations('Conversations');
  const format = useFormat();
  return (
    <section className={styles.transcript} aria-label={t('transcript')}>
      {messages.map((m) => {
        if (m.role === 'TOOL') {
          const { tool, ok } = toolOutcome(m.content);
          return (
            <p key={m.id} className={styles.tool}>
              {ok ? t('toolUsed', { tool }) : t('toolFailed', { tool })}
            </p>
          );
        }
        return (
          <article key={m.id} className={styles.message} data-role={m.role}>
            <header>
              <strong>{t(`role${m.role}`)}</strong>
              <time dateTime={m.createdAt}>{format.time(m.createdAt)}</time>
            </header>
            <p>{m.content}</p>
          </article>
        );
      })}
    </section>
  );
}
