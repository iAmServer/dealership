import type { ReactNode } from 'react';
import styles from './ui.module.scss';

export function DetailList({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className={styles.detailList}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
