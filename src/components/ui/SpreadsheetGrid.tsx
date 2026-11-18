import { type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref, useCallback, useRef } from 'react';
import { CopyCheck, Plus, Table2, Trash2 } from 'lucide-react';
import { parseSpreadsheetClipboard } from '../../core/automation/entryAutomation';

export interface UseSpreadsheetNavigationOptions {
  rowCount: number;
  onAddRow?: () => void;
  onFillDownCell?: (rowIndex: number, colKey: string) => void;
  onPasteRows?: (rows: string[][], startRow: number, startColKey: string) => void;
}

/**
 * Provides Excel/Sheets keyboard navigation (`ArrowUp`/`ArrowDown` vertical cell jumps,
 * `Enter` move-down or append row, `Alt+D` copy cell above) and multi-row TSV/CSV paste
 * over any table whose cell inputs carry `data-sheet-row` & `data-sheet-col`.
 */
export function useSpreadsheetNavigation({
  rowCount,
  onAddRow,
  onFillDownCell,
  onPasteRows,
}: UseSpreadsheetNavigationOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const focusCell = useCallback((row: number, colKey: string) => {
    window.requestAnimationFrame(() => {
      const root = containerRef.current ?? document;
      const target = root.querySelector<HTMLElement>(
        `[data-sheet-row="${row}"][data-sheet-col="${colKey}"]:not(:disabled)`,
      );
      if (target) {
        target.focus();
        if (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'date') {
          target.select();
        }
      }
    });
  }, []);

  const handleCellKeyDown = useCallback(
    (rowIndex: number, colKey: string, event: KeyboardEvent<HTMLElement>) => {
      const isSelect = event.currentTarget instanceof HTMLSelectElement;

      if (event.altKey && event.key.toLowerCase() === 'd' && rowIndex > 0 && onFillDownCell) {
        event.preventDefault();
        onFillDownCell(rowIndex, colKey);
        return;
      }

      if (event.key === 'ArrowUp' && (!isSelect || event.ctrlKey || event.altKey)) {
        if (rowIndex > 0) {
          event.preventDefault();
          focusCell(rowIndex - 1, colKey);
        }
        return;
      }

      if (event.key === 'ArrowDown' && (!isSelect || event.ctrlKey || event.altKey)) {
        if (rowIndex + 1 < rowCount) {
          event.preventDefault();
          focusCell(rowIndex + 1, colKey);
        }
        return;
      }

      if (event.key === 'Enter' && !(event.currentTarget instanceof HTMLTextAreaElement)) {
        if (event.currentTarget instanceof HTMLButtonElement) return;
        event.preventDefault();
        if (rowIndex + 1 < rowCount) {
          focusCell(rowIndex + 1, colKey);
        } else if (onAddRow) {
          onAddRow();
          focusCell(rowIndex + 1, colKey);
        }
      }
    },
    [focusCell, onAddRow, onFillDownCell, rowCount],
  );

  const handleCellPaste = useCallback(
    (rowIndex: number, colKey: string, event: ClipboardEvent<HTMLElement>) => {
      if (!onPasteRows) return;
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (!text.includes('\t') && !text.includes('\n')) return;
      const parsed = parseSpreadsheetClipboard(text);
      if (parsed.length === 0) return;
      event.preventDefault();
      onPasteRows(parsed, rowIndex, colKey);
    },
    [onPasteRows],
  );

  return { containerRef, focusCell, handleCellKeyDown, handleCellPaste };
}

export interface SpreadsheetGridProps {
  title?: string;
  subtitle?: string;
  locale?: string;
  toolbarLeft?: ReactNode;
  toolbarRight?: ReactNode;
  children: ReactNode;
  containerRef?: Ref<HTMLDivElement>;
  onAddRow?: () => void;
  addRowLabel?: string;
  onAddMultipleRows?: (count: number) => void;
  pasteHint?: string;
  footerRight?: ReactNode;
  className?: string;
}

export function SpreadsheetGrid({
  title,
  subtitle,
  locale = 'en-BD',
  toolbarLeft,
  toolbarRight,
  children,
  containerRef,
  onAddRow,
  addRowLabel,
  onAddMultipleRows,
  pasteHint,
  footerRight,
  className = '',
}: SpreadsheetGridProps) {
  const isBn = locale === 'bn-BD';

  return (
    <div ref={containerRef} className={`ql-sheet-container ${className}`}>
      {(title || toolbarLeft || toolbarRight || onAddRow) ? (
        <div className="ql-sheet-toolbar">
          <div className="flex flex-wrap items-center gap-2.5">
            {title ? (
              <div className="flex items-center gap-2">
                <Table2 size={15} className="text-ql-brand shrink-0" aria-hidden="true" />
                <div>
                  <span className="text-[13.5px] font-bold text-ql-ink">{title}</span>
                  {subtitle ? <span className="ml-2 text-[12px] text-ql-ink-muted">{subtitle}</span> : null}
                </div>
              </div>
            ) : null}
            {toolbarLeft}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {toolbarRight}
            {onAddRow ? (
              <button type="button" onClick={onAddRow} className="ql-btn ql-btn-secondary px-2.5 py-1.5 text-[12.5px]">
                <Plus size={13} aria-hidden="true" />
                {addRowLabel ?? (isBn ? 'সারি যোগ করুন' : 'Add row')}
              </button>
            ) : null}
            {onAddMultipleRows ? (
              <button
                type="button"
                onClick={() => onAddMultipleRows(5)}
                className="ql-btn ql-btn-ghost px-2 py-1.5 text-[12px]"
              >
                +5
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="ql-sheet-wrap">{children}</div>

      <div className="ql-sheet-footer">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{isBn ? 'Tab: পরের ঘর' : 'Tab: Next cell'}</span>
          <span>·</span>
          <span>{isBn ? '↑ / ↓ / Enter: সারি পরিবর্তন' : '↑ / ↓ / Enter: Move row'}</span>
          <span>·</span>
          <span>{pasteHint ?? (isBn ? 'Ctrl+V: Excel/Sheets পেস্ট' : 'Ctrl+V: Multi-row Excel paste')}</span>
          <span>·</span>
          <span>{isBn ? 'Alt+D: উপরের মান কপি' : 'Alt+D: Copy cell above'}</span>
        </span>
        {footerRight ? <div className="flex items-center gap-2">{footerRight}</div> : null}
      </div>
    </div>
  );
}

export function SheetRemoveButton({
  onClick,
  disabled,
  label = 'Remove row',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="grid h-8 w-8 mx-auto place-items-center rounded-md text-ql-ink-subtle transition-colors hover:bg-ql-danger-soft hover:text-ql-danger disabled:opacity-35 disabled:pointer-events-none"
    >
      <Trash2 size={13} aria-hidden="true" />
    </button>
  );
}

export function SheetAutoChip({
  label,
  onApply,
  title,
}: {
  label: string;
  onApply?: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onApply}
      title={title ?? label}
      className="inline-flex items-center gap-1 rounded bg-ql-accent-soft px-1.5 py-0.5 text-[12px] font-semibold text-ql-accent transition-colors hover:bg-ql-accent hover:text-ql-ink-inverse"
    >
      <CopyCheck size={11} aria-hidden="true" />
      {label}
    </button>
  );
}
