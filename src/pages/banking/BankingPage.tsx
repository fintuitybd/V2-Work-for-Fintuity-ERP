import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Landmark, Settings2, ShieldCheck, Smartphone, TriangleAlert, Wallet } from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { masterApi, type Party } from '../../masters/api';
import { setupApi, type BankAccount, type FiscalPeriod, type SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { XeroReconcileFeedPanel } from './XeroReconcileFeedPanel';
import { ImportPanel } from './ImportPanel';
import { LineWorkbenchPanel, type BankLineSummary } from './LineWorkbenchPanel';
import { ReconciliationPanel } from './ReconciliationPanel';
import { FeeRulesPanel } from './FeeRulesPanel';
import { TransfersPanel } from './TransfersPanel';
import { MfsSettlementStudioPanel } from './MfsSettlementStudioPanel';
import { PdcChequesPanel } from './PdcChequesPanel';
import { PettyCashPanel } from './PettyCashPanel';
import { formatDate, statusChip, TerraProgressBar } from './bankingUi';

type WorkspaceTab = 'RECONCILE' | 'ACCOUNTS' | 'MFS_STUDIO' | 'INSTRUMENTS';
type ReconcileView = 'FEED' | 'WORKBENCH' | 'IMPORT' | 'RECONCILIATION';
type AccountsView = 'TRANSFERS' | 'DIRECTORY' | 'FEES';
type InstrumentsView = 'PDC_CHEQUES' | 'PETTY_CASH';

function iconFor(kind: string) {
  if (kind === 'MFS') return <Smartphone size={15} />;
  if (kind === 'CASH') return <Banknote size={15} />;
  return <Landmark size={15} />;
}

export function selectReconcileBankAccount(
  accounts: readonly Pick<BankAccount, 'id' | 'isPrincipal' | 'status'>[],
  current: string,
  requested?: string,
): string {
  if (current && (current === requested || accounts.some((bank) => bank.id === current))) return current;
  return accounts.find((bank) => bank.isPrincipal && bank.status === 'ACTIVE')?.id ??
    accounts.find((bank) => bank.status === 'ACTIVE')?.id ??
    accounts[0]?.id ??
    '';
}

export default function BankingPage({
  initialTarget,
}: { initialTarget?: { bankAccountId: string; lineId: string } } = {}) {
  const auth = useAuth();
  const { locale } = usePreferences();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [tab, setTab] = useState<WorkspaceTab>('RECONCILE');
  const [reconcileView, setReconcileView] = useState<ReconcileView>(initialTarget ? 'WORKBENCH' : 'FEED');
  const [accountsView, setAccountsView] = useState<AccountsView>('TRANSFERS');
  const [instrumentsView, setInstrumentsView] = useState<InstrumentsView>('PDC_CHEQUES');
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [selectedBankId, setSelectedBankId] = useState(initialTarget?.bankAccountId ?? '');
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
      setSelectedBankId((current) => selectReconcileBankAccount(bankResponse.bankAccounts, current, initialTarget?.bankAccountId));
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
  }, [companyId, initialTarget?.bankAccountId]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const selectedBank = banks.find((bank) => bank.id === selectedBankId) ?? null;
  const selectedPeriod = periods.find((period) => period.id === periodId) ?? null;
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  const tabs: Array<{
    key: WorkspaceTab;
    en: string;
    bn: string;
    icon: typeof Landmark;
    visible?: boolean;
  }> = useMemo(
    () => [
      { key: 'RECONCILE', en: 'Reconcile Feed', bn: 'রিকনসাইল ফিড', icon: ShieldCheck },
      { key: 'ACCOUNTS', en: 'Accounts & Transfers', bn: 'হিসাব ও স্থানান্তর', icon: Landmark },
      {
        key: 'MFS_STUDIO',
        en: 'MFS Studio',
        bn: 'এমএফএস স্টুডিও',
        icon: Smartphone,
        visible: auth.pilotScopeProfile !== 'service_sme',
      },
      { key: 'INSTRUMENTS', en: 'PDC & Petty Cash', bn: 'পিডিসি ও পেটি ক্যাশ', icon: Wallet, visible: canViewReports },
    ],
    [auth.pilotScopeProfile, canViewReports],
  );

  useEffect(() => {
    if (auth.pilotScopeProfile === 'service_sme' && tab === 'MFS_STUDIO') {
      setTab('RECONCILE');
    }
  }, [auth.pilotScopeProfile, tab]);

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
        title={L('Banking & reconciliation', 'ব্যাংকিং ও মিলকরণ')}
        description={L(
          'Reconcile bank and MFS lines, post transfers, settle payment gateways and manage period sign-offs.',
          'ব্যাংক ও এমএফএস লাইন মেলান, স্থানান্তর পোস্ট করুন, পেমেন্ট গেটওয়ে নিষ্পত্তি করুন এবং সময়কাল অনুমোদন করুন।',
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
                      <span className="ql-num ql-money text-[17px] font-semibold text-ql-ink">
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

      <nav className="ql-tab-bar" aria-label={L('Banking workspaces', 'ব্যাংকিং কার্যস্থানসমূহ')}>
        {visibleTabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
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
          );
        })}
      </nav>

      {!selectedBank || !selectedBankId ? (
        <Notice message={L('Select a bank account to continue.', 'চালিয়ে যেতে একটি ব্যাংক হিসাব নির্বাচন করুন।')} tone="warning" />
      ) : tab === 'RECONCILE' ? (
        <div className="space-y-4">
          <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Reconcile sub-views', 'মিলকরণ উপ-দৃশ্য')}>
            {([
              { key: 'FEED' as const, en: 'Reconcile Feed', bn: 'রিকনসাইল ফিড', visible: true },
              { key: 'WORKBENCH' as const, en: 'Line Workbench', bn: 'লাইন ওয়ার্কবেঞ্চ', visible: true },
              { key: 'IMPORT' as const, en: 'Import Statement', bn: 'স্টেটমেন্ট আমদানি', visible: canPost },
              { key: 'RECONCILIATION' as const, en: 'Period Reconciliation', bn: 'সময়কাল মিলকরণ', visible: canViewReports },
            ])
              .filter((v) => v.visible)
              .map((view) => (
                <button
                  key={view.key}
                  type="button"
                  role="tab"
                  aria-selected={reconcileView === view.key}
                  data-active={reconcileView === view.key}
                  onClick={() => setReconcileView(view.key)}
                  className="ql-seg-item text-xs"
                >
                  {L(view.en, view.bn)}
                </button>
              ))}
          </div>

          {reconcileView === 'FEED' ? (
            <XeroReconcileFeedPanel
              companyId={companyId}
              bank={selectedBank}
              banks={banks}
              accounts={accounts}
              parties={parties}
              canPost={canPost}
              canView={canViewReports}
              refreshKey={refreshKey}
              onChanged={refresh}
              onSummaryChange={handleSummaryChange}
              onOpenWorkbench={() => setReconcileView('WORKBENCH')}
            />
          ) : reconcileView === 'WORKBENCH' ? (
            <LineWorkbenchPanel
              key={selectedBank.id}
              initialLineId={selectedBank.id === initialTarget?.bankAccountId ? initialTarget.lineId : undefined}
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
          ) : reconcileView === 'IMPORT' ? (
            <ImportPanel
              companyId={companyId}
              bankAccountId={selectedBank.id}
              bankName={selectedBank.name}
              canPost={canPost}
              onImported={refresh}
            />
          ) : (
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
          )}
        </div>
      ) : tab === 'ACCOUNTS' ? (
        <div className="space-y-4">
          <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Accounts and transfers sub-views', 'হিসাব ও স্থানান্তর উপ-দৃশ্য')}>
            {([
              { key: 'TRANSFERS' as const, en: 'Transfers', bn: 'স্থানান্তর', visible: true },
              { key: 'DIRECTORY' as const, en: 'Bank Accounts', bn: 'ব্যাংক হিসাব', visible: true },
              { key: 'FEES' as const, en: 'Fee Rules', bn: 'ফি নিয়ম', visible: canViewReports },
            ])
              .filter((v) => v.visible)
              .map((view) => (
                <button
                  key={view.key}
                  type="button"
                  role="tab"
                  aria-selected={accountsView === view.key}
                  data-active={accountsView === view.key}
                  onClick={() => setAccountsView(view.key)}
                  className="ql-seg-item text-xs"
                >
                  {L(view.en, view.bn)}
                </button>
              ))}
          </div>

          {accountsView === 'TRANSFERS' ? (
            <TransfersPanel
              companyId={companyId}
              banks={banks}
              canPost={canPost}
              canReverse={canReverse}
              refreshKey={refreshKey}
              onChanged={refresh}
            />
          ) : accountsView === 'FEES' ? (
            <FeeRulesPanel
              companyId={companyId}
              banks={banks}
              accounts={accounts}
              selectedBankId={selectedBank.id}
              canManage={canManageSettings}
              refreshKey={refreshKey}
              onChanged={refresh}
            />
          ) : (
            <section className="ql-apple-card rounded-ql-card overflow-hidden">
              <div className="ql-card-header">
                <div>
                  <h2 className="text-[20px] font-semibold text-ql-ink">{L('Bank, cash and MFS accounts', 'ব্যাংক, নগদ ও এমএফএস হিসাব')}</h2>
                </div>
                <Link to="/app/setup" className="ql-btn ql-btn-primary min-h-11 text-[13px]">
                  <Settings2 size={15} aria-hidden="true" /> {L('Create or edit accounts', 'হিসাব তৈরি বা সম্পাদনা')}
                </Link>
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
                        <td className="ql-num ql-money text-right">{bank.openingBdt}</td>
                        <td>{statusChip(bank.status, locale)}</td>
                        <td className="ql-num">{formatDate(bank.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTableContainer>
            </section>
          )}
        </div>
      ) : tab === 'MFS_STUDIO' ? (
        <MfsSettlementStudioPanel
          companyId={companyId}
          canPost={canPost}
          refreshKey={refreshKey}
          onChanged={refresh}
        />
      ) : (
        <div className="space-y-4">
          <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Instruments sub-views', 'ইন্সট্রুমেন্ট উপ-দৃশ্য')}>
            {([
              { key: 'PDC_CHEQUES' as const, en: 'PDC Cheques', bn: 'পিডিসি চেক' },
              { key: 'PETTY_CASH' as const, en: 'Petty Cash', bn: 'পেটি ক্যাশ' },
            ]).map((view) => (
              <button
                key={view.key}
                type="button"
                role="tab"
                aria-selected={instrumentsView === view.key}
                data-active={instrumentsView === view.key}
                onClick={() => setInstrumentsView(view.key)}
                className="ql-seg-item text-xs"
              >
                {L(view.en, view.bn)}
              </button>
            ))}
          </div>

          {instrumentsView === 'PDC_CHEQUES' ? (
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
          ) : (
            <PettyCashPanel
              companyId={companyId}
              banks={banks}
              accounts={accounts}
              selectedBankId={selectedBank.id}
              canPost={canPost}
              refreshKey={refreshKey}
              onChanged={refresh}
            />
          )}
        </div>
      )}

      {selectedPeriod && tab === 'RECONCILE' && reconcileView === 'RECONCILIATION' ? (
        <p className="text-xs text-ql-ink-muted">
          {L('Selected period', 'নির্বাচিত সময়কাল')}: <span className="ql-num">{selectedPeriod.code}</span> · {humanizeEnumLabel(selectedPeriod.status, locale)}
        </p>
      ) : null}
    </div>
  );
}
