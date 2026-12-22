import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useState, type ReactNode } from 'react';
import { Link, matchPath, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { masterApi } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { queryKeys } from '../../query/keys';
import { setupApi, type BankAccount, type FiscalPeriod } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { formatDate, statusChip } from './bankingUi';
import { XeroReconcileFeedPanel } from './XeroReconcileFeedPanel';

const ImportPanel = lazy(() => import('./ImportPanel').then((m) => ({ default: m.ImportPanel })));
const LineWorkbenchPanel = lazy(() => import('./LineWorkbenchPanel').then((m) => ({ default: m.LineWorkbenchPanel })));
const ReconciliationPanel = lazy(() =>
  import('./ReconciliationPanel').then((m) => ({ default: m.ReconciliationPanel })),
);
const FeeRulesPanel = lazy(() => import('./FeeRulesPanel').then((m) => ({ default: m.FeeRulesPanel })));
const TransfersPanel = lazy(() => import('./TransfersPanel').then((m) => ({ default: m.TransfersPanel })));
const MfsSettlementStudioPanel = lazy(() =>
  import('./MfsSettlementStudioPanel').then((m) => ({ default: m.MfsSettlementStudioPanel })),
);
const PdcChequesPanel = lazy(() => import('./PdcChequesPanel').then((m) => ({ default: m.PdcChequesPanel })));
const PettyCashPanel = lazy(() => import('./PettyCashPanel').then((m) => ({ default: m.PettyCashPanel })));

const BASE = '/app/banking';
type Localize = (en: string, bn: string) => string;
const NAV_STYLE =
  'border-b-2 border-transparent px-2.5 py-2 text-[13px] font-medium text-ql-ink-muted hover:text-ql-ink aria-[current=page]:border-ql-accent aria-[current=page]:text-ql-ink';

export function selectReconcileBankAccount(
  accounts: readonly Pick<BankAccount, 'id' | 'isPrincipal' | 'status'>[],
  current: string,
  requested?: string,
): string {
  if (current && (current === requested || accounts.some((bank) => bank.id === current))) return current;
  return (
    accounts.find((bank) => bank.isPrincipal && bank.status === 'ACTIVE')?.id ??
    accounts.find((bank) => bank.status === 'ACTIVE')?.id ??
    accounts[0]?.id ??
    ''
  );
}

async function loadBankingReferences(companyId: string) {
  const [bankResponse, accountResponse, periodResponse, firstParties] = await Promise.all([
    setupApi.bankAccounts(companyId),
    setupApi.accounts(companyId),
    setupApi.periods(companyId),
    masterApi.parties(companyId, { pageSize: 100 }),
  ]);
  const parties = [...firstParties.parties];
  for (let page = 2; page <= Math.ceil(firstParties.total / 100); page += 1) {
    const result = await masterApi.parties(companyId, { page, pageSize: 100 });
    parties.push(...result.parties);
  }
  return {
    banks: bankResponse.bankAccounts,
    accounts: accountResponse.accounts,
    periods: periodResponse.periods,
    parties,
  };
}

function BankAccountsView({ banks, L }: { banks: BankAccount[]; L: Localize }) {
  const { locale } = usePreferences();
  return (
    <section className="ql-card min-w-0 space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{L('Bank, cash and MFS accounts', 'ব্যাংক, নগদ ও এমএফএস হিসাব')}</h2>
        <Link to="/app/setup" className="ql-btn ql-btn-secondary">
          {L('Manage accounts', 'হিসাব পরিচালনা')}
        </Link>
      </div>
      <DataTableContainer>
        <table className="ql-table w-full min-w-[720px] text-start text-[13px]">
          <thead>
            <tr>
              <th scope="col">{L('Account', 'হিসাব')}</th>
              <th scope="col">{L('Kind / provider', 'ধরন / সেবাদাতা')}</th>
              <th scope="col">{L('GL mapping', 'জিএল ম্যাপিং')}</th>
              <th scope="col" className="text-end">
                {L('Opening balance', 'প্রারম্ভিক স্থিতি')}
              </th>
              <th scope="col">{L('Status', 'অবস্থা')}</th>
              <th scope="col">{L('Created', 'তৈরির তারিখ')}</th>
            </tr>
          </thead>
          <tbody>
            {banks.map((bank) => (
              <tr key={bank.id}>
                <td>
                  <span className="font-medium">{bank.name}</span>{' '}
                  <span className="ql-num text-ql-ink-muted">{bank.maskedNumber}</span>
                </td>
                <td>
                  {humanizeEnumLabel(bank.kind, locale)} · {bank.provider ?? '—'}
                </td>
                <td>
                  <span className="ql-num">{bank.glAccountCode}</span> · {bank.glAccountName}
                </td>
                <td className="ql-num ql-money text-end">{bank.openingBdt}</td>
                <td>{statusChip(bank.status, locale)}</td>
                <td className="ql-num">{formatDate(bank.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>
    </section>
  );
}

function AccountStrip({
  banks,
  selectedBankId,
  choose,
  L,
}: {
  banks: BankAccount[];
  selectedBankId: string;
  choose: (id: string) => void;
  L: Localize;
}) {
  const { locale, money } = usePreferences();
  return (
    <div
      aria-label={L('Bank accounts', 'ব্যাংক হিসাবসমূহ')}
      role="group"
      className="flex min-w-0 gap-2 overflow-x-auto rounded-ql-control p-1"
    >
      {banks.map((bank) => (
        <button
          type="button"
          key={bank.id}
          aria-pressed={bank.id === selectedBankId}
          onClick={() => choose(bank.id)}
          className="flex w-44 max-w-full shrink-0 flex-col items-start gap-1 rounded-ql-control border border-ql-border bg-ql-surface px-3 py-2 text-start hover:border-ql-border-strong aria-[pressed=true]:border-ql-accent aria-[pressed=true]:bg-ql-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus"
        >
          <span className="max-w-full truncate text-[13px] font-semibold text-ql-ink">{bank.name}</span>
          <span className="ql-num text-xs text-ql-ink-muted">
            {bank.maskedNumber ?? bank.glAccountCode} · {humanizeEnumLabel(bank.kind, locale)}
          </span>
          <span className="ql-num text-xs text-ql-ink">
            {L('Opening', 'প্রারম্ভিক')} {money(BigInt(bank.openingPoisha))}
          </span>
        </button>
      ))}
    </div>
  );
}

function BankViews({
  companyId,
  banks,
  accounts,
  periods,
  parties,
}: Awaited<ReturnType<typeof loadBankingReferences>> & { companyId: string }) {
  const auth = useAuth();
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const client = useQueryClient();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const target = matchPath(BASE + '/reconcile/:bankAccountId/:lineId', pathname)?.params;
  const [bankChoice, setBankChoice] = useState('');
  const [periodChoice, setPeriodChoice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const bankId = selectReconcileBankAccount(banks, target?.bankAccountId ?? bankChoice, target?.bankAccountId);
  const bank = banks.find((account) => account.id === bankId);
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canView = auth.hasCompanyPermission('VIEW_REPORTS');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canExport = auth.hasCompanyPermission('EXPORT_DATA');
  const canManage = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');
  const canUseMfs = auth.pilotScopeProfile !== 'service_sme';
  const refresh = useCallback(() => {
    setRefreshKey((value) => value + 1);
    void client.invalidateQueries({ queryKey: queryKeys.banking.all(companyId) });
    void client.invalidateQueries({ queryKey: queryKeys.dashboard.commandCenter(companyId) });
  }, [client, companyId]);
  const choose = (id: string) => {
    setBankChoice(id);
    if (target?.bankAccountId && target.bankAccountId !== id) navigate(BASE + '/reconcile' + search);
  };
  const title = L('Banking & reconciliation', 'ব্যাংকিং ও মিলকরণ');
  const navigation = [
    ['accounts', 'Accounts', 'হিসাব', true],
    ['reconcile', 'Reconcile', 'মিলকরণ', true],
    ['transfers', 'Transfers', 'স্থানান্তর', true],
    ['cheques', 'Cheques', 'চেক', canView],
    ['petty-cash', 'Petty cash', 'খুচরা নগদ', canView],
    ['mfs', 'MFS studio', 'এমএফএস স্টুডিও', canUseMfs],
  ] as const;
  const needsAccount = (
    <Notice
      message={L('Select an available account to continue.', 'চালিয়ে যেতে একটি উপলভ্য হিসাব নির্বাচন করুন।')}
      tone="warning"
    />
  );
  const denied = (
    <Notice
      message={L('Your role cannot open this banking view.', 'আপনার ভূমিকা থেকে এই ব্যাংকিং দৃশ্যটি খোলা যাবে না।')}
      tone="warning"
    />
  );
  const loading = (
    <div aria-busy="true" className="space-y-2">
      <div className="ql-skeleton h-11 rounded-ql-control" />
      <div className="ql-skeleton h-40 rounded-ql-control" />
    </div>
  );
  const view = bank && (
    <XeroReconcileFeedPanel
      key={bank.id}
      companyId={companyId}
      bank={bank}
      banks={banks}
      accounts={accounts}
      parties={parties}
      canPost={canPost}
      canView={canView}
    />
  );
  const workbench = bank && (
    <LineWorkbenchPanel
      key={bank.id + ':' + (target?.lineId ?? '')}
      initialLineId={target?.lineId}
      companyId={companyId}
      bank={bank}
      accounts={accounts}
      parties={parties}
      canPost={canPost}
      canApprove={canApprove}
      canView={canView}
      refreshKey={refreshKey}
      onChanged={refresh}
    />
  );

  function reconcile(child: ReactNode) {
    return (
      <div className="min-w-0 space-y-3">
        <nav aria-label={L('Reconciliation views', 'মিলকরণের দৃশ্যসমূহ')} className="flex flex-wrap gap-1">
          <NavLink to={BASE + '/reconcile'} end className={NAV_STYLE}>
            {L('Queue', 'মিলকরণ তালিকা')}
          </NavLink>
          <NavLink
            to={BASE + '/reconcile/workbench'}
            className={NAV_STYLE}
            aria-current={target?.lineId ? 'page' : undefined}
          >
            {L('Line workbench', 'লাইন ওয়ার্কবেঞ্চ')}
          </NavLink>
          {canPost && (
            <NavLink to={BASE + '/reconcile/import'} className={NAV_STYLE}>
              {L('Import statement', 'বিবরণী আমদানি')}
            </NavLink>
          )}
          {canView && (
            <NavLink to={BASE + '/reconcile/period'} className={NAV_STYLE}>
              {L('Period reconciliation', 'সময়কাল মিলকরণ')}
            </NavLink>
          )}
        </nav>
        {child ?? needsAccount}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      <h1 className="text-xl font-semibold text-ql-ink">{title}</h1>
      <nav aria-label={title} className="flex flex-wrap gap-1 border-b border-ql-border">
        {navigation
          .filter(([, , , visible]) => visible)
          .map(([path, en, bn]) => (
            <NavLink key={path} to={BASE + '/' + path} className={NAV_STYLE}>
              {L(en, bn)}
            </NavLink>
          ))}
      </nav>
      {banks.length ? (
        <AccountStrip banks={banks} selectedBankId={bankId} choose={choose} L={L} />
      ) : (
        <Notice
          message={L(
            'Add an account in Company Setup to import statements.',
            'বিবরণী আমদানি করতে কোম্পানি সেটআপে একটি হিসাব যোগ করুন।',
          )}
        />
      )}
      {bank && bank.status !== 'ACTIVE' && (
        <Notice message={L('This account is inactive.', 'এই হিসাবটি নিষ্ক্রিয়।')} tone="warning" />
      )}
      <Suspense fallback={loading}>
        <Routes>
          <Route index element={<Navigate to={BASE + '/reconcile' + search} replace />} />
          <Route
            path="accounts"
            element={
              <div className="min-w-0 space-y-3">
                {canView && (
                  <Link to={BASE + '/accounts/fee-rules'} className="ql-btn ql-btn-secondary ql-btn-sm">
                    {L('Bank fee rules', 'ব্যাংক ফি নিয়ম')}
                  </Link>
                )}
                <BankAccountsView banks={banks} L={L} />
              </div>
            }
          />
          <Route
            path="accounts/fee-rules"
            element={
              canView ? (
                bank ? (
                  <FeeRulesPanel
                    companyId={companyId}
                    banks={banks}
                    accounts={accounts}
                    selectedBankId={bank.id}
                    canManage={canManage}
                    refreshKey={refreshKey}
                    onChanged={refresh}
                  />
                ) : (
                  needsAccount
                )
              ) : (
                denied
              )
            }
          />
          <Route path="reconcile" element={reconcile(view)} />
          <Route path="reconcile/workbench" element={reconcile(workbench)} />
          <Route path="reconcile/:bankAccountId/:lineId" element={reconcile(workbench)} />
          <Route
            path="reconcile/import"
            element={reconcile(
              canPost
                ? bank && (
                    <ImportPanel
                      key={bank.id}
                      companyId={companyId}
                      bankAccountId={bank.id}
                      bankName={bank.name}
                      canPost={canPost && bank.status === 'ACTIVE'}
                      onImported={refresh}
                    />
                  )
                : denied,
            )}
          />
          <Route
            path="reconcile/period"
            element={reconcile(
              canView
                ? bank && (
                    <ReconciliationPanel
                      key={bank.id}
                      companyId={companyId}
                      bankAccountId={bank.id}
                      bankName={bank.name}
                      periods={periods}
                      periodId={periodChoice || defaultPeriod(periods)}
                      onPeriodChange={setPeriodChoice}
                      canPrepare={canPost}
                      canReview={canApprove}
                      canExport={canExport}
                      refreshKey={refreshKey}
                      onChanged={refresh}
                    />
                  )
                : denied,
            )}
          />
          <Route
            path="transfers"
            element={
              <TransfersPanel
                companyId={companyId}
                banks={banks}
                canPost={canPost}
                canReverse={canReverse}
                refreshKey={refreshKey}
                onChanged={refresh}
              />
            }
          />
          <Route
            path="cheques"
            element={
              canView ? (
                <PdcChequesPanel
                  companyId={companyId}
                  banks={banks}
                  accounts={accounts}
                  parties={parties}
                  selectedBankId={bankId}
                  canPost={canPost}
                  refreshKey={refreshKey}
                  onChanged={refresh}
                />
              ) : (
                denied
              )
            }
          />
          <Route
            path="petty-cash"
            element={
              canView ? (
                <PettyCashPanel
                  companyId={companyId}
                  banks={banks}
                  accounts={accounts}
                  selectedBankId={bankId}
                  canPost={canPost}
                  refreshKey={refreshKey}
                  onChanged={refresh}
                />
              ) : (
                denied
              )
            }
          />
          <Route
            path="mfs"
            element={
              canUseMfs ? (
                <MfsSettlementStudioPanel
                  companyId={companyId}
                  canPost={canPost}
                  refreshKey={refreshKey}
                  onChanged={refresh}
                />
              ) : (
                denied
              )
            }
          />
          <Route path="*" element={<Navigate to={BASE + '/reconcile' + search} replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}

function defaultPeriod(periods: FiscalPeriod[]) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    periods.find((period) => period.startDate <= today && period.endDate >= today)?.id ??
    periods.find((period) => period.status === 'OPEN')?.id ??
    periods.at(-1)?.id ??
    ''
  );
}

export default function BankingPage() {
  const companyId = useAuth().activeCompany?.id ?? '';
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const refs = useQuery({
    queryKey: [...queryKeys.banking.all(companyId), 'refs'],
    queryFn: () => loadBankingReferences(companyId),
    enabled: Boolean(companyId),
    staleTime: 60_000,
  });
  if (!companyId)
    return (
      <Notice
        message={L(
          'Choose a company before working with bank statements.',
          'ব্যাংক বিবরণীর কাজ করার আগে একটি কোম্পানি নির্বাচন করুন।',
        )}
      />
    );
  return (
    <div className="min-w-0 space-y-3">
      {refs.isError && (
        <div className="space-y-2">
          <ErrorBanner
            message={L(apiErrorMessage(refs.error, locale), 'ব্যাংক হিসাব লোড করা যায়নি।')}
            locale={locale}
          />
          <button type="button" className="ql-btn ql-btn-secondary" onClick={() => void refs.refetch()}>
            {L('Retry', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      )}
      {refs.data ? (
        <BankViews key={companyId} companyId={companyId} {...refs.data} />
      ) : (
        !refs.isError && (
          <div aria-busy="true" aria-label={L('Loading banking', 'ব্যাংকিং লোড হচ্ছে')} className="space-y-3">
            <div className="ql-skeleton h-12 rounded-ql-control" />
            <div className="ql-skeleton h-16 rounded-ql-control" />
            <div className="ql-skeleton h-44 rounded-ql-control" />
          </div>
        )
      )}
    </div>
  );
}
