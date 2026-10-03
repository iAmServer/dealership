'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import styles from './ui.module.scss';

/** Applies the search after typing pauses, so each keystroke doesn't trigger a request. */
export function SearchInput({
  value,
  placeholder,
  onSearch,
}: {
  value: string | undefined;
  placeholder: string;
  onSearch: (value: string | undefined) => void;
}) {
  const t = useTranslations('Common');
  const [text, setText] = useState(value ?? '');
  const [syncedValue, setSyncedValue] = useState(value);
  // When the URL value changes (back button, cleared filter), show it in the box.
  if (value !== syncedValue) {
    setSyncedValue(value);
    setText(value ?? '');
  }
  useEffect(() => {
    if (text === (value ?? '')) return;
    const timer = setTimeout(() => onSearch(text.trim() || undefined), 300);
    return () => clearTimeout(timer);
  }, [text, value, onSearch]);

  return (
    <label className={`${styles.field} ${styles.grow}`}>
      <span>{t('search')}</span>
      <input
        type="search"
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
      />
    </label>
  );
}
