'use client';

import { useSearchParams } from 'next/navigation';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import styles from './ui.module.scss';

export interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * Tabs whose choice lives in the URL (`?tab=`), so a tab can be linked to. Every panel
 * stays mounted, so switching tabs keeps what was typed in another one.
 */
export function Tabs({ tabs, label }: { tabs: Tab[]; label: string }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const prefix = useId();
  const list = useRef<HTMLDivElement>(null);
  const wanted = searchParams.get('tab');
  const active = tabs.find((tab) => tab.id === wanted) ?? tabs[0];

  function select(tab: Tab) {
    const next = new URLSearchParams(searchParams.toString());
    next.set('tab', tab.id);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  // Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern).
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const target = (moves[event.key]! + tabs.length) % tabs.length;
    select(tabs[target]!);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus();
  }

  return (
    <>
      <div className={styles.tabs} role="tablist" aria-label={label} ref={list}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${prefix}-${tab.id}-tab`}
            aria-controls={`${prefix}-${tab.id}`}
            aria-selected={tab === active}
            tabIndex={tab === active ? 0 : -1}
            className={styles.tab}
            onClick={() => select(tab)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${prefix}-${tab.id}`}
          aria-labelledby={`${prefix}-${tab.id}-tab`}
          hidden={tab !== active}
        >
          {tab.content}
        </div>
      ))}
    </>
  );
}
