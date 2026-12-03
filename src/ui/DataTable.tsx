'use client';

import { Table } from '@astryxdesign/core/Table';
import type { ReactNode } from 'react';

export type DataColumn<T> = { key: string; header: string; render?: (row: T) => ReactNode };

export function DataTable<T extends Record<string, unknown>>({
  rows,
  columns,
  idKey,
}: {
  rows: T[];
  columns: DataColumn<T>[];
  idKey: keyof T & string;
}) {
  return (
    <Table
      data={rows}
      idKey={idKey}
      hasHover
      columns={columns.map((c) => ({
        key: c.key,
        header: c.header,
        ...(c.render ? { renderCell: c.render } : {}),
      }))}
    />
  );
}
