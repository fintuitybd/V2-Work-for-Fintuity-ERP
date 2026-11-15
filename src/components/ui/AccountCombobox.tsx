import { type KeyboardEvent, useMemo } from 'react';
import type { SetupAccount } from '../../setup/api';
import { EntityCombobox, type EntityComboboxOption } from './EntityCombobox';

export interface AccountComboboxProps {
  accounts: SetupAccount[];
  value: string;
  onChange: (accountId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  allowClear?: boolean;
  ariaLabel?: string;
  'data-sheet-row'?: number;
  'data-sheet-col'?: number | string;
  onGridKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export function AccountCombobox({
  accounts,
  value,
  onChange,
  placeholder,
  disabled = false,
  compact = false,
  allowClear = true,
  ariaLabel,
  'data-sheet-row': dataSheetRow,
  'data-sheet-col': dataSheetCol,
  onGridKeyDown,
}: AccountComboboxProps) {
  const isBangla = typeof document !== 'undefined' && document.documentElement.lang === 'bn-BD';

  const options = useMemo<EntityComboboxOption[]>(
    () =>
      accounts.map((account) => ({
        id: account.id,
        code: account.code,
        label: account.nameEn,
        labelBn: account.nameBn,
        badge: account.accountType,
      })),
    [accounts],
  );

  return (
    <EntityCombobox
      options={options}
      value={value}
      onChange={(nextValue) => onChange(nextValue)}
      placeholder={placeholder ?? (isBangla ? 'কোড বা নাম দিয়ে খুঁজুন…' : 'Search by code or name…')}
      emptyMessage={isBangla ? 'মিলে যাওয়া কোনো হিসাব নেই' : 'No matching accounts'}
      disabled={disabled}
      compact={compact}
      allowClear={allowClear}
      ariaLabel={ariaLabel}
      data-sheet-row={dataSheetRow}
      data-sheet-col={dataSheetCol}
      onGridKeyDown={onGridKeyDown}
    />
  );
}

export default AccountCombobox;
