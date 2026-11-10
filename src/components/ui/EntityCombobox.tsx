import { useId, useMemo, useRef, useState } from 'react';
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
  ariaLabel?: string;
  emptyMessage?: string;
  className?: string;
  id?: string;
  'data-testid'?: string;
}

function getOptionKey(opt: EntityComboboxOption): string {
  return opt.id ?? opt.value ?? '';
}

export function EntityCombobox({
  options,
  value,
  onChange,
  placeholder = 'Search by code, name, BIN/TIN or SKU…',
  disabled = false,
  allowClear = true,
  ariaLabel,
  emptyMessage = 'No matching records found',
  className = '',
  id,
  'data-testid': dataTestId,
}: EntityComboboxProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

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

  const selectOption = (opt: EntityComboboxOption) => {
    if (opt.disabled) return;
    onChange(getOptionKey(opt), opt);
    setQuery('');
    setOpen(false);
  };

  const displayValue = useMemo(() => {
    if (open) return query;
    if (!selected) return '';
    return selected.code ? `${selected.code} — ${selected.label}` : selected.label;
  }, [open, query, selected]);

  return (
    <div className={`relative ${className}`} data-testid={dataTestId}>
      <div className="relative flex items-center">
        <Search size={14} className="pointer-events-none absolute left-3 text-ql-ink-subtle" />
        <input
          id={id}
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-label={ariaLabel ?? placeholder}
          disabled={disabled}
          value={displayValue}
          placeholder={placeholder}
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
              event.preventDefault();
              setOpen(true);
              setHighlightIdx((idx) => Math.min(idx + 1, Math.max(0, filtered.length - 1)));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setHighlightIdx((idx) => Math.max(0, idx - 1));
            } else if (event.key === 'Enter' && open && filtered[highlightIdx]) {
              event.preventDefault();
              selectOption(filtered[highlightIdx]);
            } else if (event.key === 'Escape') {
              setOpen(false);
              setQuery('');
            }
          }}
          onBlur={() => {
            window.setTimeout(() => {
              setOpen(false);
              setQuery('');
            }, 150);
          }}
          className="ql-input h-9 min-h-9 py-1.5 pl-8 pr-14 text-[13px]"
        />
        {selected && allowClear && !disabled ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              onChange('');
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-7 rounded p-1 text-ql-ink-subtle hover:text-ql-ink"
            aria-label="Clear selection"
          >
            <X size={13} />
          </button>
        ) : null}
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
          className="absolute right-2 rounded p-1 text-ql-ink-subtle hover:text-ql-ink"
          aria-label="Toggle options"
        >
          <ChevronDown size={14} />
        </button>
      </div>

      {open && !disabled ? (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-ql-control border border-ql-border-strong bg-ql-surface p-1 shadow-ql-popover"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2.5 text-[12.5px] text-ql-ink-muted">{emptyMessage}</li>
          ) : (
            filtered.map((opt, idx) => {
              const key = getOptionKey(opt);
              const isSelected = key === value;
              const isHighlighted = idx === highlightIdx;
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
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    selectOption(opt);
                  }}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] transition-colors ${
                    isHighlighted
                      ? 'bg-ql-brand-soft text-ql-ink font-semibold'
                      : 'text-ql-ink hover:bg-ql-surface-muted'
                  } ${opt.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate">
                      {isSelected ? <Check size={13} className="shrink-0 text-ql-brand" /> : null}
                      {opt.code ? (
                        <span className="ql-mono font-bold text-ql-brand">{opt.code}</span>
                      ) : null}
                      {opt.code ? <span className="text-ql-ink-subtle">—</span> : null}
                      <span className="truncate">{opt.label}</span>
                    </div>
                    {secondaryMeta ? (
                      <p className="truncate text-[11px] text-ql-ink-muted">{secondaryMeta}</p>
                    ) : null}
                  </div>
                  {opt.badge ? (
                    <span className="ql-badge ql-badge-neutral shrink-0 text-[10.5px]">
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
