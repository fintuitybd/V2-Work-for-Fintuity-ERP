import * as Popover from '@radix-ui/react-popover';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Columns3, RotateCw } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

export type DataGridSortDirection = 'asc' | 'desc';

export interface DataGridSort {
  columnId: string;
  direction: DataGridSortDirection;
}

export interface DataGridColumn<T> {
  id: string;
  header: string;
  headerLabel?: ReactNode;
  accessor?: (row: T, index: number) => string | number | bigint | boolean | null | undefined;
  cell: (row: T, index: number) => ReactNode;
  align?: 'start' | 'end' | 'center';
  numeric?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | bigint | boolean | Date | null | undefined;
  hideable?: boolean;
  defaultVisible?: boolean;
  width?: string;
  headerClassName?: string;
  cellClassName?: string;
}

export interface DataGridProps<T> {
  columns: readonly DataGridColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T, index: number) => string;
  ariaLabel?: string;
  rowHeight?: number;
  containerHeight?: number;
  loading?: boolean;
  skeletonRowCount?: number;
  error?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  sort?: DataGridSort | null;
  defaultSort?: DataGridSort | null;
  onSortChange?: (nextSort: DataGridSort | null) => void;
  manualSorting?: boolean;
  selectable?: boolean;
  selectedRowKeys?: ReadonlySet<string>;
  onSelectedRowKeysChange?: (nextKeys: Set<string>) => void;
  bulkActions?: ReactNode;
  onRowOpen?: (row: T, index: number) => void;
  filterBar?: ReactNode;
  showColumnToggle?: boolean;
  columnsLabel?: string;
  columnsButtonLabel?: string;
  selectionCountLabel?: (count: number) => string;
  clearSelectionLabel?: string;
  selectAllRowsLabel?: string;
  selectRowLabel?: (rowNumber: number) => string;
  defaultColumnsMenuOpen?: boolean;
  columnsMenuPortal?: boolean;
  className?: string;
}

const GRID_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const INTERACTIVE_ELEMENT_SELECTOR =
  'button, a, input, select, textarea, label, [contenteditable="true"], [role="button"], [role="combobox"], [role="checkbox"], [role="menuitem"]';

/**
 * Returns true when an interaction originated inside an interactive cell control
 * (other than the grid row itself) so row click and keyboard handlers do not hijack it.
 */
export function shouldIgnoreRowInteraction(target: EventTarget | null): boolean {
  const candidate = target as (EventTarget & { closest?: (selector: string) => Element | null }) | null;
  if (!candidate || typeof candidate.closest !== 'function') return false;
  const matched = candidate.closest(INTERACTIVE_ELEMENT_SELECTOR);
  if (!matched) return false;
  if (typeof matched.getAttribute === 'function' && matched.getAttribute('role') === 'row') {
    return false;
  }
  return true;
}

/**
 * Computes the next focused row index for keyboard navigation inside DataGrid.
 */
export function computeNextRowIndex(currentIndex: number, key: string, rowCount: number): number {
  if (rowCount <= 0) return -1;
  const maxIndex = rowCount - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return maxIndex;
  if (key === 'ArrowDown') {
    if (currentIndex < 0) return 0;
    return Math.min(maxIndex, currentIndex + 1);
  }
  if (key === 'ArrowUp') {
    if (currentIndex < 0) return 0;
    return Math.max(0, currentIndex - 1);
  }
  return Math.max(0, Math.min(maxIndex, currentIndex));
}

/**
 * Immutably toggles a single row key in the selection set.
 */
