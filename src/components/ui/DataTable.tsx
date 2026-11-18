import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  align?: 'left' | 'right' | 'center';
  /** Right-align and apply tabular lining figures for monetary or quantity columns. */
  numeric?: boolean;
  /** Render cell content in monospace for codes, SKU identifiers, and document numbers. */
  mono?: boolean;
  sortable?: boolean;
  width?: string;
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableContainerProps {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  maxHeightClassName?: string;
  className?: string;
}

/**
 * Responsive horizontal scroll frame for Operate-mode `.ql-table` views.
 */
export function DataTableContainer({
  children,
  header,
  footer,
  maxHeightClassName = '',
  className = '',
}: DataTableContainerProps) {
  return (
    <div className={`overflow-hidden rounded-ql-card border border-ql-border bg-ql-surface shadow-ql-card ${className}`}>
      {header ? <div className="border-b border-ql-border px-4 py-3">{header}</div> : null}
      <div className={`overflow-x-auto ${maxHeightClassName}`}>{children}</div>
      {footer ? <div className="border-t border-ql-border px-4 py-3">{footer}</div> : null}
    </div>
  );
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T, index: number) => string;
  caption?: string;
  captionHidden?: boolean;
  ariaLabel?: string;
  loading?: boolean;
  loadingLabel?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  emptySlot?: ReactNode;
  sortKey?: string;
  sortDirection?: SortDirection;
  onSortChange?: (key: string, nextDirection: SortDirection) => void;
  onRowClick?: (row: T, index: number) => void;
  selectedRowKey?: string;
  maxHeightClassName?: string;
  header?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/**
 * Shared Quiet Ledger data table with accessible headers, sorting, tabular numbers, and mobile scroll.
 */
export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  caption,
  captionHidden = false,
  ariaLabel,
  loading = false,
  loadingLabel,
  emptyTitle,
  emptyDescription,
  emptyAction,
  emptySlot,
  sortKey,
  sortDirection = 'asc',
  onSortChange,
  onRowClick,
  selectedRowKey,
  maxHeightClassName = '',
  header,
  footer,
  className = '',
}: DataTableProps<T>) {
  const isBangla = typeof document !== 'undefined' && document.documentElement.lang === 'bn-BD';
  const resolvedLoadingLabel = loadingLabel ?? (isBangla ? 'সারি লোড হচ্ছে…' : 'Loading rows…');
  const resolvedEmptyTitle = emptyTitle ?? (isBangla ? 'কোনো রেকর্ড পাওয়া যায়নি' : 'No records found');

  const handleSort = (columnKey: string) => {
    if (!onSortChange) return;
    const nextDirection: SortDirection =
      sortKey === columnKey && sortDirection === 'asc' ? 'desc' : 'asc';
    onSortChange(columnKey, nextDirection);
  };

  return (
    <DataTableContainer
      header={header}
      footer={footer}
      maxHeightClassName={maxHeightClassName}
      className={className}
    >
      <table className="ql-table" aria-label={caption ? undefined : ariaLabel}>
        {caption ? <caption className={captionHidden ? 'sr-only' : undefined}>{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((col) => {
              const align = col.align ?? (col.numeric ? 'right' : 'left');
              const alignClass =
                align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
              const isSorted = col.sortable && sortKey === col.key;
              const ariaSort = col.sortable
                ? isSorted
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
                : undefined;
              const SortIcon = !isSorted ? ArrowUpDown : sortDirection === 'asc' ? ArrowUp : ArrowDown;

              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={ariaSort}
                  style={col.width ? { width: col.width } : undefined}
                  className={`${alignClass} ${col.headerClassName ?? ''}`}
                >
                  {col.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className={`inline-flex min-h-8 items-center gap-1.5 rounded-sm font-semibold transition-colors hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                        align === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      <span>{col.header}</span>
                      <SortIcon size={13} aria-hidden="true" className={isSorted ? 'text-ql-accent' : 'text-ql-ink-subtle'} />
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} className="py-8 text-center text-[13.5px] text-ql-ink-muted">
                <span className="inline-flex items-center gap-2" role="status" aria-live="polite">
                  <span className="ql-spinner" aria-hidden="true" />
                  {resolvedLoadingLabel}
                </span>
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="py-10 text-center">
                {emptySlot ?? (
                  <div className="mx-auto max-w-md space-y-1.5">
                    <p className="text-[14px] font-semibold text-ql-ink">{resolvedEmptyTitle}</p>
                    {emptyDescription ? <p className="text-[13px] text-ql-ink-muted">{emptyDescription}</p> : null}
                    {emptyAction ? <div className="pt-2">{emptyAction}</div> : null}
                  </div>
                )}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => {
              const rowKey = getRowKey(row, index);
              const selected = selectedRowKey !== undefined && selectedRowKey === rowKey;
              return (
                <tr
                  key={rowKey}
                  aria-selected={selected || undefined}
                  onClick={onRowClick ? () => onRowClick(row, index) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onRowClick(row, index);
                          }
                        }
                      : undefined
                  }
                  className={`${onRowClick ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus' : ''} ${
                    selected ? 'bg-ql-brand-soft/60' : ''
                  }`}
                >
                  {columns.map((col) => {
                    const align = col.align ?? (col.numeric ? 'right' : 'left');
                    const alignClass =
                      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
                    const numClass = col.numeric ? 'tabular-nums' : '';
                    const monoClass = col.mono ? 'ql-num text-[12.5px]' : '';
                    return (
                      <td
                        key={col.key}
                        data-numeric={col.numeric ? 'true' : undefined}
                        className={`${alignClass} ${numClass} ${monoClass} ${col.cellClassName ?? ''}`}
                      >
                        {col.render(row, index)}
                      </td>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </DataTableContainer>
  );
}

export default DataTable;
