import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Columns3, Save, Trash2 } from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { usePreferences } from '../../preferences/AppPreferences';

export interface SavedTableView {
  id: string;
  name: string;
  state: Record<string, string>;
}

const STORAGE_PREFIX = 'fintuity.v2.tableviews.';

export function loadSavedViews(key: string): SavedTableView[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is SavedTableView => {
        if (!entry || typeof entry !== 'object') return false;
        const candidate = entry as SavedTableView;
        return typeof candidate.id === 'string' && typeof candidate.name === 'string' && !!candidate.state && typeof candidate.state === 'object';
      })
      .slice(0, 20);
  } catch {
    return [];
  }
}

export function persistSavedViews(key: string, views: SavedTableView[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(views.slice(0, 20)));
  } catch {
    // Saved views are a display convenience only; blocked storage loses no financial data.
  }
}

export function SavedViews({
  storageKey,
  currentState,
  onApply,
}: {
  storageKey: string;
  currentState: Record<string, string>;
  onApply: (state: Record<string, string>) => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const viewNameInputId = useId();
  const [views, setViews] = useState<SavedTableView[]>([]);
  const [selected, setSelected] = useState('');
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    setViews(loadSavedViews(storageKey));
  }, [storageKey]);

  const openSaveDialog = () => {
    setViewName('');
    setNameError(null);
    setSaveDialogOpen(true);
  };

  const handleSaveView = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = viewName.trim();
    if (!trimmed) {
      setNameError(L('Enter a name for this view.', 'এই ভিউয়ের জন্য একটি নাম লিখুন।'));
      return;
    }
    const next: SavedTableView[] = [
      ...views,
      {
        id: `view-${Date.now().toString(36)}`,
        name: trimmed.slice(0, 60),
        state: currentState,
      },
    ].slice(-20);
    setViews(next);
    persistSavedViews(storageKey, next);
    setSelected(next[next.length - 1]?.id ?? '');
    setSaveDialogOpen(false);
    setViewName('');
    setNameError(null);
  };

  const removeSelected = () => {
    if (!selected) return;
    const next = views.filter((view) => view.id !== selected);
    setViews(next);
    persistSavedViews(storageKey, next);
    setSelected('');
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-[12px] text-ql-ink-muted">
        <span className="font-medium">{L('Saved view', 'সংরক্ষিত ভিউ')}</span>
        <select
          value={selected}
          onChange={(event) => {
            const next = event.target.value;
            setSelected(next);
            const view = views.find((entry) => entry.id === next);
            if (view) onApply(view.state);
          }}
          className="ql-select min-h-10 w-[190px] text-[13px]"
        >
          <option value="">{L('Choose a view', 'একটি ভিউ নির্বাচন করুন')}</option>
          {views.map((view) => (
            <option key={view.id} value={view.id}>{view.name}</option>
          ))}
        </select>
      </label>
      <button type="button" onClick={openSaveDialog} className="ql-btn ql-btn-secondary ql-btn-sm">
        <Save size={14} aria-hidden="true" /> {L('Save view', 'ভিউ সংরক্ষণ')}
      </button>
      {selected ? (
        <button
          type="button"
          onClick={removeSelected}
          className="ql-btn ql-btn-secondary ql-btn-sm"
          aria-label={L('Delete selected view', 'নির্বাচিত ভিউ মুছুন')}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      ) : null}

      <Dialog
        open={saveDialogOpen}
        onClose={() => setSaveDialogOpen(false)}
        title={L('Save table view', 'টেবিল ভিউ সংরক্ষণ')}
        description={L('Store the active filters so you can return to them in one click.', 'এক ক্লিকে ফিরে আসতে বর্তমান ফিল্টারগুলো সংরক্ষণ করুন।')}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSaveDialogOpen(false)}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              form="save-table-view-form"
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              {L('Save view', 'ভিউ সংরক্ষণ')}
            </button>
          </>
        }
      >
        <form id="save-table-view-form" onSubmit={handleSaveView} className="space-y-3">
          <div>
            <label htmlFor={viewNameInputId} className="mb-1.5 block text-[13px] font-semibold text-ql-ink">
              {L('Name this view', 'এই ভিউয়ের নাম দিন')}
            </label>
            <input
              id={viewNameInputId}
              type="text"
              maxLength={60}
              value={viewName}
              onChange={(event) => {
                setViewName(event.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder={L('e.g. Open posted invoices', 'যেমন: বকেয়া পোস্টকৃত চালান')}
              className="ql-input min-h-11 w-full text-[14px]"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? `${viewNameInputId}-error` : undefined}
            />
            {nameError ? (
              <p id={`${viewNameInputId}-error`} role="alert" className="ql-field-error mt-1.5">
                {nameError}
              </p>
            ) : null}
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function ColumnPicker<T extends string>({
  columns,
  visible,
  onChange,
}: {
  columns: ReadonlyArray<{ key: T; label: string }>;
  visible: ReadonlyArray<T>;
  onChange: (next: T[]) => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const [open, setOpen] = useState(false);
  const visibleSet = useMemo(() => new Set(visible), [visible]);

  return (
    <details
      className="relative"
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="ql-btn ql-btn-secondary ql-btn-sm cursor-pointer list-none">
        <Columns3 size={14} aria-hidden /> {L('Columns', 'কলাম')}
      </summary>
      <fieldset className="absolute right-0 z-20 mt-1 w-[220px] rounded-ql border border-ql-border bg-ql-surface p-2 shadow-ql-popover">
        <legend className="px-1 pb-1 text-[12px] font-semibold text-ql-ink-muted">{L('Visible columns', 'দৃশ্যমান কলাম')}</legend>
        {columns.map((column) => {
          const checked = visibleSet.has(column.key);
          return (
            <label key={column.key} className="flex min-h-9 items-center gap-2 rounded px-1.5 text-[13px] text-ql-ink hover:bg-ql-surface-muted">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => {
                  if (checked && visible.length <= 1) return;
                  onChange(
                    checked
                      ? visible.filter((entry) => entry !== column.key)
                      : columns.filter((entry) => visibleSet.has(entry.key) || entry.key === column.key).map((entry) => entry.key),
                  );
                }}
              />
              {column.label}
            </label>
          );
        })}
      </fieldset>
    </details>
  );
}

export function loadVisibleColumns<T extends string>(key: string, fallback: readonly T[]): T[] {
  if (typeof window === 'undefined') return [...fallback];
  try {
    const raw = window.localStorage.getItem(`fintuity.v2.columns.${key}`);
    if (!raw) return [...fallback];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...fallback];
    const valid = parsed.filter((entry): entry is T => typeof entry === 'string' && (fallback as readonly string[]).includes(entry));
    return valid.length > 0 ? valid : [...fallback];
  } catch {
    return [...fallback];
  }
}

export function saveVisibleColumns<T extends string>(key: string, columns: readonly T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`fintuity.v2.columns.${key}`, JSON.stringify(columns));
  } catch {
    // Display preference only.
  }
}