export function toggleRowSelection(selectedKeys: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(selectedKeys);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

/**
 * Immutably selects or clears all visible row keys while preserving off-screen selections.
 */
export function toggleAllVisibleSelection(
  selectedKeys: ReadonlySet<string>,
  visibleKeys: readonly string[],
): Set<string> {
  const next = new Set(selectedKeys);
  if (visibleKeys.length === 0) return next;
  const allVisibleSelected = visibleKeys.every((key) => next.has(key));
  if (allVisibleSelected) {
    for (const key of visibleKeys) {
      next.delete(key);
    }
  } else {
    for (const key of visibleKeys) {
      next.add(key);
    }
  }
  return next;
}

/**
 * Filters columns based on hidden column IDs while always keeping non-hideable columns visible.
 */
export function resolveVisibleColumns<T>(
  columns: readonly DataGridColumn<T>[],
  hiddenColumnIds: ReadonlySet<string>,
): DataGridColumn<T>[] {
  return columns.filter((col) => col.hideable === false || !hiddenColumnIds.has(col.id));
}

const SIGNED_INT_PATTERN = /^[+-]?\d+$/;
const SIGNED_DECIMAL_PATTERN = /^[+-]?\d+\.\d+$/;

function extractSortPrimitive<T>(
  row: T,
  index: number,
  column: DataGridColumn<T>,
): string | number | bigint | boolean | Date | null | undefined {
  if (column.sortValue) return column.sortValue(row);
  if (column.accessor) return column.accessor(row, index);
  if (row != null && typeof row === 'object' && Object.prototype.hasOwnProperty.call(row, column.id)) {
    return (row as Record<string, unknown>)[column.id] as
      | string
      | number
      | bigint
      | boolean
      | Date
      | null
      | undefined;
  }
  return undefined;
}

function isMissingSortValue(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === 'number' && Number.isNaN(value)) return true;
  if (value instanceof Date && Number.isNaN(value.getTime())) return true;
  return false;
}

function toExactInteger(value: string | number | bigint): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? BigInt(value) : null;
  }
  const trimmed = value.trim();
  return SIGNED_INT_PATTERN.test(trimmed) ? BigInt(trimmed) : null;
}

function toFiniteDecimal(value: string | number): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const trimmed = value.trim();
  if (!SIGNED_DECIMAL_PATTERN.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Deterministically sorts DataGrid rows by column definition and direction.
 * Handles signed numeric strings, bigint minor units, and invalid Date/NaN safely.
 */
export function sortGridRows<T>(
  rows: readonly T[],
  columns: readonly DataGridColumn<T>[],
  sort: DataGridSort | null,
): T[] {
  if (!sort) return [...rows];
  const column = columns.find((col) => col.id === sort.columnId);
  if (!column) return [...rows];

  const factor = sort.direction === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({
      row,
      value: extractSortPrimitive(row, index, column),
    }))
    .sort((a, b) => {
      const av = a.value;
      const bv = b.value;
      const aMissing = isMissingSortValue(av);
      const bMissing = isMissingSortValue(bv);
      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;

      if (av instanceof Date && bv instanceof Date) {
        return (av.getTime() - bv.getTime()) * factor;
      }

      if (typeof av === 'boolean' && typeof bv === 'boolean') {
        return (Number(av) - Number(bv)) * factor;
      }

      if (
        (typeof av === 'bigint' || typeof av === 'number' || typeof av === 'string') &&
        (typeof bv === 'bigint' || typeof bv === 'number' || typeof bv === 'string')
      ) {
        const ai = toExactInteger(av);
        const bi = toExactInteger(bv);
        if (ai !== null && bi !== null) {
          return (ai < bi ? -1 : ai > bi ? 1 : 0) * factor;
        }
        const ad = typeof av === 'bigint' ? Number(av) : toFiniteDecimal(av) ?? toExactInteger(av);
        const bd = typeof bv === 'bigint' ? Number(bv) : toFiniteDecimal(bv) ?? toExactInteger(bv);
        if (ad !== null && bd !== null) {
          const an = Number(ad);
          const bn = Number(bd);
          if (Number.isFinite(an) && Number.isFinite(bn)) {
            return (an < bn ? -1 : an > bn ? 1 : 0) * factor;
          }
        }
      }

      return GRID_COLLATOR.compare(String(av), String(bv)) * factor;
    })
    .map((entry) => entry.row);
}

/**
 * Virtualized, keyboard-navigable, dense Precision OS V3 data grid.
 */
