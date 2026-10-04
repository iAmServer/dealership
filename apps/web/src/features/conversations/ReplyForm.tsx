'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useCan } from '@/hooks/useCan';
import styles from './conversations.module.scss';

/** A staff reply; sending one takes the conversation over from the assistant. */
export function ReplyForm({ path }: { path: string }) {
  const t = useTranslations('Conversations');
  const canReply = useCan('conversations:manage');
  const [content, setContent] = useState('');
  const send = useApiMutation(['/conversations']);
  if (!canReply) return null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = content.trim();
    if (!text) return;
    send.mutate(
      { method: 'POST', path: `${path}/messages`, body: { content: text } },
      { onSuccess: () => setContent('') },
    );
  }

  return (
    <form className={styles.reply} onSubmit={onSubmit}>
      <h2>{t('reply')}</h2>
      <label className={uiStyles.field}>
        <span>{t('replyLabel')}</span>
        <textarea
          rows={3}
          maxLength={4000}
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
      </label>
      <div className={uiStyles.actions}>
        <button type="submit" className={uiStyles.primaryButton} disabled={send.isPending}>
          {t('send')}
        </button>
      </div>
      {send.isError && <ErrorMessage error={send.error} />}
    </form>
  );
}
