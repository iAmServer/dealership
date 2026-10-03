'use client';

import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import styles from './ui.module.scss';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
}

/** The first column links to the row's detail page when `rowHref` is given. */
export function DataTable<T extends { id: string }>({
  columns,
  rows,
  rowHref,
}: {
  columns: Column<T>[];
  rows: T[];
  rowHref?: (row: T) => string;
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((column, index) => (
                <td key={column.key} data-label={column.header}>
                  {index === 0 && rowHref ? (
                    <Link href={rowHref(row)}>{column.render(row)}</Link>
                  ) : (
                    column.render(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