export function DataGrid<T>({
  columns,
  rows,
  getRowKey,
  ariaLabel = 'Data grid',
  rowHeight = 40,
  containerHeight = 480,
  loading = false,
  skeletonRowCount = 8,
  error = null,
  onRetry,
  retryLabel = 'Retry',
  emptyTitle = 'No records found',
  emptyDescription,
  emptyAction,
  sort: controlledSort,
  defaultSort = null,
  onSortChange,
  manualSorting = false,
  selectable = false,
  selectedRowKeys: controlledSelectedKeys,
  onSelectedRowKeysChange,
  bulkActions,
  onRowOpen,
  filterBar,
  showColumnToggle = true,
  columnsLabel = 'Visible columns',
  columnsButtonLabel = 'Columns',
  selectionCountLabel = (count) => `${count} selected`,
  clearSelectionLabel = 'Clear',
  selectAllRowsLabel = 'Select all visible rows',
  selectRowLabel = (rowNumber) => `Select row ${rowNumber}`,
  defaultColumnsMenuOpen = false,
  columnsMenuPortal = true,
  className = '',
}: DataGridProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [internalSort, setInternalSort] = useState<DataGridSort | null>(defaultSort);
  const activeSort = controlledSort !== undefined ? controlledSort : internalSort;

  const [internalSelectedKeys, setInternalSelectedKeys] = useState<Set<string>>(() => new Set());
  const activeSelectedKeys = controlledSelectedKeys ?? internalSelectedKeys;

  const [hiddenColumnIds, setHiddenColumnIds] = useState<Set<string>>(() => {
    const initialHidden = new Set<string>();
    for (const col of columns) {
      if (col.hideable !== false && col.defaultVisible === false) {
        initialHidden.add(col.id);
      }
    }
    return initialHidden;
  });

  const [activeRowIndex, setActiveRowIndex] = useState<number>(0);

  const visibleColumns = useMemo(
    () => resolveVisibleColumns(columns, hiddenColumnIds),
    [columns, hiddenColumnIds],
  );

  const sortedRows = useMemo(
    () => (manualSorting ? [...rows] : sortGridRows(rows, columns, activeSort)),
    [rows, columns, activeSort, manualSorting],
  );

  const effectiveActiveRowIndex =
    sortedRows.length === 0 ? -1 : Math.min(Math.max(activeRowIndex, 0), sortedRows.length - 1);

  const visibleRowKeys = useMemo(
    () => sortedRows.map((row, index) => getRowKey(row, index)),
    [sortedRows, getRowKey],
  );

  const selectedVisibleCount = useMemo(
    () => visibleRowKeys.filter((key) => activeSelectedKeys.has(key)).length,
    [visibleRowKeys, activeSelectedKeys],
  );

  const allVisibleSelected = visibleRowKeys.length > 0 && selectedVisibleCount === visibleRowKeys.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const rowVirtualizer = useVirtualizer({
    count: sortedRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 6,
    initialRect: { width: 1200, height: containerHeight },
  });

  const gridTemplateColumns = useMemo(() => {
    const columnTracks = visibleColumns.map((col) =>
      col.width ?? (col.numeric ? 'minmax(110px, 0.8fr)' : 'minmax(140px, 1fr)'),
    );
    return selectable ? ['44px', ...columnTracks].join(' ') : columnTracks.join(' ');
  }, [visibleColumns, selectable]);

  const updateSelectedKeys = useCallback(
    (nextKeys: Set<string>) => {
      if (controlledSelectedKeys === undefined) {
        setInternalSelectedKeys(nextKeys);
      }
      onSelectedRowKeysChange?.(nextKeys);
    },
    [controlledSelectedKeys, onSelectedRowKeysChange],
  );

  const handleSortClick = (columnId: string) => {
    let nextSort: DataGridSort | null;
    if (!activeSort || activeSort.columnId !== columnId) {
      nextSort = { columnId, direction: 'asc' };
    } else if (activeSort.direction === 'asc') {
      nextSort = { columnId, direction: 'desc' };
    } else {
      nextSort = null;
    }

    if (controlledSort === undefined) {
      setInternalSort(nextSort);
    }
    onSortChange?.(nextSort);
  };

  const handleToggleColumn = (columnId: string) => {
    setHiddenColumnIds((prev) => {
      const next = new Set(prev);
      if (next.has(columnId)) {
        next.delete(columnId);
      } else {
        next.add(columnId);
      }
      return next;
    });
  };

  const focusRowAtIndex = (nextIndex: number) => {
    if (nextIndex < 0) return;
    setActiveRowIndex(nextIndex);
    rowVirtualizer.scrollToIndex(nextIndex, { align: 'auto' });
    const rowEl = scrollRef.current?.querySelector<HTMLElement>(`[data-row-index="${nextIndex}"]`);
    if (rowEl) {
      rowEl.focus();
    } else if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        scrollRef.current?.querySelector<HTMLElement>(`[data-row-index="${nextIndex}"]`)?.focus();
      });
    }
  };

  const handleGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (loading || error || sortedRows.length === 0) return;

    const targetEl = event.target as (EventTarget & { closest?: (selector: string) => Element | null }) | null;
    const inColumnHeader =
      targetEl !== null &&
      typeof targetEl.closest === 'function' &&
      targetEl.closest('[role="columnheader"]') !== null;

    if (inColumnHeader) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusRowAtIndex(0);
      }
      return;
    }

    if (shouldIgnoreRowInteraction(event.target)) return;

    const inRow =
      targetEl !== null &&
      typeof targetEl.closest === 'function' &&
      targetEl.closest('[role="row"]') !== null;
    if (!inRow) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const nextIndex = computeNextRowIndex(effectiveActiveRowIndex, event.key, sortedRows.length);
      focusRowAtIndex(nextIndex);
      return;
    }

    if (event.key === 'Enter' && effectiveActiveRowIndex >= 0 && effectiveActiveRowIndex < sortedRows.length) {
      event.preventDefault();
      onRowOpen?.(sortedRows[effectiveActiveRowIndex], effectiveActiveRowIndex);
      return;
    }

    if (event.key === ' ' && selectable && effectiveActiveRowIndex >= 0 && effectiveActiveRowIndex < sortedRows.length) {
      event.preventDefault();
      const rowKey = getRowKey(sortedRows[effectiveActiveRowIndex], effectiveActiveRowIndex);
      updateSelectedKeys(toggleRowSelection(activeSelectedKeys, rowKey));
    }
  };

  const virtualRows = rowVirtualizer.getVirtualItems();
  const hasToolbar = Boolean(filterBar) || showColumnToggle;
  const totalSelectedCount = activeSelectedKeys.size;

  const resolvedColumnsLabel = columnsLabel ?? 'Visible columns';

  const columnsPopoverContent = (
    <Popover.Content
      align="end"
      sideOffset={6}
      aria-label={resolvedColumnsLabel}
      className="z-50 w-56 rounded-ql-card border border-ql-border bg-ql-surface p-2 shadow-ql-popover outline-none [.hc_&]:border-2 [.hc_&]:border-ql-border-strong"
    >
      <p className="px-2 py-1 text-[12px] font-semibold leading-4 text-ql-ink-muted">
        {resolvedColumnsLabel}
      </p>
      <div className="mt-1 space-y-0.5">
        {columns.map((col) => {
          const isLocked = col.hideable === false;
          const isChecked = isLocked || !hiddenColumnIds.has(col.id);
          return (
            <label
              key={col.id}
              className={`flex items-center gap-2 rounded-ql-control px-2 py-1.5 text-[13px] leading-5 ${
                isLocked
                  ? 'cursor-not-allowed text-ql-ink-subtle'
                  : 'cursor-pointer text-ql-ink hover:bg-ql-surface-muted'
              }`}
            >
              <input
                type="checkbox"
                checked={isChecked}
                disabled={isLocked}
                onChange={() => handleToggleColumn(col.id)}
                className="h-4 w-4 rounded border-ql-border-strong text-ql-accent focus-visible:ring-2 focus-visible:ring-ql-focus"
              />
              <span className="truncate">{col.header}</span>
            </label>
          );
        })}
      </div>
    </Popover.Content>
  );

  return (
    <div
      className={`overflow-hidden rounded-ql-card border border-ql-border bg-ql-surface shadow-ql-card [.hc_&]:border-2 [.hc_&]:border-ql-border-strong ${className}`.trim()}
    >
      {hasToolbar ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border bg-ql-surface-muted px-3 py-2">
          <div className="min-w-0 flex-1">{filterBar}</div>
          {showColumnToggle ? (
            <Popover.Root defaultOpen={defaultColumnsMenuOpen}>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 text-[12px] font-semibold leading-4 text-ql-ink-muted transition-colors duration-[150ms] hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                >
                  <Columns3 size={14} aria-hidden="true" />
                  <span>{columnsButtonLabel}</span>
                </button>
              </Popover.Trigger>
              {columnsMenuPortal ? (
                <Popover.Portal>{columnsPopoverContent}</Popover.Portal>
              ) : (
                columnsPopoverContent
              )}
            </Popover.Root>
          ) : null}
        </div>
      ) : null}

      {selectable && totalSelectedCount > 0 ? (
        <div
          role="region"
          aria-label="Bulk selection actions"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-ql-border bg-ql-accent-soft px-4 py-2 text-[13px] leading-5 text-ql-ink"
        >
          <span className="font-semibold tabular-nums">{selectionCountLabel(totalSelectedCount)}</span>
          <div className="flex flex-wrap items-center gap-2">
            {bulkActions}
            <button
              type="button"
              onClick={() => updateSelectedKeys(new Set())}
              className="rounded-ql-control border border-ql-border bg-ql-surface px-2.5 py-1 text-[12px] font-semibold leading-4 text-ql-ink transition-colors duration-[150ms] hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
            >
              {clearSelectionLabel}
            </button>
          </div>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        style={{ maxHeight: `${containerHeight}px` }}
        className="overflow-auto [container-type:inline-size]"
        onKeyDown={handleGridKeyDown}
      >
        <div
          role="grid"
          aria-label={ariaLabel}
          aria-rowcount={
            loading ? 1 + skeletonRowCount : error || sortedRows.length === 0 ? 2 : 1 + sortedRows.length
          }
          aria-colcount={visibleColumns.length + (selectable ? 1 : 0)}
          className="w-max min-w-full"
        >
          <div
            role="rowgroup"
            className="sticky top-0 z-10 border-b border-ql-border bg-ql-surface-muted text-[12px] font-semibold leading-4 text-ql-ink-muted"
          >
            <div
              role="row"
              aria-rowindex={1}
              style={{ gridTemplateColumns }}
              className="grid items-center"
            >
              {selectable ? (
                <div
                  role="columnheader"
                  className="flex h-10 items-center justify-center ps-3 pe-2"
                >
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label={selectAllRowsLabel}
                    checked={allVisibleSelected}
                    aria-checked={allVisibleSelected ? 'true' : someVisibleSelected ? 'mixed' : 'false'}
                    onChange={() =>
                      updateSelectedKeys(toggleAllVisibleSelection(activeSelectedKeys, visibleRowKeys))
                    }
                    className="h-4 w-4 rounded border-ql-border-strong text-ql-accent focus-visible:ring-2 focus-visible:ring-ql-focus"
                  />
                </div>
              ) : null}
              {visibleColumns.map((col) => {
                const align = col.align ?? (col.numeric ? 'end' : 'start');
                const alignClass =
                  align === 'end' ? 'justify-end text-end' : align === 'center' ? 'justify-center text-center' : 'justify-start text-start';
                const isSorted = col.sortable && activeSort?.columnId === col.id;
                const ariaSort = col.sortable
                  ? isSorted
                    ? activeSort.direction === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;
                const SortIcon = !isSorted ? ArrowUpDown : activeSort.direction === 'asc' ? ArrowUp : ArrowDown;

                return (
                  <div
                    key={col.id}
                    role="columnheader"
                    aria-sort={ariaSort}
                    className={`flex h-10 min-w-0 items-center ps-3 pe-3 ${alignClass} ${col.headerClassName ?? ''}`.trim()}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSortClick(col.id)}
                        className={`inline-flex min-w-0 items-center gap-1.5 rounded-ql-control py-1 font-semibold transition-colors duration-[150ms] hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                          align === 'end' ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <span className="truncate">{col.headerLabel ?? col.header}</span>
                        <SortIcon
                          size={13}
                          aria-hidden="true"
                          className={`shrink-0 ${isSorted ? 'text-ql-accent' : 'text-ql-ink-subtle'}`}
                        />
                      </button>
                    ) : (
                      <span className="truncate">{col.headerLabel ?? col.header}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {loading ? (
            <div role="rowgroup" aria-busy="true" className="divide-y divide-ql-border">
              {Array.from({ length: skeletonRowCount }, (_, rowIdx) => (
                <div
                  key={`skeleton-${rowIdx}`}
                  role="row"
                  aria-rowindex={rowIdx + 2}
                  style={{ gridTemplateColumns, height: `${rowHeight}px` }}
                  className="grid items-center"
                >
                  {selectable ? (
                    <div role="gridcell" className="flex items-center justify-center ps-3 pe-2">
                      <div className="ql-skeleton h-4 w-4" aria-hidden="true" />
                    </div>
                  ) : null}
                  {visibleColumns.map((col) => (
                    <div key={col.id} role="gridcell" className="ps-3 pe-3">
                      <div
                        className={`ql-skeleton h-4 ${col.numeric ? 'ms-auto w-20' : 'w-3/4'}`}
                        aria-hidden="true"
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : error ? (
            <div role="rowgroup">
              <div role="row" aria-rowindex={2} style={{ gridTemplateColumns }} className="grid">
                <div
                  role="gridcell"
                  style={{ gridColumn: '1 / -1' }}
                  className="sticky start-0 w-[min(100%,100cqw)] max-w-[100cqw] p-4"
                >
                  <div
                    role="alert"
                    className="flex max-w-full flex-wrap items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-danger-soft px-4 py-3 text-[13px] leading-5 text-[rgb(var(--ql-danger-ink))]"
                  >
                    <span className="inline-flex items-center gap-2 font-medium">
                      <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
                      <span>{error}</span>
                    </span>
                    {onRetry ? (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="inline-flex items-center gap-1.5 rounded-ql-control border border-current/25 bg-ql-surface px-3 py-1.5 text-[12px] font-semibold leading-4 text-[rgb(var(--ql-danger-ink))] transition-colors duration-[150ms] hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                      >
                        <RotateCw size={13} aria-hidden="true" />
                        <span>{retryLabel}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : sortedRows.length === 0 ? (
            <div role="rowgroup">
              <div role="row" aria-rowindex={2} style={{ gridTemplateColumns }} className="grid">
                <div
                  role="gridcell"
                  style={{ gridColumn: '1 / -1' }}
                  className="sticky start-0 w-[min(100%,100cqw)] max-w-[100cqw] px-6 py-10 text-center"
                >
                  <div className="mx-auto max-w-md space-y-1.5">
                    <p className="text-[14px] font-semibold leading-5 text-ql-ink">{emptyTitle}</p>
                    {emptyDescription ? (
                      <p className="text-[13px] leading-5 text-ql-ink-muted">{emptyDescription}</p>
                    ) : null}
                    {emptyAction ? <div className="pt-2">{emptyAction}</div> : null}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div
              role="rowgroup"
              style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
              className="relative w-full"
            >
              {virtualRows.map((virtualRow) => {
                const row = sortedRows[virtualRow.index];
                const rowKey = getRowKey(row, virtualRow.index);
                const isSelected = activeSelectedKeys.has(rowKey);
                const isActive = effectiveActiveRowIndex === virtualRow.index;

                return (
                  <div
                    key={rowKey}
                    role="row"
                    aria-rowindex={virtualRow.index + 2}
                    aria-selected={selectable ? isSelected : undefined}
                    data-row-index={virtualRow.index}
                    tabIndex={isActive ? 0 : -1}
                    onFocus={() => setActiveRowIndex(virtualRow.index)}
                    onClick={(event) => {
                      setActiveRowIndex(virtualRow.index);
                      if (shouldIgnoreRowInteraction(event.target)) return;
                      onRowOpen?.(row, virtualRow.index);
                    }}
                    style={{
                      gridTemplateColumns,
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className={`absolute inset-x-0 top-0 grid items-center border-b border-ql-border text-[13px] leading-5 text-ql-ink transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus ${
                      isSelected
                        ? 'bg-ql-accent-soft'
                        : 'bg-ql-surface hover:bg-ql-surface-muted'
                    } ${onRowOpen ? 'cursor-pointer' : ''}`}
                  >
                    {selectable ? (
                      <div
                        role="gridcell"
                        className="flex items-center justify-center ps-3 pe-2"
                      >
                        <input
                          type="checkbox"
                          aria-label={selectRowLabel(virtualRow.index + 1)}
                          checked={isSelected}
                          onChange={() =>
                            updateSelectedKeys(toggleRowSelection(activeSelectedKeys, rowKey))
                          }
                          className="h-4 w-4 rounded border-ql-border-strong text-ql-accent focus-visible:ring-2 focus-visible:ring-ql-focus"
                        />
                      </div>
                    ) : null}
                    {visibleColumns.map((col) => {
                      const align = col.align ?? (col.numeric ? 'end' : 'start');
                      const alignClass =
                        align === 'end' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
                      const numericClass = col.numeric ? 'ql-num tabular-nums' : '';

                      return (
                        <div
                          key={col.id}
                          role="gridcell"
                          className={`min-w-0 truncate ps-3 pe-3 ${alignClass} ${numericClass} ${col.cellClassName ?? ''}`.trim()}
                        >
                          {col.cell(row, virtualRow.index)}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default DataGrid;
