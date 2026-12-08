import React from 'react';

export interface TableColumn<T> {
  key: string;
  header: string;
  width?: string;
  align?: 'left' | 'center' | 'right';
  render?: (value: unknown, row: T) => React.ReactNode;
}

export interface TableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  loading?: boolean;
  emptyMessage?: string;
  className?: string;
  keyExtractor?: (row: T) => string | number;
}

export function Table<T>({
  columns = [],
  data = [],
  loading = false,
  emptyMessage = 'No data available',
  className = '',
  keyExtractor = (row) =>
    String(
      (row as unknown as Record<string, unknown>).id ??
        (row as unknown as Record<string, unknown>).chunk_id ??
        (row as unknown as Record<string, unknown>).file_name ??
        '',
    ),
}: TableProps<T>) {
  if (loading) {
    return (
      <div className="table-wrapper">
        <div className="table-skeleton">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="skeleton-row">
              {columns.map((_, j) => <div key={j} className="skeleton-cell" />)}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="table-wrapper">
        <div className="table-empty">{emptyMessage}</div>
      </div>
    );
  }

  return (
    <div className={`table-wrapper ${className}`}>
      <table className="table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} style={{ width: col.width, textAlign: col.align }}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={keyExtractor(row)}>
              {columns.map((col) => (
                <td key={col.key} style={{ textAlign: col.align }}>
                  {col.render
                    ? col.render((row as unknown as Record<string, unknown>)[col.key], row)
                    : String((row as unknown as Record<string, unknown>)[col.key] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
