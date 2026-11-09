import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import type { SetupAccount } from '../../setup/api';
import { INPUT_CLASS } from '../../pages/setup/setupUi';

export interface AccountComboboxProps {
  accounts: SetupAccount[];
  value: string;
  onChange: (accountId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export function AccountCombobox({
  accounts,
  value,
  onChange,
  placeholder = 'Search by code or name…',
  disabled = false,
  ariaLabel,
}: AccountComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => accounts.find((account) => account.id === value) ?? null,
    [accounts, value],
  );

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return accounts.slice(0, 60);
    return accounts
      .filter(
        (account) =>
          account.code.toLowerCase().includes(trimmed) ||
          account.nameEn.toLowerCase().includes(trimmed) ||
          (account.nameBn && account.nameBn.toLowerCase().includes(trimmed)) ||
          account.accountType.toLowerCase().includes(trimmed),
      )
      .slice(0, 60);
  }, [accounts, query]);

  const selectAccount = (account: SetupAccount) => {
    onChange(account.id);
    setQuery('');
    setOpen(false);
  };

  return (
    <div className="relative">
      <div className="relative flex items-center">
        <Search size={14} className="pointer-events-none absolute left-3 text-ink-400" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          value={open ? query : selected ? `${selected.code} — ${selected.nameEn}` : ''}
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
              selectAccount(filtered[highlightIdx]);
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
          className={`${INPUT_CLASS} pl-8 pr-14`}
        />
        {selected && !disabled ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              onChange('');
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-8 rounded p-1 text-ink-400 hover:text-ink-900"
            aria-label="Clear selected account"
          >
            <X size={13} />
          </button>
        ) : null}
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
          className="absolute right-2 rounded p-1 text-ink-400 hover:text-ink-900"
          aria-label="Toggle account list"
        >
          <ChevronDown size={14} />
        </button>
      </div>

      {open && !disabled ? (
        <ul
          role="listbox"
          className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-line bg-surface-1 p-1 shadow-lg"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-[12px] text-ink-500">No matching accounts</li>
          ) : (
            filtered.map((account, idx) => {
              const active = idx === highlightIdx;
              return (
                <li
                  key={account.id}
                  role="option"
                  aria-selected={account.id === value}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    selectAccount(account);
                  }}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] ${
                    active ? 'bg-surface-2 text-ink-900 font-semibold' : 'text-ink-700'
                  }`}
                >
                  <span className="truncate">
                    <span className="font-mono font-semibold text-brand-bright">{account.code}</span>
                    <span className="mx-1.5 text-ink-400">—</span>
                    <span>{account.nameEn}</span>
                  </span>
                  <span className="ql-badge ql-badge-neutral shrink-0 text-[10px]">
                    {account.accountType}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
export default AccountCombobox;
