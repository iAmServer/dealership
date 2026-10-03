import type { ReactNode } from 'react';
import styles from './ui.module.scss';

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className={styles.pageHeader}>
      <h1>{title}</h1>
      {children}
    </header>
  );
}
