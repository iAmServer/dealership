'use client';

import { LEARNING_CATEGORIES, MAX_FEEDBACK_COMMENT } from '@dealership/config';
import type {
  LearningCategory,
  MessageFeedback as Feedback,
  MessageFeedbackInput,
} from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useAuthStore } from '@/lib/auth-store';
import styles from './conversations.module.scss';

/**
 * Helpful / Not helpful under an assistant reply (Stage 13.1). "Not helpful" asks what went
 * wrong (optional); the learning scan turns it into signals. Dealership staff only.
 */
export function MessageFeedback({
  path,
  messageId,
  feedback,
}: {
  path: string;
  messageId: string;
  feedback?: Feedback;
}) {
  const t = useTranslations('Conversations');
  const tCategory = useTranslations('Enums.LearningCategory');
  const dealershipStaff = useAuthStore((state) => !!state.user?.dealershipId);
  const [explaining, setExplaining] = useState(false);
  const [reasons, setReasons] = useState<LearningCategory[]>(feedback?.reasons ?? []);
  const [comment, setComment] = useState(feedback?.comment ?? '');
  const save = useApiMutation<Feedback>([`${path}/feedback`]);
  if (!dealershipStaff) return null;
  const endpoint = `${path}/messages/${encodeURIComponent(messageId)}/feedback`;

  function rate(body: MessageFeedbackInput, onSuccess?: () => void) {
    save.mutate({ method: 'PUT', path: endpoint, body }, { onSuccess });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = comment.trim();
    rate({ rating: 'NOT_HELPFUL', reasons, ...(text && { comment: text }) }, () =>
      setExplaining(false),
    );
  }

  const toggle = (category: LearningCategory, on: boolean) =>
    setReasons((current) =>
      on ? [...current, category] : current.filter((value) => value !== category),
    );

  return (
    <div className={styles.feedback}>
      <div role="group" aria-label={t('feedbackLabel')} className={styles.feedbackButtons}>
        <button
          type="button"
          className={uiStyles.secondaryButton}
          aria-pressed={feedback?.rating === 'HELPFUL'}
          disabled={save.isPending}
          onClick={() => {
            setExplaining(false);
            rate({ rating: 'HELPFUL' });
          }}
        >
          {t('helpful')}
        </button>
        <button
          type="button"
          className={uiStyles.secondaryButton}
          aria-pressed={feedback?.rating === 'NOT_HELPFUL'}
          aria-expanded={explaining}
          disabled={save.isPending}
          onClick={() => {
            setReasons(feedback?.reasons ?? []);
            setComment(feedback?.comment ?? '');
            setExplaining(true);
          }}
        >
          {t('notHelpful')}
        </button>
      </div>
      {explaining && (
        <form className={styles.feedbackForm} onSubmit={onSubmit}>
          <fieldset>
            <legend>{t('feedbackReasons')}</legend>
            {LEARNING_CATEGORIES.map((category) => (
              <label key={category}>
                <input
                  type="checkbox"
                  checked={reasons.includes(category)}
                  onChange={(event) => toggle(category, event.target.checked)}
                />
                {tCategory(category)}
              </label>
            ))}
          </fieldset>
          <label className={uiStyles.field}>
            <span>{t('feedbackComment')}</span>
            <textarea
              rows={2}
              maxLength={MAX_FEEDBACK_COMMENT}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </label>
          <div className={uiStyles.actions}>
            <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
              {t('feedbackSave')}
            </button>
            <button
              type="button"
              className={uiStyles.secondaryButton}
              onClick={() => setExplaining(false)}
            >
              {t('feedbackCancel')}
            </button>
          </div>
        </form>
      )}
      {save.isError && <ErrorMessage error={save.error} />}
    </div>
  );
}
