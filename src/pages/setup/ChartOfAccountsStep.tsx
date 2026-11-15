import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, Loader2, Lock, Pencil, Plus, RotateCcw, Upload, X } from 'lucide-react';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { localized, type Locale } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { parseBufferToObjects } from '../../core/import-export/xlsxEngine';
import {
  ACCOUNT_TYPE_OPTIONS,
  CONTROL_SUBLEDGER_OPTIONS,
  IFRS_CATEGORY_OPTIONS,
  SUB_CATEGORY_BY_TYPE,
  setupApi,
  type SetupAccount,
  type SetupAccountInput,
} from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, SELECT_CLASS } from './setupUi';

const MAX_IMPORT_BYTES = 1_000_000;
const MAX_IMPORT_ROWS = 5_000;

interface AccountFormState {
  id?: string;
  code: string;
  nameEn: string;
  nameBn: string;
  accountType: string;
  subCategory: string;
  ifrsCategory: string;
  controlSubledger: string;
  parentId: string;
  taxMapping: string;
  isActive: boolean;
  isControl: boolean;
}

function blankForm(): AccountFormState {
  return {
    code: '',
    nameEn: '',
    nameBn: '',
    accountType: 'ASSET',
    subCategory: 'CURRENT_ASSET',
    ifrsCategory: 'NA_BALANCE_SHEET',
    controlSubledger: 'NONE',
    parentId: '',
    taxMapping: '',
    isActive: true,
    isControl: false,
  };
}

function formFromAccount(account: SetupAccount): AccountFormState {
  return {
    id: account.id,
    code: account.code,
    nameEn: account.nameEn,
    nameBn: account.nameBn ?? '',
    accountType: account.accountType,
    subCategory: account.subCategory,
    ifrsCategory: account.ifrsCategory,
    controlSubledger: account.controlSubledger,
    parentId: account.parentId ?? '',
    taxMapping: Object.entries(account.taxMapping)
      .map(([key, value]) => `${key}=${value}`)
      .join('|'),
    isActive: account.isActive,
    isControl: account.isControl,
  };
}

function toInput(form: AccountFormState, locale: Locale): SetupAccountInput {
  const taxMapping: Record<string, string> = {};
  for (const part of form.taxMapping.split('|')) {
    const text = part.trim();
    if (!text) continue;
    const separator = text.indexOf('=');
    if (separator <= 0) {
      throw new Error(
        localized(
          locale,
          'Tax mapping must use key=value pairs separated by |.',
          'ট্যাক্স ম্যাপিং অবশ্যই | দিয়ে আলাদা করা key=value জোড়া হতে হবে।',
        ),
      );
    }
    taxMapping[text.slice(0, separator).trim()] = text.slice(separator + 1).trim();
  }
  return {
    code: form.code,
    nameEn: form.nameEn,
    nameBn: form.nameBn || null,
    accountType: form.accountType,
    subCategory: form.subCategory,
    ifrsCategory: form.ifrsCategory,
    parentId: form.parentId || null,
    controlSubledger: form.controlSubledger,
    taxMapping,
    isActive: form.isActive,
  };
}

