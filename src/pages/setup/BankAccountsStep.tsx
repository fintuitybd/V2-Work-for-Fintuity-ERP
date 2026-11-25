import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { CheckCircle2, Landmark, Loader2, Plus, Star } from 'lucide-react';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';
import { bdtToPoisha, formatPoisha } from '../../core/money';
import { setupApi, type BankAccount, type SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from './setupUi';
import type { SetupStepHandle } from './setupExit';

function bankKindLabel(kind: string, locale: Locale): string {
  if (kind === 'BANK') return localized(locale, 'Bank', 'ব্যাংক');
  if (kind === 'MFS') return localized(locale, 'Mobile financial service', 'মোবাইল ফিন্যান্সিয়াল সার্ভিস');
  if (kind === 'CASH') return localized(locale, 'Cash', 'নগদ');
  return humanizeEnumLabel(kind, locale);
}

function formatOpeningAmount(
  raw: string,
  locale: Locale,
  numeral: 'latin' | 'bn',
  grouping: 'LAKH_CRORE' | 'MILLIONS',
): string {
  try {
    return formatPoisha(bdtToPoisha(raw), { locale, numeral, grouping });
  } catch {
    return raw;
  }
}

const BankAccountsStep = forwardRef<
  SetupStepHandle,
  {
    companyId: string;
    accounts: SetupAccount[];
    bankAccounts: BankAccount[];
    canManage: boolean;
    onChanged: () => Promise<void>;
    onDirtyChange?: (dirty: boolean) => void;
  }
>(function BankAccountsStep({ companyId, accounts, bankAccounts, canManage, onChanged, onDirtyChange }, ref) {
  const { locale, numeralScript, grouping } = usePreferences();
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const glOptions = useMemo(
    () =>
      accounts.filter(
        (account) => account.isActive && account.accountType === 'ASSET' && account.controlSubledger === 'BANK_MFS',
      ),
    [accounts],
  );
  const [form, setForm] = useState({
    name: '',
    kind: 'BANK' as 'BANK' | 'MFS' | 'CASH',
    provider: '',
    maskedNumber: '',
    branch: '',
    glAccountId: '',
    openingBalance: '0.00',
    isPrincipal: false,
  });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'principal'; account: BankAccount }
    | { kind: 'status'; account: BankAccount; status: 'ACTIVE' | 'INACTIVE' }
    | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  const isDirty = useMemo(
    () =>
      canManage &&
      Boolean(
        form.name.trim() ||
          form.provider.trim() ||
          form.maskedNumber.trim() ||
          form.branch.trim() ||
          form.glAccountId.trim(),
      ),
    [canManage, form.branch, form.glAccountId, form.maskedNumber, form.name, form.provider],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const set = (key: keyof typeof form, value: string | boolean): void =>
    setForm((current) => ({ ...current, [key]: value }));

  const persistCreate = useCallback(async (): Promise<boolean> => {
    if (!canManage || !isDirty) return true;
    if (!form.name.trim() || !form.glAccountId.trim()) {
      setError(
        localized(
          locale,
          'Enter both an account name and linked GL account before saving this bank or MFS entry.',
          'এই ব্যাংক বা এমএফএস হিসাব সংরক্ষণের আগে হিসাবের নাম ও সংযুক্ত জিএল হিসাব দিন।',
        ),
      );
      if (typeof window !== 'undefined') {
        window.setTimeout(() => errorBannerRef.current?.focus(), 0);
      }
      return false;
    }
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      await setupApi.createBankAccount(companyId, {
        name: form.name,
        kind: form.kind,
        provider: form.provider || null,
        maskedNumber: form.maskedNumber || null,
        branch: form.branch || null,
        glAccountId: form.glAccountId,
        openingBalance: form.openingBalance || '0.00',
        isPrincipal: form.isPrincipal,
      });
      setNotice(
        localized(
          locale,
          'Bank, cash, or MFS account added and linked to your ledger.',
          'ব্যাংক, নগদ বা এমএফএস হিসাব যুক্ত হয়ে লেজারের সাথে সংযুক্ত হয়েছে।',
        ),
      );
      setForm({
        name: '',
        kind: 'BANK',
        provider: '',
        maskedNumber: '',
        branch: '',
        glAccountId: '',
        openingBalance: '0.00',
        isPrincipal: false,
      });
      await onChanged();
      return true;
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => errorBannerRef.current?.focus(), 0);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, [canManage, companyId, form, isDirty, locale, onChanged]);

  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => isDirty,
      save: persistCreate,
    }),
    [isDirty, persistCreate],
  );

  const create = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canManage) return;
    await persistCreate();
  };

  const requestPrincipal = (account: BankAccount): void => {
    if (!canManage || account.isPrincipal) return;
    setConfirmAction({ kind: 'principal', account });
  };

  const requestStatus = (account: BankAccount, status: 'ACTIVE' | 'INACTIVE'): void => {
    if (!canManage) return;
    if (account.isPrincipal && status === 'INACTIVE') {
      setError(
        localized(
          locale,
          'Assign another principal account before deactivating the current principal account.',
          'বর্তমান প্রধান হিসাব নিষ্ক্রিয় করার আগে অন্য একটি হিসাবকে প্রধান হিসেবে নির্ধারণ করুন।',
        ),
      );
      return;
    }
    setConfirmAction({ kind: 'status', account, status });
  };

  const executeConfirmed = async (): Promise<void> => {
    if (!confirmAction || !canManage) return;
    const { account } = confirmAction;
    setBusyId(account.id);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      if (confirmAction.kind === 'principal') {
        await setupApi.updateBankAccount(companyId, account.id, { isPrincipal: true });
        setConfirmAction(null);
        setNotice(
          localized(
            locale,
            `${account.name} is now the principal account.`,
            `${account.name} এখন প্রধান হিসাব হিসেবে নির্ধারিত হয়েছে।`,
          ),
        );
      } else {
        const nextStatus = confirmAction.status;
        await setupApi.updateBankAccount(companyId, account.id, { status: nextStatus });
        setConfirmAction(null);
        setNotice(
          nextStatus === 'ACTIVE'
            ? localized(locale, `${account.name} is now active.`, `${account.name} এখন সক্রিয় হয়েছে।`)
            : localized(locale, `${account.name} is now inactive.`, `${account.name} এখন নিষ্ক্রিয় করা হয়েছে।`),
        );
      }
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      setConfirmAction(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
          {localized(locale, 'Banks, cash & MFS wallets', 'ব্যাংক, নগদ ও এমএফএস ওয়ালেট')}
        </h2>
        <p className="mt-1 text-[13px] text-ql-ink-muted">
          {localized(
            locale,
            'Connect your business bank accounts, petty cash, and bKash/Nagad wallets to their ledger accounts. Add at least one active principal account to wrap up this step.',
            'আপনার ব্যবসার ব্যাংক হিসাব, পেটি ক্যাশ এবং বিকাশ/নগদ ওয়ালেটগুলো লেজার হিসাবের সাথে সংযুক্ত করুন। এই ধাপটি সম্পন্ন করতে অন্তত একটি সক্রিয় প্রধান হিসাব যুক্ত করুন।',
          )}
        </p>
      </div>

      {error ? (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          className="rounded-ql outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
        >
          <ErrorBanner message={error} details={details} locale={locale} />
        </div>
      ) : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <Notice
        message={localized(
          locale,
          'This opening figure is a quick setup reference. Once your opening balances batch is submitted, ledger balances take over automatically.',
          'এই প্রারম্ভিক অঙ্কটি কেবল সেটআপের প্রাথমিক তথ্য। প্রারম্ভিক ব্যালেন্স ব্যাচ জমা দেওয়ার পর লেজারের জের স্বয়ংক্রিয়ভাবে কার্যকর হবে।',
        )}
      />

      {canManage ? (
        <form onSubmit={create}>
          <SpreadsheetGrid title={localized(locale, 'Quick Add Bank / MFS / Cash Account', 'দ্রুত ব্যাংক / এমএফএস / নগদ হিসাব যোগ')} locale={locale}>
            <table className="ql-sheet min-w-[980px]">
              <caption className="sr-only">{localized(locale, 'Add bank account spreadsheet strip', 'ব্যাংক হিসাব যোগের স্প্রেডশিট')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="min-w-[160px]">{localized(locale, 'Account Name', 'হিসাবের নাম')} *</th>
                  <th scope="col" className="w-28">{localized(locale, 'Kind', 'ধরন')} *</th>
                  <th scope="col" className="w-36">{localized(locale, 'Provider', 'প্রতিষ্ঠান')}</th>
                  <th scope="col" className="w-32">{localized(locale, 'Masked #', 'আংশিক নম্বর')} *</th>
                  <th scope="col" className="w-32">{localized(locale, 'Branch', 'শাখা')}</th>
                  <th scope="col" className="min-w-[180px]">{localized(locale, 'GL Account', 'জিএল হিসাব')} *</th>
                  <th scope="col" className="ql-sheet-num w-32">{localized(locale, 'Opening Bal', 'প্রারম্ভিক জের')}</th>
                  <th scope="col" className="w-20 text-center">{localized(locale, 'Principal', 'প্রধান')}</th>
                  <th scope="col" className="w-28 text-center">{localized(locale, 'Action', 'কার্যক্রম')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <input
                      className="ql-sheet-input"
                      value={form.name}
                      onChange={(e) => set('name', e.target.value)}
                      required
                      maxLength={120}
                      disabled={saving}
                      placeholder={localized(locale, 'BRAC Main CD…', 'ব্যাংক/ওয়ালেটের নাম…')}
                    />
                  </td>
                  <td>
                    <select
                      className="ql-sheet-select"
                      value={form.kind}
                      onChange={(e) => set('kind', e.target.value)}
                      disabled={saving}
                    >
                      <option value="BANK">{localized(locale, 'Bank', 'ব্যাংক')}</option>
                      <option value="MFS">{localized(locale, 'MFS', 'এমএফএস')}</option>
                      <option value="CASH">{localized(locale, 'Cash', 'নগদ')}</option>
                    </select>
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input"
                      value={form.provider}
                      onChange={(e) => set('provider', e.target.value)}
                      maxLength={120}
                      disabled={saving}
                      placeholder={localized(locale, 'BRAC / bKash', 'ব্র্যাক / বিকাশ')}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num"
                      value={form.maskedNumber}
                      onChange={(e) => set('maskedNumber', e.target.value)}
                      maxLength={40}
                      disabled={saving}
                      placeholder="•••• 4471"
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input"
                      value={form.branch}
                      onChange={(e) => set('branch', e.target.value)}
                      maxLength={120}
                      disabled={saving}
                      placeholder={localized(locale, 'Gulshan', 'গুলশান')}
                    />
                  </td>
                  <td>
                    <select
                      className="ql-sheet-select"
                      value={form.glAccountId}
                      onChange={(e) => set('glAccountId', e.target.value)}
                      required
                      disabled={saving || glOptions.length === 0}
                    >
                      <option value="">{localized(locale, 'Choose GL…', 'জিএল নির্বাচন…')}</option>
                      {glOptions.map((account) => {
                        const accountName = locale === 'bn-BD' && account.nameBn ? account.nameBn : account.nameEn;
                        return (
                          <option key={account.id} value={account.id}>
                            {account.code} — {accountName}
                          </option>
                        );
                      })}
                    </select>
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num text-right font-semibold"
                      value={form.openingBalance}
                      onChange={(e) => set('openingBalance', e.target.value)}
                      inputMode="decimal"
                      disabled={saving}
                    />
                  </td>
                  <td className="text-center">
                    <input
                      type="checkbox"
                      checked={form.isPrincipal}
                      onChange={(e) => set('isPrincipal', e.target.checked)}
                      disabled={saving}
                      aria-label={localized(locale, 'Principal account', 'প্রধান হিসাব')}
                      className="h-4 w-4 rounded accent-ql-brand"
                    />
                  </td>
                  <td className="ql-sheet-cell-pad text-center">
                    <button
                      type="submit"
                      disabled={saving || glOptions.length === 0}
                      className="ql-btn ql-btn-primary px-3 py-1.5 text-[12.5px]"
                    >
                      {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
                      {localized(locale, 'Add', 'যোগ করুন')}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </SpreadsheetGrid>
        </form>
      ) : (
        <Notice
          message={localized(
            locale,
            'You have view-only access to bank, cash, and MFS accounts.',
            'ব্যাংক, নগদ ও এমএফএস হিসাব দেখার কেবল পাঠযোগ্য অনুমতি আপনার রয়েছে।',
          )}
          tone="warning"
        />
      )}

      {bankAccounts.length === 0 ? (
        <Notice
          message={localized(
            locale,
            'No bank, cash or MFS account exists yet. Add at least one and mark it principal.',
            'এখনো কোনো ব্যাংক, নগদ বা এমএফএস হিসাব নেই। অন্তত একটি যোগ করে প্রধান হিসেবে চিহ্নিত করুন।',
          )}
        />
      ) : (
        <DataTableContainer>
          <table className="ql-table w-full text-left text-[12.5px]">
            <caption className="sr-only">
              {localized(locale, 'Configured bank, cash and MFS accounts', 'সংযুক্ত ব্যাংক, নগদ ও এমএফএস হিসাবসমূহ')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{localized(locale, 'Account', 'হিসাব')}</th>
                <th scope="col">{localized(locale, 'Masked number', 'আংশিক নম্বর')}</th>
                <th scope="col">{localized(locale, 'GL mapping', 'জিএল সংযোগ')}</th>
                <th scope="col" className="text-right">{localized(locale, 'Opening metadata', 'প্রারম্ভিক তথ্য')}</th>
                <th scope="col">{localized(locale, 'Status', 'অবস্থা')}</th>
                <th scope="col" className="text-right">{localized(locale, 'Actions', 'কার্যক্রম')}</th>
              </tr>
            </thead>
            <tbody>
              {bankAccounts.map((account) => (
                <tr
                  key={account.id}
                  className={account.status === 'ACTIVE' ? '' : 'bg-ql-surface-muted/50 text-ql-ink-subtle'}
                >
                  <td>
                    <span className="flex items-center gap-2 font-semibold text-ql-ink">
                      <Landmark size={14} className="text-ql-brand" aria-hidden="true" />
                      {account.name}
                    </span>
                    <span className="mt-0.5 block text-ql-ink-muted">
                      {bankKindLabel(account.kind, locale)}
                      {account.provider ? ` · ${account.provider}` : ''}
                      {account.branch ? ` · ${account.branch}` : ''}
                    </span>
                  </td>
                  <td className="ql-num text-ql-ink">{account.maskedNumber ?? '—'}</td>
                  <td>
                    <span className="ql-num text-ql-ink">{account.glAccountCode}</span>
                    <span className="ml-2 text-ql-ink-muted">{account.glAccountName}</span>
                  </td>
                  <td className="ql-num text-right text-ql-ink">
                    {formatOpeningAmount(account.openingBdt, locale, numeralScript, grouping)}
                  </td>
                  <td>
                    <span className={`ql-badge text-[12px] ${account.status === 'ACTIVE' ? 'ql-badge-success' : 'ql-badge-neutral'}`}>
                      {humanizeEnumLabel(account.status, locale)}
                    </span>
                    {account.isPrincipal ? (
                      <span className="ql-badge ql-badge-warning ml-1.5 text-[12px]">
                        <Star size={12} aria-hidden="true" />
                        {localized(locale, 'Principal', 'প্রধান')}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <div className="flex justify-end gap-1.5">
                      {canManage ? (
                        <>
                          {!account.isPrincipal && account.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => requestPrincipal(account)}
                              disabled={busyId === account.id}
                              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                            >
                              {busyId === account.id ? (
                                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                              ) : (
                                localized(locale, 'Set principal', 'প্রধান করুন')
                              )}
                            </button>
                          ) : null}
                          {account.status === 'ACTIVE' && !account.isPrincipal ? (
                            <button
                              type="button"
                              onClick={() => requestStatus(account, 'INACTIVE')}
                              disabled={busyId === account.id}
                              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px] hover:border-ql-danger/50 hover:text-ql-danger"
                            >
                              {localized(locale, 'Deactivate', 'নিষ্ক্রিয় করুন')}
                            </button>
                          ) : null}
                          {account.status === 'INACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => requestStatus(account, 'ACTIVE')}
                              disabled={busyId === account.id}
                              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                            >
                              {localized(locale, 'Reactivate', 'সক্রিয় করুন')}
                            </button>
                          ) : null}
                          {account.isPrincipal ? (
                            <span className="inline-flex items-center gap-1 px-1 text-[12px] text-ql-success">
                              <CheckCircle2 size={12} aria-hidden="true" />
                              {localized(locale, 'Required principal', 'নির্ধারিত প্রধান হিসাব')}
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-ql-ink-subtle">{localized(locale, 'Read-only', 'শুধু দেখার জন্য')}</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        locale={locale}
        tone={confirmAction?.kind === 'status' && confirmAction.status === 'INACTIVE' ? 'danger' : 'brand'}
        title={
          confirmAction?.kind === 'principal'
            ? localized(locale, 'Change principal account', 'প্রধান হিসাব পরিবর্তন করুন')
            : confirmAction?.status === 'ACTIVE'
              ? localized(locale, 'Reactivate bank or cash account', 'হিসাব পুনরায় সক্রিয় করুন')
              : localized(locale, 'Deactivate bank or cash account', 'হিসাব নিষ্ক্রিয় করুন')
        }
        description={
          confirmAction
            ? confirmAction.kind === 'principal'
              ? localized(
                  locale,
                  `Make ${confirmAction.account.name} the principal bank/cash account? The current principal will be replaced.`,
                  `${confirmAction.account.name}-কে প্রধান ব্যাংক বা নগদ হিসাব করবেন? বর্তমান প্রধান হিসাবটির পরিবর্তে এটি ব্যবহৃত হবে।`,
                )
              : confirmAction.status === 'ACTIVE'
                ? localized(
                    locale,
                    `Reactivate ${confirmAction.account.name}? It will be selectable for new transactions.`,
                    `${confirmAction.account.name} পুনরায় সক্রিয় করবেন? এটি নতুন লেনদেনের জন্য নির্বাচনযোগ্য হবে।`,
                  )
                : localized(
                    locale,
                    `Deactivate ${confirmAction.account.name}? Existing history remains, but it cannot be selected for new transactions.`,
                    `${confirmAction.account.name} নিষ্ক্রিয় করবেন? পূর্বের লেনদেন অক্ষুণ্ণ থাকবে, তবে নতুন লেনদেনে এটি ব্যবহার করা যাবে না।`,
                  )
            : undefined
        }
        confirmLabel={
          confirmAction?.kind === 'principal'
            ? localized(locale, 'Set as principal', 'প্রধান হিসাব করুন')
            : confirmAction?.status === 'ACTIVE'
              ? localized(locale, 'Reactivate', 'সক্রিয় করুন')
              : localized(locale, 'Deactivate', 'নিষ্ক্রিয় করুন')
        }
        loading={confirmAction !== null && busyId === confirmAction.account.id}
        onCancel={() => {
          if (!busyId) setConfirmAction(null);
        }}
        onConfirm={() => {
          void executeConfirmed();
        }}
      />
    </div>
  );
});

export default BankAccountsStep;
