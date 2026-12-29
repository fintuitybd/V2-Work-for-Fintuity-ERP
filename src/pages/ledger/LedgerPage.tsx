import { useQuery } from '@tanstack/react-query';
import { BookOpen, Building2, CalendarClock, FilePlus2, Landmark, Network, Scale } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import type { ServerPermission } from '../../auth/types';
import { SlideOverDrawer } from '../../components/precision/SlideOverDrawer';
import { localized } from '../../core/i18n';
import { ledgerApi } from '../../ledger/api';
import { masterApi } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { setupApi } from '../../setup/api';
import { PageHeader } from '../../shell/PageHeader';
import { ledgerPaths } from '../../shell/workstationPaths';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { ChartOfAccountsPanel } from './ChartOfAccountsPanel';
import { FixedAssetsPanel } from './FixedAssetsPanel';
import { JournalComposer } from './JournalComposer';
import { JournalDetail } from './JournalDetail';
import { JournalListPanel } from './JournalListPanel';
import { OpeningBalancesPanel } from './OpeningBalancesPanel';
import { PeriodsPanel } from './PeriodsPanel';
import { RecurringJournalsPanel } from './RecurringJournalsPanel';
import { TrialBalancePanel } from './TrialBalancePanel';

type TabKey = keyof typeof ledgerPaths;
const TAB_KEYS = Object.keys(ledgerPaths) as TabKey[];

function tabFromQuery(value: string | null): TabKey | null {
  return value && (TAB_KEYS as readonly string[]).includes(value) ? (value as TabKey) : null;
}

const TAB_META: Array<{ key: TabKey; en: string; bn: string; icon: typeof BookOpen; permission?: ServerPermission }> = [
  { key: 'JOURNALS', en: 'Journals', bn: 'জার্নাল', icon: BookOpen, permission: 'VIEW_REPORTS' },
  { key: 'COA', en: 'Chart of accounts', bn: 'হিসাবের তালিকা', icon: Network, permission: 'VIEW_REPORTS' },
  { key: 'NEW', en: 'New journal', bn: 'নতুন জার্নাল', icon: FilePlus2, permission: 'POST_TO_GL' },
  { key: 'TRIAL_BALANCE', en: 'Trial balance', bn: 'রেওয়ামিল', icon: Scale, permission: 'VIEW_REPORTS' },
  {
    key: 'RECURRING',
    en: 'Recurring & accruals',
    bn: 'পৌনঃপুনিক ও বকেয়া',
    icon: CalendarClock,
    permission: 'VIEW_REPORTS',
  },
  { key: 'FIXED_ASSETS', en: 'Fixed assets', bn: 'স্থায়ী সম্পদ', icon: Building2, permission: 'VIEW_REPORTS' },
  { key: 'PERIODS', en: 'Periods', bn: 'হিসাবকাল', icon: CalendarClock },
  { key: 'OPENING', en: 'Opening balances', bn: 'উদ্বোধনী ব্যালেন্স', icon: Landmark },
];

