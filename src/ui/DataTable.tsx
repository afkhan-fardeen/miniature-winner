import type { ReactNode } from 'react';
import styles from './ui.module.css';

export type DataColumn<T> = { key: string; header: string; render?: (row: T) => ReactNode };

/** Plain semantic table (server or client). Sticky header, hover rows, scrolls inside its frame, and becomes stacked cards under 640 px. */
export function DataTable<T extends object>({
  rows,
  columns,
  idKey,
  label,
}: {
  rows: T[];
  columns: DataColumn<T>[];
  idKey: keyof T & string;
  label?: string;
}) {
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label={label ?? 'Data table'}>
      <table className={styles.dt}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String((r as Record<string, unknown>)[idKey])}>
              {columns.map((c) => (
                <td key={c.key} data-label={c.header}>
                  {c.render ? c.render(r) : ((r as Record<string, unknown>)[c.key] as ReactNode)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
