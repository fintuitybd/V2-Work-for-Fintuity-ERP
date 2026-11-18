import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Landmark, Settings2, ShieldCheck, Smartphone, TriangleAlert } from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { masterApi, type Party } from '../../masters/api';
import { setupApi, type BankAccount, type FiscalPeriod, type SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { ImportPanel } from './ImportPanel';
import { LineWorkbenchPanel, type BankLineSummary } from './LineWorkbenchPanel';
import { ReconciliationPanel } from './ReconciliationPanel';
import { FeeRulesPanel } from './FeeRulesPanel';
import { TransfersPanel } from './TransfersPanel';
import { MfsSettlementStudioPanel } from './MfsSettlementStudioPanel';
import { PdcChequesPanel } from './PdcChequesPanel';
import { PettyCashPanel } from './PettyCashPanel';
import { formatDate, statusChip, TerraProgressBar } from './bankingUi';

type TabKey =
  | 'QUEUE'
  | 'IMPORT'
  | 'RECONCILIATION'
  | 'FEES'
  | 'TRANSFERS'
  | 'PDC_CHEQUES'
  | 'PETTY_CASH'
  | 'ACCOUNTS'
  | 'MFS_STUDIO';

function iconFor(kind: string) {
  if (kind === 'MFS') return <Smartphone size={15} />;
  if (kind === 'CASH') return <Banknote size={15} />;
  return <Landmark size={15} />;
}

export default function BankingPage() {
  const auth = useAuth();
  const { locale } = usePreferences();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [tab, setTab] = useState<TabKey>('QUEUE');
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [bankSummaries, setBankSummaries] = useState<Record<string, BankLineSummary>>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleSummaryChange = useCallback((summary: BankLineSummary) => {
    setBankSummaries((prev) => {
      const cur = prev[summary.bankId];
      if (
        cur &&
        cur.total === summary.total &&
        cur.matched === summary.matched &&
        cur.partial === summary.partial &&
        cur.unmatched === summary.unmatched &&
        cur.categorized === summary.categorized &&
        cur.excluded === summary.excluded
      ) {
        return prev;
      }
      return { ...prev, [summary.bankId]: summary };
    });
  }, []);

  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canExport = auth.hasCompanyPermission('EXPORT_DATA');
  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');

  const loadRefs = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [bankResponse, accountResponse, periodResponse, partyResponse] = await Promise.all([
        setupApi.bankAccounts(companyId),
        setupApi.accounts(companyId),
        setupApi.periods(companyId),
        masterApi.parties(companyId, { pageSize: 100 }),
      ]);
      setBanks(bankResponse.bankAccounts);
      setAccounts(accountResponse.accounts);
      setPeriods(periodResponse.periods);
      setParties(partyResponse.parties);
      setSelectedBankId((current) => {
        if (current && bankResponse.bankAccounts.some((bank) => bank.id === current)) return current;
        return (
          bankResponse.bankAccounts.find((bank) => bank.isPrincipal && bank.status === 'ACTIVE')?.id ??
          bankResponse.bankAccounts.find((bank) => bank.status === 'ACTIVE')?.id ??
          bankResponse.bankAccounts[0]?.id ??
          ''
        );
      });
      setPeriodId((current) => {
        if (current && periodResponse.periods.some((period) => period.id === current)) return current;
        const today = new Date().toISOString().slice(0, 10);
        return (
          periodResponse.periods.find((period) => period.startDate <= today && period.endDate >= today)?.id ??
          periodResponse.periods.find((period) => period.status === 'OPEN')?.id ??
          periodResponse.periods[periodResponse.periods.length - 1]?.id ??
          ''
        );
      });
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const selectedBank = banks.find((bank) => bank.id === selectedBankId) ?? null;
  const selectedPeriod = periods.find((period) => period.id === periodId) ?? null;
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  const tabs: Array<{
    key: TabKey;
    group: 'core' | 'instruments' | 'setup';
    en: string;
    bn: string;
    icon: typeof Landmark;
    visible?: boolean;
  }> = useMemo(
    () => [
      { key: 'QUEUE', group: 'core', en: 'Statement queue', bn: 'স্টেটমেন্ট সারি', icon: Landmark },
      { key: 'IMPORT', group: 'core', en: 'Import', bn: 'আমদানি', icon: Banknote, visible: canPost },
      { key: 'RECONCILIATION', group: 'core', en: 'Reconciliation', bn: 'মিলকরণ', icon: ShieldCheck, visible: canViewReports },
      { key: 'PDC_CHEQUES', group: 'instruments', en: 'PDC cheques', bn: 'পিডিসি চেক', icon: Landmark, visible: canViewReports },
      { key: 'PETTY_CASH', group: 'instruments', en: 'Petty cash', bn: 'পেটি ক্যাশ', icon: Banknote, visible: canViewReports },
      { key: 'TRANSFERS', group: 'instruments', en: 'Transfers', bn: 'স্থানান্তর', icon: Banknote },
      { key: 'MFS_STUDIO', group: 'instruments', en: 'MFS & PGW settlement', bn: 'এমএফএস ও পিজিডব্লিউ নিষ্পত্তি', icon: Smartphone },
      { key: 'FEES', group: 'setup', en: 'Fee rules', bn: 'ফি নিয়ম', icon: Settings2, visible: canViewReports },
      { key: 'ACCOUNTS', group: 'setup', en: 'Bank accounts', bn: 'ব্যাংক হিসাব', icon: Landmark },
    ],
    [canPost, canViewReports],
  );

  const cardBanks = useMemo(() => {
    if (banks.length <= 4) return banks;
    const selected = banks.find((b) => b.id === selectedBankId);
    const others = banks.filter((b) => b.id !== selectedBankId).slice(0, 3);
    return selected ? [selected, ...others] : banks.slice(0, 4);
  }, [banks, selectedBankId]);

  if (!companyId) {
    return (
      <section className="ql-apple-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold text-ql-ink">{L('No company selected', 'কোনো কোম্পানি নির্বাচিত নেই')}</h2>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L('Choose a company before working with bank statements.', 'ব্যাংক স্টেটমেন্টের কাজ করার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label={L('Loading bank accounts and periods', 'ব্যাংক হিসাব ও সময়কাল লোড হচ্ছে')}>
        <div className="ql-apple-card ql-card-pad space-y-3">
          <div className="ql-skeleton h-7 w-72" />
          <div className="ql-skeleton h-4 w-full max-w-xl" />
        </div>
        <div className="ql-apple-card ql-card-pad space-y-3">
          <div className="ql-skeleton h-11 w-full" />
          <div className="ql-skeleton h-48 w-full" />
        </div>
      </div>
    );
  }

  const visibleTabs = tabs.filter((entry) => entry.visible !== false);

  return (
    <div className="space-y-4">
      <PageHeader
        title={L('Statements, matching & reconciliation', 'স্টেটমেন্ট, মিলকরণ ও স্বাক্ষর')}
        description={L(
          'Upload statements as source evidence, match each line clearly against posted ledger entries (or split across entries), record fees or new journal requests, and pass reconciliations to a teammate for review.',
          'উৎস প্রমাণ হিসেবে ব্যাংক ও এমএফএস স্টেটমেন্ট আপলোড করুন, প্রতিটি লাইন পোস্টকৃত জার্নালের সাথে স্পষ্টভাবে মেলান, ফি বা নতুন জার্নাল অনুরোধ যোগ করুন এবং সহকর্মীর পর্যালোচনার জন্য প্রস্তুত করুন।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-neutral"><ShieldCheck size={13} aria-hidden="true" /> {L('Explicit line matching', 'সুস্পষ্ট লাইন মিলকরণ')}</span>
            <span className="ql-badge ql-badge-warning"><TriangleAlert size={13} aria-hidden="true" /> {L('Two-person review', 'দ্বৈত পর্যালোচনা')}</span>
            {selectedBank ? <span className="ql-badge ql-badge-brand">{selectedBank.name}</span> : null}
          </>
        }
      />

      {error ? <ErrorBanner message={error} /> : null}
      {banks.length === 0 ? (
        <Notice
          message={L(
            'No bank, cash or MFS account is set up yet. Add one in Company Setup linked to an active Bank & MFS asset account.',
            'এখনও কোনো ব্যাংক, নগদ বা এমএফএস হিসাব নেই। কোম্পানি সেটআপে একটি সক্রিয় ব্যাংক ও এমএফএস সম্পদ হিসাবের সাথে যুক্ত করে তৈরি করুন।',
          )}
          tone="warning"
        />
      ) : null}

      {banks.length > 0 ? (
        <section className="space-y-3" aria-label={L('Active accounts', 'সক্রিয় হিসাবসমূহ')}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            {banks.length > 4 ? (
              <label className="min-w-[260px] flex-1 max-w-md text-xs font-semibold text-ql-ink-muted">
                {L('Switch bank / cash / MFS account', 'ব্যাংক / নগদ / এমএফএস হিসাব পরিবর্তন করুন')}
                <select
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                  value={selectedBankId}
                  onChange={(event) => setSelectedBankId(event.target.value)}
                >
                  {banks.map((bank) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.name} · {humanizeEnumLabel(bank.kind, locale)} · {bank.glAccountCode} · {humanizeEnumLabel(bank.status, locale)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-xs font-medium text-ql-ink-muted">
                {L(
                  `${banks.length} linked account(s) — select a card to inspect statements, reconciliation and transfers`,
                  `${banks.length}টি সংযুক্ত হিসাব — স্টেটমেন্ট ও মিলকরণ দেখতে একটি কার্ড নির্বাচন করুন`,
                )}
              </p>
            )}
            <Link to="/app/setup" className="ql-btn ql-btn-secondary min-h-10 text-xs">
              <Settings2 size={14} aria-hidden="true" /> {L('Manage accounts in setup', 'সেটআপে হিসাব পরিচালনা')}
            </Link>
          </div>

          <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-4">
            {cardBanks.map((bank) => {
              const isSelected = bank.id === selectedBankId;
              const summary = bankSummaries[bank.id];
              const pct = summary && summary.total > 0 ? Math.round((summary.matched / summary.total) * 100) : null;
              return (
                <button
                  key={bank.id}
                  type="button"
                  onClick={() => setSelectedBankId(bank.id)}
                  aria-pressed={isSelected}
                  className={`ql-apple-card ql-card-pad flex flex-col justify-between text-left transition-all ${
                    isSelected
                      ? 'border-ql-accent ring-2 ring-ql-accent/35'
                      : 'hover:border-ql-border-strong'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control ${
                          isSelected ? 'bg-ql-accent text-ql-accent-ink' : 'bg-ql-brand-soft text-ql-brand'
                        }`}
                        aria-hidden="true"
                      >
                        {iconFor(bank.kind)}
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <span className="ql-badge ql-badge-neutral">{humanizeEnumLabel(bank.kind, locale)}</span>
                        {bank.isPrincipal ? (
                          <span className="ql-badge ql-badge-brand">{L('Principal', 'প্রধান')}</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-3">
                      <p className="truncate text-[15px] font-semibold text-ql-ink">{bank.name}</p>
                      <p className="mt-0.5 truncate text-xs text-ql-ink-muted">
                        {bank.provider ?? L('No provider', 'সেবাদাতা নেই')} ·{' '}
                        <span className="ql-num">{bank.maskedNumber ?? '—'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2.5 border-t border-ql-border pt-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-ql-ink-muted">{L('Opening', 'প্রারম্ভিক')}</span>
                      <span className="ql-num text-[17px] font-semibold text-ql-ink">
                        ৳ {bank.openingBdt}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="ql-num text-ql-ink-muted">
                        GL {bank.glAccountCode}
                      </span>
                      {statusChip(bank.status, locale)}
                    </div>
                    {summary ? (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-ql-ink-muted">{L('Matched', 'মিলিত')}</span>
                          <span className="ql-num font-semibold text-ql-accent">
                            {pct}% ({summary.matched}/{summary.total})
                          </span>
                        </div>
                        <TerraProgressBar value={summary.matched} max={Math.max(summary.total, 1)} height="sm" />
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedBank && selectedBank.status !== 'ACTIVE' ? (
            <Notice
              message={L(
                `${selectedBank.name} is inactive — history is read-only for new postings.`,
                `${selectedBank.name} নিষ্ক্রিয় — নতুন পোস্টিংয়ের জন্য ইতিহাস কেবল পঠনযোগ্য।`,
              )}
              tone="warning"
            />
          ) : null}
        </section>
      ) : null}

      <nav className="ql-tab-bar" aria-label={L('Banking sections', 'ব্যাংকিং বিভাগসমূহ')}>
        {visibleTabs.map((entry, idx) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          const prev = idx > 0 ? visibleTabs[idx - 1] : null;
          const showDivider = Boolean(prev && prev.group !== entry.group);
          return (
            <div key={entry.key} className="inline-flex items-center">
              {showDivider ? <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-ql-border sm:inline-block" /> : null}
              <button
                type="button"
                onClick={() => {
                  setTab(entry.key);
                  setError(null);
                }}
                aria-current={active ? 'page' : undefined}
                data-active={active}
                className="ql-tab-item"
              >
                <Icon size={15} aria-hidden="true" className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
                {L(entry.en, entry.bn)}
              </button>
            </div>
          );
        })}
      </nav>

      {!selectedBank || !selectedBankId ? (
        <Notice message={L('Select a bank account to continue.', 'চালিয়ে যেতে একটি ব্যাংক হিসাব নির্বাচন করুন।')} tone="warning" />
      ) : tab === 'QUEUE' ? (
        <LineWorkbenchPanel
          companyId={companyId}
          bank={selectedBank}
          accounts={accounts}
          parties={parties}
          canPost={canPost}
          canApprove={canApprove}
          canView={canViewReports}
          refreshKey={refreshKey}
          onChanged={refresh}
          onSummaryChange={handleSummaryChange}
        />
      ) : tab === 'IMPORT' ? (
        <ImportPanel
          companyId={companyId}
          bankAccountId={selectedBank.id}
          bankName={selectedBank.name}
          canPost={canPost}
          onImported={refresh}
        />
      ) : tab === 'RECONCILIATION' ? (
        <ReconciliationPanel
          companyId={companyId}
          bankAccountId={selectedBank.id}
          bankName={selectedBank.name}
          periods={periods}
          periodId={periodId}
          onPeriodChange={setPeriodId}
          canPrepare={canPost}
          canReview={canApprove}
          canExport={canExport}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : tab === 'PDC_CHEQUES' ? (
        <PdcChequesPanel
          companyId={companyId}
          banks={banks}
          accounts={accounts}
          parties={parties}
          selectedBankId={selectedBank.id}
          canPost={canPost}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : tab === 'PETTY_CASH' ? (
        <PettyCashPanel
          companyId={companyId}
          banks={banks}
          accounts={accounts}
          selectedBankId={selectedBank.id}
          canPost={canPost}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : tab === 'FEES' ? (
        <FeeRulesPanel
          companyId={companyId}
          banks={banks}
          accounts={accounts}
          selectedBankId={selectedBank.id}
          canManage={canManageSettings}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : tab === 'TRANSFERS' ? (
        <TransfersPanel
          companyId={companyId}
          banks={banks}
          canPost={canPost}
          canReverse={canReverse}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : tab === 'MFS_STUDIO' ? (
        <MfsSettlementStudioPanel
          companyId={companyId}
          canPost={canPost}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : (
        <section className="ql-apple-card overflow-hidden">
          <div className="ql-card-header">
            <div>
              <h2 className="text-[20px] font-semibold text-ql-ink">{L('Bank, cash and MFS accounts', 'ব্যাংক, নগদ ও এমএফএস হিসাব')}</h2>
            </div>
            <Link to="/app/setup" className="ql-btn ql-btn-primary min-h-11 text-[13px]">
              <Settings2 size={15} aria-hidden="true" /> {L('Create or edit accounts', 'হিসাব তৈরি বা সম্পাদনা')}
            </Link>
          </div>
          <div className="border-b border-ql-border bg-ql-surface-muted/40 px-4 py-3 text-xs leading-relaxed text-ql-ink-muted">
            {L(
              'Account creation, GL mapping, principal selection and deactivation live in company setup. Deactivation is refused while an account is referenced by a receipt, payment, treasury challan, imported statement, transfer or reconciliation.',
              'হিসাব তৈরি, জিএল ম্যাপিং, প্রধান হিসাব নির্বাচন ও নিষ্ক্রিয়করণ কোম্পানি সেটআপে রয়েছে। কোনো রসিদ, পরিশোধ, ট্রেজারি চালান, আমদানি করা স্টেটমেন্ট, স্থানান্তর বা মিলকরণ দ্বারা হিসাব উল্লেখ থাকলে নিষ্ক্রিয়করণ প্রত্যাখ্যান করা হয়।',
            )}
          </div>
          <DataTableContainer>
            <table className="ql-table w-full min-w-[920px] text-left text-xs">
              <caption className="sr-only">{L('Bank, cash and MFS accounts', 'ব্যাংক, নগদ ও এমএফএস হিসাব')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Account', 'হিসাব')}</th>
                  <th scope="col">{L('Kind / provider', 'ধরন / সেবাদাতা')}</th>
                  <th scope="col">{L('Masked number', 'হিসাব নম্বর')}</th>
                  <th scope="col">{L('GL mapping', 'জিএল ম্যাপিং')}</th>
                  <th scope="col" className="text-right">{L('Opening metadata', 'প্রারম্ভিক তথ্য')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col">{L('Created', 'তৈরির তারিখ')}</th>
                </tr>
              </thead>
              <tbody>
                {banks.map((bank) => (
                  <tr key={bank.id} className={bank.status === 'ACTIVE' ? '' : 'bg-ql-surface-muted/30 text-ql-ink-muted'}>
                    <td>
                      <span className="flex items-center gap-2 font-semibold text-ql-ink">{iconFor(bank.kind)} {bank.name}</span>
                      {bank.isPrincipal ? <span className="mt-1 inline-block text-xs font-semibold text-ql-warning">{L('Principal', 'প্রধান')}</span> : null}
                    </td>
                    <td>{humanizeEnumLabel(bank.kind, locale)} · {bank.provider ?? '—'}</td>
                    <td className="ql-num">{bank.maskedNumber ?? '—'}</td>
                    <td><span className="ql-num">{bank.glAccountCode}</span> · {bank.glAccountName}</td>
                    <td className="ql-num text-right">{bank.openingBdt}</td>
                    <td>{statusChip(bank.status, locale)}</td>
                    <td className="ql-num">{formatDate(bank.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        </section>
      )}

      {selectedPeriod && tab === 'RECONCILIATION' ? (
        <p className="text-xs text-ql-ink-muted">
          {L('Selected period', 'নির্বাচিত সময়কাল')}: <span className="ql-num">{selectedPeriod.code}</span> · {humanizeEnumLabel(selectedPeriod.status, locale)}
        </p>
      ) : null}
    </div>
  );
}