export default function LedgerPage() {
  const auth = useAuth();
  const vault = usePreferences();
  const { locale } = vault;
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const { pathname } = useLocation();
  const { id: routeJournal } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const journalRoot = ledgerPaths.JOURNALS;
  const legacyTab = tabFromQuery(searchParams.get('tab'));
  const routeTab = TAB_KEYS.find((key) => ledgerPaths[key] === pathname);
  const editMode = pathname.endsWith('/edit');
  const tab =
    editMode || pathname === '/app/ledger/new'
      ? 'NEW'
      : pathname === '/app/ledger/periods'
        ? 'PERIODS'
        : pathname === '/app/ledger/trial-balance'
          ? 'TRIAL_BALANCE'
          : (routeTab ?? legacyTab ?? 'JOURNALS');
  const selectedJournalId = routeJournal ?? searchParams.get('journal');
  const [refreshToken, setRefreshToken] = useState(0);

  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canManagePeriods = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');

  const references = useQuery({
    queryKey: ['accounting', companyId, 'references'],
    enabled: Boolean(companyId),
    queryFn: async () => {
      const [accounts, periods, branches, centers] = await Promise.all([
        setupApi.accounts(companyId),
        setupApi.periods(companyId),
        masterApi.branches(companyId, false),
        canPost ? ledgerApi.costCenters(companyId) : { costCenters: [] },
      ]);
      return { accounts: accounts.accounts, periods: periods.periods, branches: branches.branches, centers: centers.costCenters };
    },
  });
  const accounts = references.data?.accounts ?? [];
  const periods = references.data?.periods ?? [];
  const branches = references.data?.branches ?? [];
  const loadReferences = references.refetch;
  const journalQuery = useQuery({
    queryKey: ['accounting', companyId, 'journal', selectedJournalId, refreshToken],
    enabled: Boolean(companyId && selectedJournalId),
    queryFn: () => ledgerApi.journal(companyId, selectedJournalId!),
  });
  const selectedJournal = journalQuery.data?.journal;
  const openJournal = (journalId: string) => navigate(`${journalRoot}/${encodeURIComponent(journalId)}`);
  const notify = useCallback(
    (message: string, tone: 'success' | 'warning' | 'error' = 'success') => {
      vault.publishToast({
        tone,
        title: tone === 'success' ? L('Ledger updated', 'লেজার হালনাগাদ') : L('Ledger action', 'লেজার কার্যক্রম'),
        message,
      });
    },
    [L, vault],
  );

  const refresh = useCallback(
    async (message?: string) => {
      setRefreshToken((value) => value + 1);
      if (message) notify(message);
    },
    [notify],
  );

  const visibleTabs = useMemo(
    () =>
      TAB_META.filter(
        (meta) =>
          !(auth.pilotScopeProfile === 'service_sme' && meta.key === 'FIXED_ASSETS') &&
          (!meta.permission || auth.hasCompanyPermission(meta.permission)),
      ),
    [auth],
  );

  if (!company) {
    return (
      <section className="ql-apple-card p-6">
        <h1 className="text-[22px] font-semibold text-ql-ink">
          {L('No company selected', 'কোনো কোম্পানি নির্বাচিত নয়')}
        </h1>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L('Choose a company before opening the ledger.', 'লেজার খোলার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title={L('Accounting', 'হিসাবরক্ষণ')} />
      <nav aria-label={L('Accounting views', 'হিসাবরক্ষণ বিভাগ')} className="ql-tab-bar">
        {visibleTabs
          .filter((meta) => meta.key !== 'NEW')
          .map((meta) => (
            <Link
              key={meta.key}
              to={ledgerPaths[meta.key]}
              aria-current={tab === meta.key ? 'page' : undefined}
              data-active={tab === meta.key}
              className="ql-tab-item"
            >
              <meta.icon size={15} aria-hidden /> {L(meta.en, meta.bn)}
            </Link>
          ))}
      </nav>
      {references.isPending ? (
        <div
          role="status"
          aria-label={L('Loading accounting setup', 'হিসাবরক্ষণ সেটআপ লোড হচ্ছে')}
          className="space-y-2"
        >
          <div className="ql-skeleton h-10 w-full" />
          <div className="ql-skeleton h-40 w-full" />
        </div>
      ) : references.isError ? (
        <ErrorBanner message={apiErrorMessage(references.error, locale)} onRetry={() => void loadReferences()} />
      ) : !visibleTabs.some((meta) => meta.key === tab) ? (
        <Notice
          message={L(
            'This view is unavailable for your role or company.',
            'এই বিভাগটি আপনার ভূমিকা বা কোম্পানির জন্য উপলব্ধ নয়।',
          )}
          tone="warning"
        />
      ) : (
        <>
          {tab === 'JOURNALS' ? (
            <>
              <JournalListPanel
                companyId={companyId}
                refreshToken={refreshToken}
                canCreate={canPost}

                onOpen={openJournal}
                onNew={() => navigate(ledgerPaths.NEW)}
              />
              <SlideOverDrawer
                open={Boolean(selectedJournalId)}
                onOpenChange={(open) => {
                  if (!open) navigate(journalRoot);
                }}
                title={selectedJournal?.journalNumber ?? L('Journal details', 'জার্নালের বিবরণ')}
                closeLabel={L('Close', 'বন্ধ করুন')}
                size="lg"
              >
                {journalQuery.isPending ? (
                  <div
                    className="ql-skeleton h-36 w-full"
                    role="status"
                    aria-label={L('Loading journal', 'জার্নাল লোড হচ্ছে')}
                  />
                ) : journalQuery.isError ? (
                  <ErrorBanner
                    message={apiErrorMessage(journalQuery.error, locale)}
                    onRetry={() => void journalQuery.refetch()}
                  />
                ) : selectedJournal ? (
                  <JournalDetail
                    companyId={companyId}
                    journal={selectedJournal}
                    periods={periods}
                    canPost={canPost}
                    canApprove={canApprove}
                    canReverse={canReverse}
                    onUpdated={refresh}
                    onEdit={() => navigate(`${journalRoot}/${encodeURIComponent(selectedJournal.id)}/edit`)}
                    onBack={() => navigate(journalRoot)}
                    onOpenJournal={openJournal}
                  />
                ) : null}
              </SlideOverDrawer>
            </>
          ) : null}

          {tab === 'COA' ? <ChartOfAccountsPanel accounts={accounts} /> : null}

          {tab === 'NEW' ? (
            editMode && journalQuery.isPending ? (
              <div
                className="ql-skeleton h-36 w-full"
                role="status"
                aria-label={L('Loading journal', 'জার্নাল লোড হচ্ছে')}
              />
            ) : editMode && journalQuery.isError ? (
              <ErrorBanner
                message={apiErrorMessage(journalQuery.error, locale)}
                onRetry={() => void journalQuery.refetch()}
              />
            ) : (
              <JournalComposer
                key={selectedJournal?.id ?? 'new'}
                companyId={companyId}
                accounts={accounts}
                periods={periods}
                branches={branches}
                centers={references.data?.centers ?? []}
                initial={editMode ? (selectedJournal ?? null) : null}
                canPost={canPost}
                onSaved={(journal, message) => {
                  void refresh(message);
                  openJournal(journal.id);
                }}
                onCancel={() => (selectedJournalId ? openJournal(selectedJournalId) : navigate(journalRoot))}
              />
            )
          ) : null}

          {tab === 'TRIAL_BALANCE' ? (
            <TrialBalancePanel
              companyId={companyId}
              periods={periods}
              refreshToken={refreshToken}
              onOpenJournal={openJournal}
            />
          ) : null}

          {tab === 'PERIODS' ? (
            <PeriodsPanel
              companyId={companyId}
              periods={periods}
              canManage={canManagePeriods}
              onChanged={async (message) => {
                await loadReferences();
                await refresh(message);
              }}
            />
          ) : null}

          {tab === 'OPENING' ? (
            <OpeningBalancesPanel
              companyId={companyId}
              canSubmit={canPost}
              canApprove={canApprove}
              canPost={canPost}
              refreshToken={refreshToken}
              onChanged={(message) => refresh(message)}
              onOpenJournal={openJournal}
            />
          ) : null}

          {tab === 'FIXED_ASSETS' ? (
            <FixedAssetsPanel
              key={companyId}
              companyId={companyId}
              accounts={accounts}
              periods={periods}
              canPost={canPost}
              refreshToken={refreshToken}
              onOpenJournal={openJournal}
              onChanged={(message) => refresh(message)}
            />
          ) : null}

          {tab === 'RECURRING' ? (
            <RecurringJournalsPanel
              companyId={companyId}
              accounts={accounts}
              canPost={canPost}
              refreshToken={refreshToken}
              onOpenJournal={openJournal}
              onChanged={(message) => refresh(message)}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
