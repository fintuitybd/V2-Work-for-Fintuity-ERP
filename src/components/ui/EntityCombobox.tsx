import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface EntityComboboxOption {
  id?: string;
  value?: string;
  label: string;
  labelBn?: string | null;
  code?: string | null;
  badge?: string | null;
  sublabel?: string | null;
  meta?: string | null;
  tin?: string | null;
  bin?: string | null;
  hsCode?: string | null;
  disabled?: boolean;
}

export interface EntityComboboxProps {
  options: EntityComboboxOption[];
  value: string;
  onChange: (nextValue: string, option?: EntityComboboxOption) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  emptyMessage?: string;
  className?: string;
  inputClassName?: string;
  id?: string;
  'data-testid'?: string;
  'data-sheet-row'?: number;
  'data-sheet-col'?: number | string;
  onGridKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export function shouldForwardComboboxEnterToGrid(open: boolean, hasHighlightedOption: boolean): boolean {
  return !(open && hasHighlightedOption);
}

function getOptionKey(opt: EntityComboboxOption): string {
  return opt.id ?? opt.value ?? '';
}

export function EntityCombobox({
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  allowClear = true,
  compact = false,
  ariaLabel,
  emptyMessage,
  className = '',
  inputClassName = '',
  id,
  'data-testid': dataTestId,
  'data-sheet-row': dataSheetRow,
  'data-sheet-col': dataSheetCol,
  onGridKeyDown,
}: EntityComboboxProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuRect, setMenuRect] = useState<{ top: number; left: number; width: number; flipUp: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const isBangla = typeof document !== 'undefined' && document.documentElement.lang === 'bn-BD';
  const resolvedPlaceholder =
    placeholder ?? (isBangla ? 'কোড, নাম, BIN/TIN বা SKU দিয়ে খুঁজুন…' : 'Search by code, name, BIN/TIN or SKU…');
  const resolvedEmptyMessage =
    emptyMessage ?? (isBangla ? 'মিলে যাওয়া কোনো রেকর্ড পাওয়া যায়নি' : 'No matching records found');

  const selected = useMemo(
    () => options.find((opt) => getOptionKey(opt) === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return options.slice(0, 80);
    return options
      .filter((opt) => {
        const haystack = [
          opt.code,
          opt.label,
          opt.labelBn,
          opt.badge,
          opt.sublabel,
          opt.meta,
          opt.tin,
          opt.bin,
          opt.hsCode,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(trimmed);
      })
      .slice(0, 80);
  }, [options, query]);

  useEffect(() => {
    setHighlightIdx((idx) => (filtered.length === 0 ? 0 : Math.min(idx, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-option-index="${highlightIdx}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  useEffect(() => {
    if (!open || !compact) {
      setMenuRect(null);
      return;
    }
    const updatePosition = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const flipUp = typeof window !== 'undefined' && window.innerHeight - rect.bottom < 220 && rect.top > 240;
      setMenuRect({
        top: flipUp ? rect.top - 4 : rect.bottom + 4,
        left: Math.min(rect.left, Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 320)),
        width: Math.max(rect.width, 300),
        flipUp,
      });
    };
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, compact]);

  const selectOption = (opt: EntityComboboxOption) => {
    if (opt.disabled) return;
    onChange(getOptionKey(opt), opt);
    setQuery('');
    setOpen(false);
  };

  const displayValue = useMemo(() => {
    if (open) return query;
    if (!selected) return '';
    const primaryLabel = isBangla && selected.labelBn ? selected.labelBn : selected.label;
    return selected.code ? `${selected.code} — ${primaryLabel}` : primaryLabel;
  }, [isBangla, open, query, selected]);

  const activeOptionId =
    open && filtered.length > 0 && filtered[highlightIdx] ? `${listboxId}-opt-${highlightIdx}` : undefined;

  return (
    <div
      ref={containerRef}
      className={`relative ${className}`}
      data-testid={dataTestId}
      onBlur={(event) => {
        const nextFocus = event.relatedTarget as Node | null;
        if (nextFocus && containerRef.current?.contains(nextFocus)) return;
        window.setTimeout(() => {
          if (typeof document !== 'undefined' && containerRef.current?.contains(document.activeElement)) {
            return;
          }
          setOpen(false);
          setQuery('');
        }, 120);
      }}
    >
      <div className="relative flex items-center">
        {!compact ? (
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 text-ql-ink-subtle" />
        ) : null}
        <input
          id={id}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label={ariaLabel ?? resolvedPlaceholder}
          data-sheet-row={dataSheetRow}
          data-sheet-col={dataSheetCol}
          disabled={disabled}
          value={displayValue}
          placeholder={resolvedPlaceholder}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setHighlightIdx(0);
            }
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setHighlightIdx(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              if (!open && onGridKeyDown && !event.altKey) {
                setOpen(true);
                event.preventDefault();
                setHighlightIdx(0);
                return;
              }
              event.preventDefault();
              setOpen(true);
              setHighlightIdx((idx) => (filtered.length === 0 ? 0 : Math.min(idx + 1, filtered.length - 1)));
            } else if (event.key === 'ArrowUp') {
              if (!open && onGridKeyDown) {
                onGridKeyDown(event);
                return;
              }
              event.preventDefault();
              setHighlightIdx((idx) => Math.max(0, idx - 1));
            } else if (event.key === 'Home' && open && filtered.length > 0) {
              event.preventDefault();
              setHighlightIdx(0);
            } else if (event.key === 'End' && open && filtered.length > 0) {
              event.preventDefault();
              setHighlightIdx(filtered.length - 1);
            } else if (event.key === 'Enter' && open && filtered[highlightIdx]) {
              event.preventDefault();
              selectOption(filtered[highlightIdx]);
              if (shouldForwardComboboxEnterToGrid(open, Boolean(filtered[highlightIdx]))) {
                onGridKeyDown?.(event);
              }
            } else if (event.key === 'Escape' && open) {
              event.preventDefault();
              setOpen(false);
              setQuery('');
            } else if (onGridKeyDown && (!open || event.key === 'Tab' || event.altKey)) {
              if (event.key === 'Tab') setOpen(false);
              onGridKeyDown(event);
            }
          }}
          className={
            compact
              ? `ql-sheet-input ${selected && allowClear && !disabled ? 'pr-12' : 'pr-7'} ${inputClassName}`
              : `ql-input min-h-10 py-1.5 pl-9 ${selected && allowClear && !disabled ? 'pr-16' : 'pr-10'} text-[13.5px] ${inputClassName}`
          }
        />
        {selected && allowClear && !disabled ? (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange('');
              setQuery('');
              setOpen(true);
              inputRef.current?.focus();
            }}
            className={`absolute ${compact ? 'right-6 h-6 w-6' : 'right-8 h-7 w-7'} grid place-items-center rounded-ql-control text-ql-ink-subtle transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus`}
            aria-label={isBangla ? 'নির্বাচন মুছুন' : 'Clear selection'}
          >
            <X size={13} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setOpen((current) => !current);
            inputRef.current?.focus();
          }}
          className={`absolute ${compact ? 'right-0.5 h-6 w-6' : 'right-1.5 h-7 w-7'} grid place-items-center rounded-ql-control text-ql-ink-subtle transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:pointer-events-none`}
          aria-label={isBangla ? 'বিকল্প তালিকা দেখান বা লুকান' : 'Toggle options'}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </div>

      {open && !disabled ? (
        <ul
          id={listboxId}
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel ?? resolvedPlaceholder}
          style={
            compact && menuRect
              ? {
                  position: 'fixed',
                  top: menuRect.flipUp ? undefined : menuRect.top,
                  bottom: menuRect.flipUp && typeof window !== 'undefined' ? window.innerHeight - menuRect.top : undefined,
                  left: menuRect.left,
                  width: menuRect.width,
                  zIndex: 70,
                }
              : undefined
          }
          className={`${compact && menuRect ? '' : 'absolute z-50 mt-1 w-full'} max-h-64 overflow-y-auto rounded-ql-control border border-ql-border-strong bg-ql-surface p-1 shadow-ql-popover`}
        >
          {filtered.length === 0 ? (
            <li role="presentation" className="px-3 py-2.5 text-[12.5px] text-ql-ink-muted">
              {resolvedEmptyMessage}
            </li>
          ) : (
            filtered.map((opt, idx) => {
              const key = getOptionKey(opt);
              const isSelected = key === value;
              const isHighlighted = idx === highlightIdx;
              const optionLabel = isBangla && opt.labelBn ? opt.labelBn : opt.label;
              const secondaryMeta = [
                opt.sublabel,
                opt.meta,
                opt.bin ? `BIN: ${opt.bin}` : null,
                opt.tin ? `TIN: ${opt.tin}` : null,
                opt.hsCode ? `HS: ${opt.hsCode}` : null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <li
                  key={key || `${opt.label}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  data-option-index={idx}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={opt.disabled || undefined}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    selectOption(opt);
                  }}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-[13px] transition-colors ${
                    isHighlighted
                      ? 'bg-ql-brand-soft font-semibold text-ql-ink'
                      : 'text-ql-ink hover:bg-ql-surface-muted'
                  } ${opt.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate">
                      {isSelected ? <Check size={13} aria-hidden="true" className="shrink-0 text-ql-brand" /> : null}
                      {opt.code ? (
                        <span className="ql-num text-[12.5px] font-semibold text-ql-brand">{opt.code}</span>
                      ) : null}
                      {opt.code ? <span className="text-ql-ink-subtle" aria-hidden="true">—</span> : null}
                      <span className="truncate">{optionLabel}</span>
                    </div>
                    {secondaryMeta ? (
                      <p className="truncate text-[12px] text-ql-ink-muted">{secondaryMeta}</p>
                    ) : null}
                  </div>
                  {opt.badge ? (
                    <span className="ql-badge ql-badge-neutral shrink-0 text-[12px]">
                      {opt.badge}
                    </span>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}

export default EntityCombobox;