export default function ChartOfAccountsStep({
  companyId,
  accounts,
  canManage,
  onChanged,
  initialSearch = '',
}: {
  companyId: string;
  accounts: SetupAccount[];
  canManage: boolean;
  onChanged: () => Promise<void>;
  initialSearch?: string;
}) {
  const { locale, numeralScript } = usePreferences();
  const [form, setForm] = useState<AccountFormState | null>(null);
  const [search, setSearch] = useState(initialSearch);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<{ account: SetupAccount; isActive: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return accounts;
    return accounts.filter(
      (account) =>
        account.code.toLowerCase().includes(term) ||
        account.nameEn.toLowerCase().includes(term) ||
        (account.nameBn ?? '').toLowerCase().includes(term),
    );
  }, [accounts, search]);

  const parentOptions = accounts.filter((account) => account.id !== form?.id);

  const set = <K extends keyof AccountFormState>(key: K, value: AccountFormState[K]): void => {
    setForm((current) => {
      if (!current) return current;
      if (key === 'accountType') {
        const nextType = value as string;
        const nextSubCategory = SUB_CATEGORY_BY_TYPE[nextType]?.[0] ?? current.subCategory;
        return { ...current, accountType: nextType, subCategory: nextSubCategory };
      }
      return { ...current, [key]: value };
    });
  };

  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!form || !canManage) return;
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const input = toInput(form, locale);
      if (form.id) {
        await setupApi.updateAccount(companyId, form.id, input);
        setNotice(
          localized(
            locale,
            `Account ${input.code} updated cleanly.`,
            `হিসাব ${input.code} সঠিকভাবে হালনাগাদ হয়েছে।`,
          ),
        );
      } else {
        await setupApi.createAccount(companyId, input);
        setNotice(
          localized(
            locale,
            `Account ${input.code} added to your chart of accounts.`,
            `হিসাব ${input.code} চার্ট অব অ্যাকাউন্টসে যুক্ত হয়েছে।`,
          ),
        );
      }
      setForm(null);
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setSaving(false);
    }
  };

  const requestToggleActive = (account: SetupAccount, isActive: boolean): void => {
    if (!canManage) return;
    if (account.isControl && !isActive) return;
    setConfirmToggle({ account, isActive });
  };

  const executeToggleActive = async (): Promise<void> => {
    if (!confirmToggle || !canManage) return;
    const { account, isActive } = confirmToggle;
    if (account.isControl && !isActive) return;
    setBusyId(account.id);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      await setupApi.updateAccount(companyId, account.id, {
        ...toInput(formFromAccount(account), locale),
        isActive,
      });
      setConfirmToggle(null);
      setNotice(
        isActive
          ? localized(locale, `Account ${account.code} reactivated.`, `হিসাব ${account.code} পুনরায় সক্রিয় হয়েছে।`)
          : localized(locale, `Account ${account.code} deactivated.`, `হিসাব ${account.code} নিষ্ক্রিয় করা হয়েছে।`),
      );
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      setConfirmToggle(null);
    } finally {
      setBusyId(null);
    }
  };

  const downloadTemplate = async (): Promise<void> => {
    setError(null);
    try {
      const template = await setupApi.importTemplate(companyId);
      const blob = new Blob([template.content], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = template.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canManage) return;
    const maxKb = Math.round(MAX_IMPORT_BYTES / 1000);
    if (file.size > MAX_IMPORT_BYTES) {
      setError(
        localized(
          locale,
          `The import file is larger than ${maxKb} KB. Nothing was imported.`,
          `ফাইলটির আকার ${formatCount(maxKb, numeralScript)} কেবি-র বেশি হওয়ায় কিছু ইমপোর্ট করা হয়নি।`,
        ),
      );
      return;
    }
    setImporting(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      if (file.name.toLowerCase().endsWith('.csv')) {
        const content = await file.text();
        const result = await setupApi.importAccounts(companyId, { format: 'CSV', content });
        const countLabel = formatCount(result.imported, numeralScript);
        setNotice(
          localized(
            locale,
            `${countLabel} account${result.imported === 1 ? '' : 's'} imported from ${file.name}.`,
            `${file.name} থেকে ${countLabel}টি হিসাব ইমপোর্ট করা হয়েছে।`,
          ),
        );
      } else if (/\.xlsx?$/i.test(file.name)) {
        const buffer = await file.arrayBuffer();
        const rows = await parseBufferToObjects(buffer);
        if (rows.length === 0) {
          throw new Error(
            localized(
              locale,
              'The workbook has no worksheet or is empty.',
              'ওয়ার্কবুকে কোনো ওয়ার্কশিট নেই বা সেটি খালি।',
            ),
          );
        }
        if (rows.length > MAX_IMPORT_ROWS) {
          throw new Error(
            localized(
              locale,
              `The worksheet has more than ${MAX_IMPORT_ROWS} rows. Split it before importing.`,
              `ওয়ার্কশিটে ${formatCount(MAX_IMPORT_ROWS, numeralScript)}-এর বেশি সারি রয়েছে; ইমপোর্টের আগে ভাগ করে নিন।`,
            ),
          );
        }
        const result = await setupApi.importAccounts(companyId, { format: 'XLSX', rows });
        const countLabel = formatCount(result.imported, numeralScript);
        setNotice(
          localized(
            locale,
            `${countLabel} account${result.imported === 1 ? '' : 's'} imported from ${file.name}.`,
            `${file.name} থেকে ${countLabel}টি হিসাব ইমপোর্ট করা হয়েছে।`,
          ),
        );
      } else {
        throw new Error(
          localized(
            locale,
            'Choose a .csv, .xlsx or .xls file.',
            'একটি .csv, .xlsx অথবা .xls ফাইল নির্বাচন করুন।',
          ),
        );
      }
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
            {localized(locale, 'Chart of accounts', 'চার্ট অব অ্যাকাউন্টস')}
          </h2>
          <p className="mt-1 text-[13px] text-ql-ink-muted">
            {localized(
              locale,
              'Account codes are unique per company. Accounts with a control subledger are protected from recoding, repurposing and deactivation because reports and subledgers depend on them.',
              'প্রতিটি কোম্পানিতে হিসাব কোড স্বতন্ত্র। কন্ট্রোল সাবলেজারযুক্ত হিসাবগুলো কোড পরিবর্তন, রূপান্তর বা নিষ্ক্রিয় করা থেকে সুরক্ষিত, কারণ প্রতিবেদন ও সাবলেজার এগুলোর ওপর নির্ভরশীল।',
            )}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void downloadTemplate()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
              <Download size={15} aria-hidden="true" />
              {localized(locale, 'CSV template', 'CSV টেমপ্লেট')}
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={importing} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
              {importing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Upload size={15} aria-hidden="true" />}
              {localized(locale, 'Import CSV/XLSX', 'CSV/XLSX ইমপোর্ট')}
            </button>
            <button type="button" onClick={() => setForm(blankForm())} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
              <Plus size={15} aria-hidden="true" />
              {localized(locale, 'Add account', 'হিসাব যোগ করুন')}
            </button>
          </div>
        ) : null}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        onChange={(event) => void importFile(event)}
        className="hidden"
        aria-label={localized(locale, 'Import chart of accounts', 'চার্ট অব অ্যাকাউন্টস ইমপোর্ট করুন')}
      />

      {error ? <ErrorBanner message={error} details={details} locale={locale} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {form ? (
        <form onSubmit={save} className="rounded-2xl border border-ql-brand/30 bg-ql-brand-soft/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ql-ink">
              <span>
                {form.id
                  ? localized(locale, `Edit ${form.code}`, `${form.code} সম্পাদনা করুন`)
                  : localized(locale, 'Add account', 'নতুন হিসাব যোগ করুন')}
              </span>
              {form.isControl ? (
                <span className="ql-badge ql-badge-warning text-[12px]">
                  <Lock size={12} aria-hidden="true" />
                  {localized(locale, 'Protected control account', 'সুরক্ষিত কন্ট্রোল হিসাব')}
                </span>
              ) : null}
            </h3>
            <button
              type="button"
              onClick={() => setForm(null)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ql-ink-muted transition hover:bg-ql-surface hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-brand/40 sm:h-9 sm:w-9"
              aria-label={localized(locale, 'Close account form', 'হিসাবের ফর্ম বন্ধ করুন')}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <Field
              label={localized(locale, 'Code', 'কোড')}
              required
              hint={localized(
                locale,
                'Letters, digits, dot, underscore or hyphen.',
                'অক্ষর, সংখ্যা, ডট, আন্ডারস্কোর বা হাইফেন ব্যবহার করুন।',
              )}
            >
              <input
                className={`${INPUT_CLASS} font-mono`}
                value={form.code}
                onChange={(event) => set('code', event.target.value.toUpperCase())}
                required
                maxLength={32}
                disabled={saving || form.isControl}
              />
            </Field>
            <Field label={localized(locale, 'English name', 'ইংরেজি নাম')} required>
              <input
                className={INPUT_CLASS}
                value={form.nameEn}
                onChange={(event) => set('nameEn', event.target.value)}
                required
                maxLength={200}
                disabled={saving}
              />
            </Field>
            <Field label={localized(locale, 'Bangla name', 'বাংলা নাম')}>
              <input
                className={INPUT_CLASS}
                value={form.nameBn}
                onChange={(event) => set('nameBn', event.target.value)}
                maxLength={200}
                disabled={saving}
              />
            </Field>
            <Field label={localized(locale, 'Account type', 'হিসাবের ধরন')} required>
              <select
                className={SELECT_CLASS}
                value={form.accountType}
                onChange={(event) => set('accountType', event.target.value)}
                disabled={saving || form.isControl}
              >
                {ACCOUNT_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {humanizeEnumLabel(type, locale)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={localized(locale, 'Subcategory', 'উপ-বিভাগ')} required>
              <select
                className={SELECT_CLASS}
                value={form.subCategory}
                onChange={(event) => set('subCategory', event.target.value)}
                disabled={saving || form.isControl}
              >
                {(SUB_CATEGORY_BY_TYPE[form.accountType] ?? []).map((subCategory) => (
                  <option key={subCategory} value={subCategory}>
                    {humanizeEnumLabel(subCategory, locale)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={localized(locale, 'IFRS category', 'IFRS শ্রেণি')} required>
              <select
                className={SELECT_CLASS}
                value={form.ifrsCategory}
                onChange={(event) => set('ifrsCategory', event.target.value)}
                disabled={saving}
              >
                {IFRS_CATEGORY_OPTIONS.map((category) => (
                  <option key={category} value={category}>
                    {humanizeEnumLabel(category, locale)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={localized(locale, 'Control subledger', 'কন্ট্রোল সাবলেজার')}
              hint={localized(
                locale,
                'Core control accounts stay linked once created.',
                'মূল কন্ট্রোল হিসাব তৈরি হলে সংযুক্তই থাকে।',
              )}
            >
              <select
                className={SELECT_CLASS}
                value={form.controlSubledger}
                onChange={(event) => set('controlSubledger', event.target.value)}
                disabled={saving || form.isControl}
              >
                {CONTROL_SUBLEDGER_OPTIONS.map((control) => (
                  <option key={control} value={control}>
                    {humanizeEnumLabel(control, locale)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={localized(locale, 'Parent account', 'প্যারেন্ট হিসাব')}>
              <select
                className={SELECT_CLASS}
                value={form.parentId}
                onChange={(event) => set('parentId', event.target.value)}
                disabled={saving}
              >
                <option value="">{localized(locale, 'No parent (top level)', 'প্যারেন্ট নেই (শীর্ষ স্তর)')}</option>
                {parentOptions.map((account) => {
                  const displayName = locale === 'bn-BD' && account.nameBn ? account.nameBn : account.nameEn;
                  const inactiveSuffix = account.isActive
                    ? ''
                    : ` (${localized(locale, 'inactive', 'নিষ্ক্রিয়')})`;
                  return (
                    <option key={account.id} value={account.id}>
                      {account.code} — {displayName}
                      {inactiveSuffix}
                    </option>
                  );
                })}
              </select>
            </Field>
            <Field
              label={localized(locale, 'Tax mapping', 'ট্যাক্স ম্যাপিং')}
              hint={localized(
                locale,
                'Optional VAT & TDS preset (e.g. vat=STANDARD_15|tds=NONE) to prefill transactions.',
                'লেনদেন স্বয়ংক্রিয়ভাবে পূরণ করতে ঐচ্ছিক ভ্যাট ও টিডিএস প্রিসেট (যেমন vat=STANDARD_15|tds=NONE)।',
              )}
            >
              <input
                className={`${INPUT_CLASS} font-mono`}
                value={form.taxMapping}
                onChange={(event) => set('taxMapping', event.target.value)}
                placeholder="vat=STANDARD_15|tds=NONE"
                disabled={saving}
              />
            </Field>
          </div>
          {!form.id ? (
            <label className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-ql-ink">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(event) => set('isActive', event.target.checked)}
                disabled={saving}
                className="h-4 w-4 rounded accent-ql-brand"
              />
              {localized(locale, 'Active account', 'সক্রিয় হিসাব')}
            </label>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className="ql-btn ql-btn-primary min-h-11 text-[14px]">
              {saving ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Plus size={16} aria-hidden="true" />
              )}
              {form.id
                ? localized(locale, 'Save account', 'হিসাব সংরক্ষণ করুন')
                : localized(locale, 'Create account', 'হিসাব তৈরি করুন')}
            </button>
            <button type="button" onClick={() => setForm(null)} disabled={saving} className="ql-btn ql-btn-secondary min-h-11 text-[14px]">
              {localized(locale, 'Cancel', 'বাতিল')}
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label className="min-w-[220px] flex-1">
          <span className="sr-only">{localized(locale, 'Search accounts', 'হিসাব খুঁজুন')}</span>
          <input
            className={INPUT_CLASS}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={localized(locale, 'Search code or account name', 'কোড বা হিসাবের নাম দিয়ে খুঁজুন')}
          />
        </label>
        {search.trim() ? (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="ql-btn ql-btn-secondary min-h-9 text-[12px]"
          >
            {localized(locale, 'Clear search', 'খোঁজা মুছুন')}
          </button>
        ) : null}
        <span className="ql-badge ql-badge-neutral ql-num text-[12px]">
          {localized(
            locale,
            `${formatCount(filtered.length, numeralScript)} shown`,
            `${formatCount(filtered.length, numeralScript)}টি প্রদর্শিত`,
          )}
        </span>
      </div>

      <DataTableContainer>
        <table className="ql-table w-full text-left text-[12.5px]">
          <caption className="sr-only">
            {localized(locale, 'Company chart of accounts', 'কোম্পানির চার্ট অব অ্যাকাউন্টস')}
          </caption>
          <thead>
            <tr>
              <th scope="col">{localized(locale, 'Code', 'কোড')}</th>
              <th scope="col">{localized(locale, 'Account', 'হিসাব')}</th>
              <th scope="col">{localized(locale, 'Type / subcategory', 'ধরন / উপ-বিভাগ')}</th>
              <th scope="col">{localized(locale, 'Control', 'কন্ট্রোল')}</th>
              <th scope="col">{localized(locale, 'Status', 'অবস্থা')}</th>
              <th scope="col" className="text-right">{localized(locale, 'Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[13px] text-ql-ink-muted">
                  {localized(
                    locale,
                    'No accounts match. Add an account or import the CSV template.',
                    'মিলে যায় এমন কোনো হিসাব নেই। একটি হিসাব যোগ করুন অথবা CSV টেমপ্লেট ইমপোর্ট করুন।',
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((account) => (
                <tr
                  key={account.id}
                  className={account.isActive ? '' : 'bg-ql-surface-muted/50 text-ql-ink-subtle'}
                >
                  <td className="font-mono text-ql-ink">{account.code}</td>
                  <td>
                    <span className="block font-semibold text-ql-ink">{account.nameEn}</span>
                    {account.nameBn ? <span className="block text-ql-ink-muted">{account.nameBn}</span> : null}
                    {account.parentCode ? (
                      <span className="block font-mono text-[12px] text-ql-ink-subtle">
                        {localized(locale, `Parent ${account.parentCode}`, `প্যারেন্ট ${account.parentCode}`)}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <span className="block text-ql-ink">{humanizeEnumLabel(account.accountType, locale)}</span>
                    <span className="block text-ql-ink-muted">{humanizeEnumLabel(account.subCategory, locale)}</span>
                  </td>
                  <td>
                    {account.isControl ? (
                      <span className="ql-badge ql-badge-warning text-[12px]">
                        <Lock size={12} aria-hidden="true" />
                        {humanizeEnumLabel(account.controlSubledger ?? '', locale)}
                      </span>
                    ) : (
                      <span className="text-ql-ink-subtle">{localized(locale, 'None', 'নেই')}</span>
                    )}
                  </td>
                  <td>
                    <span className={`ql-badge text-[12px] ${account.isActive ? 'ql-badge-success' : 'ql-badge-neutral'}`}>
                      {account.isActive ? localized(locale, 'Active', 'সক্রিয়') : localized(locale, 'Inactive', 'নিষ্ক্রিয়')}
                    </span>
                  </td>
                  <td>
                    <div className="flex justify-end gap-1.5">
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setForm(formFromAccount(account))}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ql-border bg-ql-surface text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-brand/40 sm:h-9 sm:w-9"
                            aria-label={localized(locale, `Edit ${account.code}`, `${account.code} সম্পাদনা করুন`)}
                            title={localized(locale, 'Edit', 'সম্পাদনা')}
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                          {!account.isControl ? (
                            <button
                              type="button"
                              onClick={() => requestToggleActive(account, !account.isActive)}
                              disabled={busyId === account.id}
                              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ql-border bg-ql-surface text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-brand/40 disabled:opacity-50 sm:h-9 sm:w-9"
                              aria-label={
                                account.isActive
                                  ? localized(locale, `Deactivate ${account.code}`, `${account.code} নিষ্ক্রিয় করুন`)
                                  : localized(locale, `Reactivate ${account.code}`, `${account.code} পুনরায় সক্রিয় করুন`)
                              }
                              title={
                                account.isActive
                                  ? localized(locale, 'Deactivate', 'নিষ্ক্রিয় করুন')
                                  : localized(locale, 'Reactivate', 'সক্রিয় করুন')
                              }
                            >
                              {busyId === account.id ? (
                                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <RotateCcw size={14} aria-hidden="true" />
                              )}
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-ql-ink-subtle">{localized(locale, 'Read-only', 'শুধু দেখার জন্য')}</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DataTableContainer>

      <ConfirmDialog
        open={confirmToggle !== null}
        locale={locale}
        tone={confirmToggle?.isActive ? 'brand' : 'danger'}
        title={
          confirmToggle
            ? confirmToggle.isActive
              ? localized(locale, 'Reactivate account', 'হিসাব পুনরায় সক্রিয় করুন')
              : localized(locale, 'Deactivate account', 'হিসাব নিষ্ক্রিয় করুন')
            : ''
        }
        description={
          confirmToggle
            ? confirmToggle.isActive
              ? localized(
                  locale,
                  `Reactivate account ${confirmToggle.account.code} — ${confirmToggle.account.nameEn}? It will become selectable for new entries.`,
                  `হিসাব ${confirmToggle.account.code} — ${confirmToggle.account.nameBn ?? confirmToggle.account.nameEn} পুনরায় সক্রিয় করবেন? এটি নতুন লেনদেনের জন্য নির্বাচনযোগ্য হবে।`,
                )
              : localized(
                  locale,
                  `Deactivate account ${confirmToggle.account.code} — ${confirmToggle.account.nameEn}? Existing references remain, but it cannot be selected for new entries.`,
                  `হিসাব ${confirmToggle.account.code} — ${confirmToggle.account.nameBn ?? confirmToggle.account.nameEn} নিষ্ক্রিয় করবেন? পুরোনো তথ্য অক্ষুণ্ণ থাকবে, তবে নতুন লেনদেনে এটি নির্বাচন করা যাবে না।`,
                )
            : undefined
        }
        confirmLabel={
          confirmToggle?.isActive
            ? localized(locale, 'Reactivate account', 'হিসাব সক্রিয় করুন')
            : localized(locale, 'Deactivate account', 'হিসাব নিষ্ক্রিয় করুন')
        }
        loading={confirmToggle !== null && busyId === confirmToggle.account.id}
        onCancel={() => {
          if (!busyId) setConfirmToggle(null);
        }}
        onConfirm={() => {
          void executeToggleActive();
        }}
      />
    </div>
  );
}
