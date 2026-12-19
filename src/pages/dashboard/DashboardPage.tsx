import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FilePlus2,
  FileText,
  Landmark,
  Loader2,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Users,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { formatCount, formatDate } from '../../core/money';
import { formatDateTime } from '../ledger/ledgerUi';
import { setupApi, type BankAccount, type FiscalPeriod, type FiscalYear } from '../../setup/api';
import { salesApi, type SalesDocumentSummary } from '../../sales/api';
import { purchaseApi, type PurchaseDocumentSummary } from '../../purchases/api';
import {
  reportsApi,
  type BalanceSheetReport,
  type ProfitAndLossReport,
  type VatReturnDraft,
} from '../../reports/api';
import { closeApi, type CloseRun } from '../../close/api';
import { bankingApi } from '../../banking/api';
import { ledgerApi, type TrialBalance } from '../../ledger/api';
import { treasuryApi, type TreasuryLiability } from '../../treasury/api';
import { PageHeader } from '../../shell/PageHeader';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import {
  canShowAllClear,
  computeCashPosition,
  computeOverdue,
  deriveApprovalQueue,
  deriveCloseReadinessSummary,
  fiscalYearStartFor,
  getFailedSourceKeys,
  pickCurrentPeriod,
  PRIORITY_QUEUE_SOURCES,
  type ApprovalQueueSummary,
  type CashPosition,
  type DashboardSourceMap,
  type OverdueSummary,
  type QueueSourceKey,
  type SourceStatusEntry,
} from './dashboardData';
import {
  BangladeshTaxRadarCard,
  CashFlowActivityCard,
  RecentCommercialActivityCard,
  type DashboardVatSummary,
} from './DashboardChartsAndRadar';
import { CfoIntelligenceCard } from './CfoIntelligenceCard';

interface DashboardSnapshot {
  period: FiscalPeriod | null;
  fiscalYears: FiscalYear[];
  salesDrafts: number | null;
  purchaseDrafts: number | null;
  salesRecent: SalesDocumentSummary[];
  purchaseRecent: PurchaseDocumentSummary[];
  bankAccounts: BankAccount[];
  trialBalance: TrialBalance | null;
  cash: CashPosition | null;
  bankAccountCount: number | null;
  receivables: OverdueSummary | null;
  payables: OverdueSummary | null;
  arProofAgrees: boolean | null;
  apProofAgrees: boolean | null;
  vat: DashboardVatSummary | null;
  pnl: ProfitAndLossReport | null;
  balanceSheet: BalanceSheetReport | null;
  pendingTreasury: TreasuryLiability[] | null;
  closeRun: CloseRun | null;
  closeSubmittedCount: number | null;
  closeBlockers: number | null;
  approvals: ApprovalQueueSummary | null;
  paymentApprovalsPending: number | null;
  submittedJournalsCount: number | null;
  unmatchedBankLines: number | null;
  suspenseItems: number | null;
  sources: DashboardSourceMap;
  lastLoadedAt: string | null;
  warnings: string[];
}

type AttentionTone = 'danger' | 'warning' | 'info' | 'success';

interface AttentionItem {
  key: string;
  title: string;
  detail: string;
  href: string;
  tone: AttentionTone;
  count?: number;
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function greetingPrefixLabel(L: (en: string, bn: string) => string): string {
  const hour = new Date().getHours();
  if (hour < 12) return L('Good morning', 'সুপ্রভাত');
  if (hour < 17) return L('Good afternoon', 'শুভ অপরাহ্ণ');
  return L('Good evening', 'শুভ সন্ধ্যা');
}

export function shouldRetryDashboardVatReturn(params: {
  failedKeys: ReadonlySet<QueueSourceKey>;
  vatSourceState: SourceStatusEntry['state'];
  hasPeriod: boolean;
  canViewReports: boolean;
  isServiceSmePilot: boolean;
}): boolean {
  if (params.isServiceSmePilot || !params.hasPeriod || !params.canViewReports) return false;
  return params.failedKeys.has('vat') || params.vatSourceState === 'not_applicable';
}

export default function DashboardPage() {
  const auth = useAuth();
  const { locale, money, numeralScript } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const errorText = useCallback(
    (error: unknown, en: string, bn: string) => L(error instanceof Error && error.message ? error.message : en, bn),
    [L],
  );
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const role = company?.role ?? null;
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canReadDocs =
    auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT') ||
    canViewReports ||
    auth.hasCompanyPermission('VIEW_LIMITED_REPORTS');
  const canCreate = auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');
  const canSubmitClose = auth.hasCompanyPermission('SUBMIT_CLOSE_MAKER');
  const isServiceSmePilot = auth.pilotScopeProfile === 'service_sme';

  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryingMissing, setRetryingMissing] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showCfoPreview, setShowCfoPreview] = useState(false);
  const activeCompanyIdRef = useRef<string | null>(null);

  const sourceLabel = useCallback(
    (key: QueueSourceKey): string => {
      const map: Record<QueueSourceKey, [string, string]> = {
        periods: ['Periods', 'হিসাবকাল'],
        fiscalYears: ['Fiscal years', 'অর্থবছর'],
        salesDrafts: ['Sales drafts', 'বিক্রয় খসড়া'],
        purchaseDrafts: ['Purchase drafts', 'ক্রয় খসড়া'],
        salesRecent: ['Recent sales', 'সাম্প্রতিক বিক্রয়'],
        purchaseRecent: ['Recent purchases', 'সাম্প্রতিক ক্রয়'],
        receivables: ['Receivables', 'প্রাপ্য'],
        payables: ['Payables', 'প্রদেয়'],
        vat: ['VAT summary', 'ভ্যাট সারসংক্ষেপ'],
        pnl: ['Profit and loss', 'লাভ-ক্ষতি'],
        balanceSheet: ['Balance sheet', 'উদ্বৃত্তপত্র'],
        pendingTreasury: ['Treasury', 'ট্রেজারি'],
        closeRuns: ['Period close checklist', 'সমাপনী তালিকা'],
        suspense: ['Suspense items', 'সাসপেন্স'],
        bankAccounts: ['Bank accounts', 'ব্যাংক হিসাব'],
        trialBalance: ['Trial balance', 'রেওয়ামিল'],
        paymentApprovals: ['Payment approvals', 'পরিশোধ অনুমোদন'],
        submittedJournals: ['Submitted journals', 'জমাকৃত জার্নাল'],
        unmatchedBankLines: ['Unmatched bank lines', 'অমিল ব্যাংক লাইন'],
      };
      return L(map[key][0], map[key][1]);
    },
    [L],
  );

  const load = useCallback(async () => {
    activeCompanyIdRef.current = companyId || null;
    if (!companyId) {
      setData(null);
      setLoading(false);
      return;
    }
    const targetCompanyId = companyId;
    setData(null);
    setLoading(true);
    setFatalError(null);
    const sources = {} as DashboardSourceMap;
    const warnings: string[] = [];

    const track = async <T,>(
      key: QueueSourceKey,
      applicable: boolean,
      permitted: boolean,
      fetcher: () => Promise<T>,
    ): Promise<T | null> => {
      if (!permitted) {
        sources[key] = { state: 'inaccessible' };
        return null;
      }
      if (!applicable) {
        sources[key] = { state: 'not_applicable' };
        return null;
      }
      try {
        const result = await fetcher();
        sources[key] = { state: 'loaded', loadedAt: new Date().toISOString() };
        return result;
      } catch (error) {
        const msg = errorText(error, 'could not be loaded', 'লোড করা যায়নি');
        sources[key] = { state: 'failed', error: msg };
        warnings.push(`${sourceLabel(key)}: ${msg}`);
        return null;
      }
    };

    try {
      const [periodsResponse, fiscalYearsResponse] = await Promise.all([
        track('periods', true, true, () => setupApi.periods(targetCompanyId)),
        track('fiscalYears', true, true, () => setupApi.fiscalYears(targetCompanyId)),
      ]);
      if (activeCompanyIdRef.current !== targetCompanyId) return;

      const periods = periodsResponse?.periods ?? [];
      const fiscalYears = fiscalYearsResponse?.fiscalYears ?? [];
      const period = pickCurrentPeriod(periods, todayIso());
      const fiscalYearStart = fiscalYearStartFor(fiscalYears, period, todayIso());

      const [
        draftsResponse,
        purchasesResponse,
        recentSalesResponse,
        recentPurchasesResponse,
        arResponse,
        apResponse,
        vatResponse,
        pnlResponse,
        bsResponse,
        pendingTreasuryResponse,
        closeResponse,
        suspenseResponse,
        bankResponse,
        trialResponse,
        paymentApprovalsResponse,
        submittedJournalsResponse,
      ] = await Promise.all([
        track('salesDrafts', true, canReadDocs, () => salesApi.documents(targetCompanyId, { status: 'DRAFT', limit: 1 })),
        track('purchaseDrafts', !isServiceSmePilot, canReadDocs, () => purchaseApi.documents(targetCompanyId, { status: 'DRAFT', limit: 1 })),
        track('salesRecent', true, canReadDocs, () => salesApi.documents(targetCompanyId, { limit: 8 })),
        track('purchaseRecent', !isServiceSmePilot, canReadDocs, () => purchaseApi.documents(targetCompanyId, { limit: 8 })),
        track('receivables', true, canViewReports, () => salesApi.ageing(targetCompanyId, todayIso())),
        track('payables', !isServiceSmePilot, canViewReports, () => purchaseApi.apAgeing(targetCompanyId, todayIso())),
        track('vat', Boolean(period) && !isServiceSmePilot, canViewReports, () =>
          reportsApi.run<VatReturnDraft>(targetCompanyId, 'VAT_RETURN_DRAFT', { periodId: period!.id }),
        ),
        track('pnl', Boolean(period), canViewReports, () =>
          reportsApi.run<ProfitAndLossReport>(targetCompanyId, 'PROFIT_AND_LOSS', {
            from: period!.startDate,
            to: period!.endDate,
          }),
        ),
        track('balanceSheet', Boolean(period), canViewReports, () =>
          reportsApi.run<BalanceSheetReport>(targetCompanyId, 'BALANCE_SHEET', { asOf: period!.endDate }),
        ),
        track('pendingTreasury', !isServiceSmePilot, canViewReports, () => treasuryApi.liabilities(targetCompanyId, { status: 'PENDING', limit: 25 })),
        track('closeRuns', Boolean(period), canViewReports, () => closeApi.list(targetCompanyId, period!.id)),
        track('suspense', true, canViewReports, () => closeApi.suspense(targetCompanyId)),
        track('bankAccounts', true, canViewReports, () => setupApi.bankAccounts(targetCompanyId)),
        track('trialBalance', Boolean(fiscalYearStart), canViewReports, () =>
          ledgerApi.trialBalance(targetCompanyId, { from: fiscalYearStart!, to: todayIso() }),
        ),
        track('paymentApprovals', !isServiceSmePilot, canApprove, () => purchaseApi.paymentApprovals(targetCompanyId, { status: 'PENDING', limit: 1 })),
        track('submittedJournals', true, canViewReports, () => ledgerApi.journals(targetCompanyId, { status: 'SUBMITTED', limit: 1 })),
      ]);
      if (activeCompanyIdRef.current !== targetCompanyId) return;

      const bankAccounts: BankAccount[] = bankResponse?.bankAccounts ?? [];
      let unmatchedBankLines: number | null = null;
      if (!canViewReports) {
        sources.unmatchedBankLines = { state: 'inaccessible' };
      } else if (sources.bankAccounts.state === 'failed') {
        sources.unmatchedBankLines = {
          state: 'failed',
          error: sources.bankAccounts.error,
        };
      } else if (bankAccounts.length === 0) {
        sources.unmatchedBankLines = { state: 'not_applicable' };
      } else {
        const active = bankAccounts.filter((account) => account.status === 'ACTIVE');
        if (active.length === 0) {
          sources.unmatchedBankLines = { state: 'loaded', loadedAt: new Date().toISOString() };
          unmatchedBankLines = 0;
        } else {
          try {
            const lineResults = await Promise.all(
              active.map((account) => bankingApi.lines(targetCompanyId, account.id, { status: 'UNMATCHED', limit: 1 })),
            );
            if (activeCompanyIdRef.current !== targetCompanyId) return;
            unmatchedBankLines = lineResults.reduce((total, result) => total + (result?.total ?? 0), 0);
            sources.unmatchedBankLines = { state: 'loaded', loadedAt: new Date().toISOString() };
          } catch (error) {
            if (activeCompanyIdRef.current !== targetCompanyId) return;
            const msg = errorText(error, 'could not be loaded', 'লোড করা যায়নি');
            sources.unmatchedBankLines = { state: 'failed', error: msg };
            warnings.push(`${sourceLabel('unmatchedBankLines')}: ${msg}`);
          }
        }
      }

      const closeRuns = closeResponse?.closeRuns ?? [];
      const closeRun = [...closeRuns].sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null;
      const closeBlockers =
        sources.closeRuns.state === 'loaded'
          ? closeRun
            ? closeRun.checks.filter((check) => check.applicable && check.blocking && !check.passed).length
            : 0
          : null;
      const closeSubmittedCount =
        sources.closeRuns.state === 'loaded'
          ? closeRuns.filter((run) => run.status === 'SUBMITTED').length
          : null;
      const paymentApprovalsPending =
        sources.paymentApprovals.state === 'loaded' ? (paymentApprovalsResponse?.total ?? 0) : null;
      const submittedJournalsCount =
        sources.submittedJournals.state === 'loaded' ? (submittedJournalsResponse?.total ?? 0) : null;

      const approvals = deriveApprovalQueue({
        canApprove,
        canViewReports,
        paymentApprovals: { state: sources.paymentApprovals.state, count: paymentApprovalsPending },
        submittedJournals: { state: sources.submittedJournals.state, count: submittedJournalsCount },
        closeRuns: { state: sources.closeRuns.state, count: closeSubmittedCount },
      });

      const trialBalance = trialResponse?.trialBalance ?? null;
      const cash =
        bankResponse && bankAccounts.length > 0 && trialBalance
          ? computeCashPosition(bankAccounts, trialBalance)
          : null;

      const vatTotals = vatResponse?.report.totals;

      setData({
        period,
        fiscalYears,
        salesDrafts: draftsResponse?.total ?? null,
        purchaseDrafts: purchasesResponse?.total ?? null,
        salesRecent: recentSalesResponse?.entries ?? [],
        purchaseRecent: recentPurchasesResponse?.entries ?? [],
        bankAccounts,
        trialBalance,
        cash,
        bankAccountCount: bankResponse ? bankAccounts.length : null,
        receivables: arResponse ? computeOverdue(arResponse.ageing.rows) : null,
        payables: apResponse ? computeOverdue(apResponse.ageing.rows) : null,
        arProofAgrees: arResponse ? arResponse.ageing.proof.agrees : null,
        apProofAgrees: apResponse ? apResponse.ageing.proof.agrees : null,
        vat: vatResponse && vatTotals
          ? {
              outputVatPoisha: BigInt(vatTotals.outputVatPoisha ?? '0'),
              inputVatClaimablePoisha: BigInt(vatTotals.inputVatClaimablePoisha ?? '0'),
              netPayablePoisha: BigInt(vatTotals.netPayablePoisha ?? '0'),
              excessInputPoisha: BigInt(vatTotals.excessInputCarriedForwardPoisha ?? '0'),
              exceptions: vatResponse.report.exceptions.length,
              zeroVariance: vatResponse.report.zeroVariance,
              reviewStatus: vatResponse.report.reviewStatus,
            }
          : null,
        pnl: pnlResponse?.report ?? null,
        balanceSheet: bsResponse?.report ?? null,
        pendingTreasury: pendingTreasuryResponse ? pendingTreasuryResponse.entries : null,
        closeRun,
        closeSubmittedCount,
        closeBlockers,
        approvals,
        paymentApprovalsPending,
        submittedJournalsCount,
        unmatchedBankLines,
        suspenseItems: suspenseResponse ? suspenseResponse.suspense.items.length : null,
        sources,
        lastLoadedAt: new Date().toISOString(),
        warnings,
      });
    } catch (error) {
      if (activeCompanyIdRef.current !== targetCompanyId) return;
      setFatalError(errorText(error, 'Could not load your overview right now.', 'এই মুহূর্তে সারসংক্ষেপ লোড করা যায়নি।'));
      setData(null);
    } finally {
      if (activeCompanyIdRef.current === targetCompanyId) {
        setLoading(false);
      }
    }
  }, [canApprove, canReadDocs, canViewReports, companyId, errorText, isServiceSmePilot, sourceLabel]);

  const retryMissingSections = useCallback(async (): Promise<void> => {
    if (!companyId || !data || retryingMissing) return;
    const failedKeys = getFailedSourceKeys(data.sources);
    if (failedKeys.length === 0) return;

    const targetCompanyId = companyId;
    setRetryingMissing(true);
    try {
      const nextSources: DashboardSourceMap = { ...data.sources };
      let nextPeriod = data.period;
      let nextFiscalYears = data.fiscalYears;
      let nextSalesDrafts = data.salesDrafts;
      let nextPurchaseDrafts = data.purchaseDrafts;
      let nextSalesRecent = data.salesRecent;
      let nextPurchaseRecent = data.purchaseRecent;
      let nextBankAccounts = data.bankAccounts;
      let nextBankAccountCount = data.bankAccountCount;
      let nextTrialBalance = data.trialBalance;
      let nextReceivables = data.receivables;
      let nextPayables = data.payables;
      let nextArProofAgrees = data.arProofAgrees;
      let nextApProofAgrees = data.apProofAgrees;
      let nextVat = data.vat;
      let nextPnl = data.pnl;
      let nextBalanceSheet = data.balanceSheet;
      let nextPendingTreasury = data.pendingTreasury;
      let nextCloseRun = data.closeRun;
      let nextCloseSubmittedCount = data.closeSubmittedCount;
      let nextCloseBlockers = data.closeBlockers;
      let nextPaymentApprovalsPending = data.paymentApprovalsPending;
      let nextSubmittedJournalsCount = data.submittedJournalsCount;
      let nextUnmatchedBankLines = data.unmatchedBankLines;
      let nextSuspenseItems = data.suspenseItems;

      const failedSet = new Set<QueueSourceKey>(failedKeys);

      const retrySource = async <T,>(
        key: QueueSourceKey,
        fetcher: () => Promise<T>,
      ): Promise<T | null> => {
        try {
          const result = await fetcher();
          nextSources[key] = { state: 'loaded', loadedAt: new Date().toISOString() };
          return result;
        } catch (error) {
          nextSources[key] = {
            state: 'failed',
            error: errorText(error, 'could not be loaded', 'লোড করা যায়নি'),
          };
          return null;
        }
      };

      if (failedSet.has('periods')) {
        const res = await retrySource('periods', () => setupApi.periods(targetCompanyId));
        if (res) nextPeriod = pickCurrentPeriod(res.periods, todayIso());
      }
      if (failedSet.has('fiscalYears')) {
        const res = await retrySource('fiscalYears', () => setupApi.fiscalYears(targetCompanyId));
        if (res) nextFiscalYears = res.fiscalYears;
      }
      if (activeCompanyIdRef.current !== targetCompanyId) return;

      const fyStart = fiscalYearStartFor(nextFiscalYears, nextPeriod, todayIso());

      const tasks: Array<Promise<void>> = [];
      if (failedSet.has('salesDrafts') && canReadDocs) {
        tasks.push(
          retrySource('salesDrafts', () => salesApi.documents(targetCompanyId, { status: 'DRAFT', limit: 1 })).then(
            (res) => {
              if (res) nextSalesDrafts = res.total;
            },
          ),
        );
      }
      if (failedSet.has('purchaseDrafts') && canReadDocs && !isServiceSmePilot) {
        tasks.push(
          retrySource('purchaseDrafts', () => purchaseApi.documents(targetCompanyId, { status: 'DRAFT', limit: 1 })).then(
            (res) => {
              if (res) nextPurchaseDrafts = res.total;
            },
          ),
        );
      }
      if (failedSet.has('salesRecent') && canReadDocs) {
        tasks.push(
          retrySource('salesRecent', () => salesApi.documents(targetCompanyId, { limit: 8 })).then((res) => {
            if (res) nextSalesRecent = res.entries;
          }),
        );
      }
      if (failedSet.has('purchaseRecent') && canReadDocs && !isServiceSmePilot) {
        tasks.push(
          retrySource('purchaseRecent', () => purchaseApi.documents(targetCompanyId, { limit: 8 })).then((res) => {
            if (res) nextPurchaseRecent = res.entries;
          }),
        );
      }
      if (failedSet.has('receivables') && canViewReports) {
        tasks.push(
          retrySource('receivables', () => salesApi.ageing(targetCompanyId, todayIso())).then((res) => {
            if (res) {
              nextReceivables = computeOverdue(res.ageing.rows);
              nextArProofAgrees = res.ageing.proof.agrees;
            }
          }),
        );
      }
      if (failedSet.has('payables') && canViewReports && !isServiceSmePilot) {
        tasks.push(
          retrySource('payables', () => purchaseApi.apAgeing(targetCompanyId, todayIso())).then((res) => {
            if (res) {
              nextPayables = computeOverdue(res.ageing.rows);
              nextApProofAgrees = res.ageing.proof.agrees;
            }
          }),
        );
      }
      if (
        shouldRetryDashboardVatReturn({
          failedKeys: failedSet,
          vatSourceState: nextSources.vat.state,
          hasPeriod: Boolean(nextPeriod),
          canViewReports,
          isServiceSmePilot,
        })
      ) {
        tasks.push(
          retrySource('vat', () =>
            reportsApi.run<VatReturnDraft>(targetCompanyId, 'VAT_RETURN_DRAFT', { periodId: nextPeriod!.id }),
          ).then((res) => {
            if (res) {
              const totals = res.report.totals;
              nextVat = {
                outputVatPoisha: BigInt(totals.outputVatPoisha ?? '0'),
                inputVatClaimablePoisha: BigInt(totals.inputVatClaimablePoisha ?? '0'),
                netPayablePoisha: BigInt(totals.netPayablePoisha ?? '0'),
                excessInputPoisha: BigInt(totals.excessInputCarriedForwardPoisha ?? '0'),
                exceptions: res.report.exceptions.length,
                zeroVariance: res.report.zeroVariance,
                reviewStatus: res.report.reviewStatus,
              };
            }
          }),
        );
      }
      if ((failedSet.has('pnl') || (nextPeriod && nextSources.pnl.state === 'not_applicable')) && nextPeriod && canViewReports) {
        tasks.push(
          retrySource('pnl', () =>
            reportsApi.run<ProfitAndLossReport>(targetCompanyId, 'PROFIT_AND_LOSS', {
              from: nextPeriod!.startDate,
              to: nextPeriod!.endDate,
            }),
          ).then((res) => {
            if (res) nextPnl = res.report;
          }),
        );
      }
      if ((failedSet.has('balanceSheet') || (nextPeriod && nextSources.balanceSheet.state === 'not_applicable')) && nextPeriod && canViewReports) {
        tasks.push(
          retrySource('balanceSheet', () =>
            reportsApi.run<BalanceSheetReport>(targetCompanyId, 'BALANCE_SHEET', { asOf: nextPeriod!.endDate }),
          ).then((res) => {
            if (res) nextBalanceSheet = res.report;
          }),
        );
      }
      if (failedSet.has('pendingTreasury') && canViewReports && !isServiceSmePilot) {
        tasks.push(
          retrySource('pendingTreasury', () => treasuryApi.liabilities(targetCompanyId, { status: 'PENDING', limit: 25 })).then(
            (res) => {
              if (res) nextPendingTreasury = res.entries;
            },
          ),
        );
      }
      if ((failedSet.has('closeRuns') || (nextPeriod && nextSources.closeRuns.state === 'not_applicable')) && nextPeriod && canViewReports) {
        tasks.push(
          retrySource('closeRuns', () => closeApi.list(targetCompanyId, nextPeriod!.id)).then((res) => {
            if (res) {
              const runs = res.closeRuns;
              nextCloseRun = [...runs].sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null;
              nextCloseBlockers = nextCloseRun
                ? nextCloseRun.checks.filter((check) => check.applicable && check.blocking && !check.passed).length
                : 0;
              nextCloseSubmittedCount = runs.filter((run) => run.status === 'SUBMITTED').length;
            }
          }),
        );
      }
      if (failedSet.has('suspense') && canViewReports) {
        tasks.push(
          retrySource('suspense', () => closeApi.suspense(targetCompanyId)).then((res) => {
            if (res) nextSuspenseItems = res.suspense.items.length;
          }),
        );
      }
      if (failedSet.has('bankAccounts') && canViewReports) {
        tasks.push(
          retrySource('bankAccounts', () => setupApi.bankAccounts(targetCompanyId)).then((res) => {
            if (res) {
              nextBankAccounts = res.bankAccounts;
              nextBankAccountCount = res.bankAccounts.length;
            }
          }),
        );
      }
      if ((failedSet.has('trialBalance') || (fyStart && nextSources.trialBalance.state === 'not_applicable')) && fyStart && canViewReports) {
        tasks.push(
          retrySource('trialBalance', () =>
            ledgerApi.trialBalance(targetCompanyId, { from: fyStart, to: todayIso() }),
          ).then((res) => {
            if (res) nextTrialBalance = res.trialBalance;
          }),
        );
      }
      if (failedSet.has('paymentApprovals') && canApprove && !isServiceSmePilot) {
        tasks.push(
          retrySource('paymentApprovals', () => purchaseApi.paymentApprovals(targetCompanyId, { status: 'PENDING', limit: 1 })).then(
            (res) => {
              if (res) nextPaymentApprovalsPending = res.total;
            },
          ),
        );
      }
      if (failedSet.has('submittedJournals') && canViewReports) {
        tasks.push(
          retrySource('submittedJournals', () => ledgerApi.journals(targetCompanyId, { status: 'SUBMITTED', limit: 1 })).then(
            (res) => {
              if (res) nextSubmittedJournalsCount = res.total;
            },
          ),
        );
      }

      await Promise.all(tasks);
      if (activeCompanyIdRef.current !== targetCompanyId) return;

      if ((failedSet.has('unmatchedBankLines') || failedSet.has('bankAccounts')) && canViewReports && nextSources.bankAccounts.state === 'loaded') {
        if (nextBankAccounts.length === 0) {
          nextSources.unmatchedBankLines = { state: 'not_applicable' };
          nextUnmatchedBankLines = null;
        } else {
          const active = nextBankAccounts.filter((account) => account.status === 'ACTIVE');
          if (active.length === 0) {
            nextSources.unmatchedBankLines = { state: 'loaded', loadedAt: new Date().toISOString() };
            nextUnmatchedBankLines = 0;
          } else {
            try {
              const lineResults = await Promise.all(
                active.map((account) => bankingApi.lines(targetCompanyId, account.id, { status: 'UNMATCHED', limit: 1 })),
              );
              if (activeCompanyIdRef.current !== targetCompanyId) return;
              nextUnmatchedBankLines = lineResults.reduce((total, result) => total + (result?.total ?? 0), 0);
              nextSources.unmatchedBankLines = { state: 'loaded', loadedAt: new Date().toISOString() };
            } catch (error) {
              if (activeCompanyIdRef.current !== targetCompanyId) return;
              nextSources.unmatchedBankLines = {
                state: 'failed',
                error: errorText(error, 'could not be loaded', 'লোড করা যায়নি'),
              };
            }
          }
        }
      }

      const nextApprovals = deriveApprovalQueue({
        canApprove,
        canViewReports,
        paymentApprovals: { state: nextSources.paymentApprovals.state, count: nextPaymentApprovalsPending },
        submittedJournals: { state: nextSources.submittedJournals.state, count: nextSubmittedJournalsCount },
        closeRuns: { state: nextSources.closeRuns.state, count: nextCloseSubmittedCount },
      });

      const nextCash =
        nextSources.bankAccounts.state === 'loaded' && nextBankAccounts.length > 0 && nextTrialBalance
          ? computeCashPosition(nextBankAccounts, nextTrialBalance)
          : null;

      const nextWarnings = (Object.entries(nextSources) as Array<[QueueSourceKey, SourceStatusEntry]>)
        .filter(([, entry]) => entry.state === 'failed')
        .map(([key, entry]) => `${sourceLabel(key)}: ${entry.error ?? L('could not be loaded', 'লোড করা যায়নি')}`);

      setData({
        period: nextPeriod,
        fiscalYears: nextFiscalYears,
        salesDrafts: nextSalesDrafts,
        purchaseDrafts: nextPurchaseDrafts,
        salesRecent: nextSalesRecent,
        purchaseRecent: nextPurchaseRecent,
        bankAccounts: nextBankAccounts,
        trialBalance: nextTrialBalance,
        cash: nextCash,
        bankAccountCount: nextBankAccountCount,
        receivables: nextReceivables,
        payables: nextPayables,
        arProofAgrees: nextArProofAgrees,
        apProofAgrees: nextApProofAgrees,
        vat: nextVat,
        pnl: nextPnl,
        balanceSheet: nextBalanceSheet,
        pendingTreasury: nextPendingTreasury,
        closeRun: nextCloseRun,
        closeSubmittedCount: nextCloseSubmittedCount,
        closeBlockers: nextCloseBlockers,
        approvals: nextApprovals,
        paymentApprovalsPending: nextPaymentApprovalsPending,
        submittedJournalsCount: nextSubmittedJournalsCount,
        unmatchedBankLines: nextUnmatchedBankLines,
        suspenseItems: nextSuspenseItems,
        sources: nextSources,
        lastLoadedAt: new Date().toISOString(),
        warnings: nextWarnings,
      });
    } finally {
      if (activeCompanyIdRef.current === targetCompanyId) {
        setRetryingMissing(false);
      }
    }
  }, [L, canApprove, canReadDocs, canViewReports, companyId, data, errorText, isServiceSmePilot, retryingMissing, sourceLabel]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const attentionItems = useMemo<AttentionItem[]>(() => {
    if (!data) return [];
    const items: AttentionItem[] = [];
    if (data.salesDrafts !== null && data.salesDrafts > 0) {
      items.push({
        key: 'sales-drafts',
        title: L('Unposted sales drafts', 'অপেক্ষমাণ বিক্রয় খসড়া'),
        detail: L(
          `${formatCount(data.salesDrafts, numeralScript)} draft invoice(s) waiting to be finalized and issued.`,
          `${formatCount(data.salesDrafts, numeralScript)}টি খসড়া চালান চূড়ান্ত করার অপেক্ষায়।`,
        ),
        href: '/app/sales?tab=INVOICES',
        tone: 'info',
        count: data.salesDrafts,
      });
    }
    if (data.purchaseDrafts !== null && data.purchaseDrafts > 0) {
      items.push({
        key: 'purchase-drafts',
        title: L('Unposted supplier bills', 'অপেক্ষমাণ ক্রয় বিল'),
        detail: L(
          `${formatCount(data.purchaseDrafts, numeralScript)} draft bill(s) ready to review and post.`,
          `${formatCount(data.purchaseDrafts, numeralScript)}টি খসড়া বিল যাচাই ও পোস্টের জন্য প্রস্তুত।`,
        ),
        href: '/app/purchases?tab=BILLS',
        tone: 'info',
        count: data.purchaseDrafts,
      });
    }
    if (data.approvals && data.approvals.knownTotal > 0) {
      const parts: string[] = [];
      if (data.approvals.payments !== null) {
        parts.push(L(`${formatCount(data.approvals.payments, numeralScript)} payment(s)`, `${formatCount(data.approvals.payments, numeralScript)}টি পরিশোধ`));
      }
      if (data.approvals.journals !== null) {
        parts.push(L(`${formatCount(data.approvals.journals, numeralScript)} journal(s)`, `${formatCount(data.approvals.journals, numeralScript)}টি জার্নাল`));
      }
      if (data.approvals.closeRuns !== null) {
        parts.push(L(`${formatCount(data.approvals.closeRuns, numeralScript)} close check(s)`, `${formatCount(data.approvals.closeRuns, numeralScript)}টি সমাপনী যাচাই`));
      }
      items.push({
        key: 'approvals',
        title: canApprove ? L('Waiting for your sign-off', 'আপনার অনুমোদনের অপেক্ষায়') : L('Pending team approval', 'অনুমোদনের অপেক্ষায়'),
        detail: parts.join(', '),
        href:
          (data.approvals.payments ?? 0) > 0
            ? '/app/purchases?tab=PAYMENTS'
            : (data.approvals.closeRuns ?? 0) > 0
              ? '/app/close'
              : '/app/ledger',
        tone: 'warning',
        count: data.approvals.exactTotal ?? undefined,
      });
    }
    if (data.closeBlockers !== null && data.closeBlockers > 0) {
      items.push({
        key: 'close-blockers',
        title: L('Items to clear before month-end close', 'মাস সমাপনীর আগে সমাধানযোগ্য বিষয়'),
        detail: L(
          `${formatCount(data.closeBlockers, numeralScript)} checklist item(s) still open in this period.`,
          `এই হিসাবকালে ${formatCount(data.closeBlockers, numeralScript)}টি সমাপনী যাচাই বাকি আছে।`,
        ),
        href: '/app/close',
        tone: 'danger',
        count: data.closeBlockers,
      });
    }
    if (data.unmatchedBankLines !== null && data.unmatchedBankLines > 0) {
      items.push({
        key: 'bank-lines',
        title: L('Unmatched bank transactions', 'অমিল ব্যাংক লেনদেন'),
        detail: L(
          `${formatCount(data.unmatchedBankLines, numeralScript)} statement line(s) waiting to be matched.`,
          `${formatCount(data.unmatchedBankLines, numeralScript)}টি ব্যাংক স্টেটমেন্ট লাইন মেলানো বাকি।`,
        ),
        href: '/app/banking',
        tone: 'warning',
        count: data.unmatchedBankLines,
      });
    }
    if (data.suspenseItems !== null && data.suspenseItems > 0) {
      items.push({
        key: 'suspense',
        title: L('Uncategorized suspense entries', 'সাসপেন্স এন্ট্রি পর্যালোচনা'),
        detail: L(
          `${formatCount(data.suspenseItems, numeralScript)} entry line(s) waiting to be classified to the right account.`,
          `${formatCount(data.suspenseItems, numeralScript)}টি এন্ট্রি সঠিক হিসাবে শ্রেণিবদ্ধ করার অপেক্ষায়।`,
        ),
        href: '/app/close',
        tone: 'danger',
        count: data.suspenseItems,
      });
    }
    if (data.arProofAgrees === false) {
      items.push({
        key: 'ar-proof',
        title: L('Customer balances need a quick check', 'গ্রাহক জের ও খতিয়ানের অমিল'),
        detail: L('Open invoices total differs slightly from the receivables account.', 'খোলা চালানের মোট ও প্রাপ্য খতিয়ানের মধ্যে পার্থক্য রয়েছে।'),
        href: '/app/sales?tab=AGEING',
        tone: 'danger',
      });
    }
    if (data.apProofAgrees === false) {
      items.push({
        key: 'ap-proof',
        title: L('Supplier balances need a quick check', 'সরবরাহকারী জের ও খতিয়ানের অমিল'),
        detail: L('Open bills total differs slightly from the payables account.', 'খোলা বিলের মোট ও প্রদেয় খতিয়ানের মধ্যে পার্থক্য রয়েছে।'),
        href: '/app/purchases?tab=AGEING',
        tone: 'danger',
      });
    }
    if (data.vat && (data.vat.exceptions > 0 || !data.vat.zeroVariance)) {
      items.push({
        key: 'vat-exceptions',
        title: L('Mushak 9.1 items to review', 'মূসক ৯.১ খসড়া যাচাই'),
        detail: L(
          `${formatCount(data.vat.exceptions, numeralScript)} item(s) flagged before generating your monthly return.`,
          `মাসিক ভ্যাট রিটার্নের আগে ${formatCount(data.vat.exceptions, numeralScript)}টি বিষয় যাচাই করুন।`,
        ),
        href: '/app/reports?report=VAT_RETURN_DRAFT',
        tone: 'warning',
        count: data.vat.exceptions,
      });
    }
    return items;
  }, [L, canApprove, data, numeralScript]);

  const todayFormatted = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale === 'bn-BD' ? 'bn-BD' : 'en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date());
    } catch {
      return todayIso();
    }
  }, [locale]);

  const closeSummary = useMemo(
    () =>
      data
        ? deriveCloseReadinessSummary(data.sources.closeRuns.state, data.closeRun)
        : deriveCloseReadinessSummary('not_applicable', null),
    [data],
  );
  const failedPriorityKeys = useMemo(
    () =>
      data
        ? PRIORITY_QUEUE_SOURCES.filter((key) => data.sources[key]?.state === 'failed')
        : [],
    [data],
  );
  const allClearAllowed = useMemo(
    () => (data ? canShowAllClear(data.sources, attentionItems.length) : false),
    [attentionItems.length, data],
  );

  if (!company) {
    return (
      <>
        <PageHeader
          title={L('Home', 'হোম')}
          description={L(
            'Choose or set up a company workspace to start managing accounts and tax returns.',
            'হিসাব ও কর রিটার্ন পরিচালনা শুরু করতে একটি কোম্পানি নির্বাচন বা সেটআপ করুন।',
          )}
        />
        <section className="ql-apple-card p-6">
          <h2 className="text-[18px] font-semibold text-ql-ink">{L('Welcome to Fintuity', 'ফিনটুইটিতে স্বাগতম')}</h2>
          <p className="mt-2 max-w-2xl text-[14px] leading-6 text-ql-ink-muted">
            {L(
              'You are signed in, and your organization owner can grant access to an existing company or you can set up a new workspace below.',
              'আপনি সাইন ইন করেছেন। আপনার প্রতিষ্ঠানের মালিক বিদ্যমান কোম্পানির প্রবেশাধিকার দিতে পারেন বা আপনি নিজেই নতুন কোম্পানি সেটআপ করতে পারেন।',
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
              <Link to="/app/team" className="ql-btn ql-btn-primary">
                <Users size={16} aria-hidden /> {L('Manage team access', 'টিম প্রবেশাধিকার পরিচালনা')}
              </Link>
            ) : null}
            {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') || auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS') ? (
              <Link to="/app/setup?new=1" className="ql-btn ql-btn-secondary">
                <FileText size={16} aria-hidden /> {L('Set up a company', 'নতুন কোম্পানি সেটআপ করুন')}
              </Link>
            ) : null}
          </div>
        </section>
      </>
    );
  }

  if (loading) {
    return (
      <div role="status" aria-live="polite" className="space-y-5">
        <span className="sr-only">{L('Loading dashboard', 'ড্যাশবোর্ড লোড হচ্ছে')}</span>
        <div className="flex flex-wrap items-end justify-between gap-4 pb-2">
          <div>
            <div className="ql-terra-eyebrow">
              <span className="ql-terra-diamond" aria-hidden="true" />
              <span>{todayFormatted}</span>
              <span className="ql-terra-divider" aria-hidden="true" />
              <span>{company.legalName}</span>
            </div>
            <div className="ql-skeleton mt-3 h-9 w-72" />
            <div className="ql-skeleton mt-2.5 h-4 w-96 max-w-full" />
          </div>
        </div>
        <div className="ql-terra-stat-grid sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="p-5">
              <div className="ql-skeleton h-3.5 w-28" />
              <div className="ql-skeleton mt-4 h-7 w-36" />
              <div className="ql-skeleton mt-3 h-3.5 w-full" />
            </div>
          ))}
        </div>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(320px,0.95fr)]">
          <div className="ql-skeleton h-[380px] w-full rounded-ql" />
          <div className="ql-skeleton h-[380px] w-full rounded-ql" />
        </div>
      </div>
    );
  }

  const vatDue = data?.vat ? data.vat.netPayablePoisha : null;
  const cashValue = data?.cash ? money(data.cash.totalPoisha) : null;
  const arOpenValue = data?.receivables ? money(data.receivables.openPoisha) : null;
  const apOpenValue = data?.payables ? money(data.payables.openPoisha) : null;

  const firstName = auth.user?.name ? auth.user.name.trim().split(/\s+/)[0] : null;
  const greetingPrefix = greetingPrefixLabel(L);

  const heroSubtitle = L(
    'Daily overview of cash & bank balances, receivables, payables, Mushak 9.1 VAT, withholding challans, and period close.',
    'নগদ ও ব্যাংক ব্যালেন্স, প্রাপ্য, প্রদেয়, মূসক ৯.১ ভ্যাট, উৎসে কর চালান এবং মাস সমাপনীর দৈনন্দিন চিত্র।',
  );

  const showCfoCard = showCfoPreview;

  const applicableChecks = closeSummary.applicableChecks;
  const passedChecks = closeSummary.passedChecks;
  const closePct = closeSummary.percent;

  const hasApprovalQueueGap = Boolean(data?.approvals?.hasUnavailableSource);
  const hasNonApprovalQueueGap = failedPriorityKeys.some(
    (key) => key !== 'paymentApprovals' && key !== 'submittedJournals' && key !== 'closeRuns',
  );

  const priorityCountFormatted =
    failedPriorityKeys.length > 0
      ? '—'
      : locale === 'bn-BD' || numeralScript === 'bn'
        ? formatCount(attentionItems.length, numeralScript)
        : String(attentionItems.length).padStart(2, '0');

  const maxCashAbs =
    data?.cash && data.cash.entries.length > 0
      ? data.cash.entries.reduce((acc, entry) => {
          const abs = entry.balancePoisha < 0n ? -entry.balancePoisha : entry.balancePoisha;
          return abs > acc ? abs : acc;
        }, 1n)
      : 1n;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0 flex-1">
          <div className="ql-terra-eyebrow flex-wrap">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span>{todayFormatted}</span>
            <span className="ql-terra-divider" aria-hidden="true" />
            <span className="truncate">{company.legalName}</span>
            {data?.period?.status === 'CLOSED' ? (
              <>
                <span className="ql-terra-divider" aria-hidden="true" />
                <span className="text-ql-warning">{L('Period closed', 'হিসাবকাল বন্ধ')}</span>
              </>
            ) : null}
          </div>
          <h1 className="mt-2.5 text-balance text-[28px] font-semibold leading-[1.08] tracking-[-0.032em] text-ql-ink sm:text-[34px]">
            {firstName ? (
              <>
                {greetingPrefix},{' '}
                <span className="ql-terra-serif text-ql-brand dark:text-ql-accent">
                  {firstName}
                  {locale === 'bn-BD' ? '' : '.'}
                </span>
              </>
            ) : (
              <>
                {greetingPrefix}
                {locale === 'bn-BD' ? '' : '.'}
              </>
            )}
          </h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ql-ink-muted">
            {heroSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCfoPreview((prev) => !prev)}
            className="ql-btn ql-btn-sm ql-btn-secondary"
          >
            <BarChart3 size={14} aria-hidden="true" />
            {showCfoPreview ? L('Hide CFO ratios', 'সিএফও অনুপাত লুকান') : L('CFO ratios', 'সিএফও অনুপাত')}
          </button>
          <button
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
            className="ql-btn ql-btn-sm ql-btn-secondary"
          >
            <RefreshCw size={14} aria-hidden="true" />
            {L('Refresh', 'রিফ্রেশ')}
          </button>
          {canCreate ? (
            <Link to="/app/sales?new=1" className="ql-btn ql-btn-sm ql-btn-primary">
              <Plus size={15} aria-hidden="true" />
              {L('New invoice', 'নতুন চালান')}
            </Link>
          ) : canViewReports ? (
            <Link to="/app/reports" className="ql-btn ql-btn-sm ql-btn-primary">
              <FileText size={14} aria-hidden="true" />
              {L('Open reports', 'রিপোর্ট খুলুন')}
            </Link>
          ) : null}
        </div>
      </header>

      {fatalError ? (
        <div role="alert" className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-ql-danger/30 bg-ql-danger-soft px-4 py-3 text-[13px] text-ql-ink">
          <span className="flex items-start gap-2">
            <AlertTriangle size={17} className="mt-0.5 shrink-0 text-ql-danger" aria-hidden />
            <span>{fatalError}</span>
          </span>
          <button type="button" onClick={() => setRefreshKey((value) => value + 1)} className="ql-btn ql-btn-sm ql-btn-secondary">
            {L('Try again', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      ) : null}

      {data && data.warnings.length > 0 ? (
        <div role="status" className="mb-4 rounded-xl border border-ql-warning/35 bg-ql-warning-soft px-4 py-3 text-[13px] text-ql-ink">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 font-semibold text-ql-warning">
                <AlertTriangle size={16} aria-hidden /> {L('Some sections are unavailable right now', 'কিছু অংশের তথ্য এই মুহূর্তে উপলব্ধ নয়')}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-ql-ink-muted">
                {data.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => void retryMissingSections()}
              disabled={retryingMissing}
              className="ql-btn ql-btn-sm ql-btn-secondary shrink-0"
            >
              {retryingMissing ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={14} aria-hidden="true" />
              )}
              {L('Retry missing sections', 'অনুপলব্ধ অংশ পুনরায় চেষ্টা করুন')}
            </button>
          </div>
        </div>
      ) : null}

      {data && data.sources.periods.state !== 'failed' && !data.period ? (
        <div role="status" className="mb-4 rounded-xl border border-ql-warning/35 bg-ql-warning-soft px-4 py-3 text-[13px]">
          <p className="flex items-center gap-2 font-semibold text-ql-warning">
            <CalendarDays size={16} aria-hidden /> {L('Set up your accounting period to begin', 'হিসাব শুরু করতে একটি হিসাবকাল সেট করুন')}
          </p>
          <p className="mt-1 text-ql-ink-muted">
            {L(
              'Once your fiscal year and periods are ready, you can post invoices, bills, and tax returns smoothly.',
              'অর্থবছর ও হিসাবকাল যুক্ত হলে আপনি চালান, বিল এবং কর রিটার্ন সহজেই পরিচালনা করতে পারবেন।',
            )}
          </p>
          {canManageSettings ? (
            <Link to="/app/setup" className="ql-btn ql-btn-sm ql-btn-secondary mt-2">
              {L('Open company setup', 'কোম্পানি সেটআপ খুলুন')} <ArrowRight size={14} aria-hidden />
            </Link>
          ) : null}
        </div>
      ) : null}

      <section aria-labelledby="dashboard-kpis">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="dashboard-kpis"
              className="text-[14.5px] font-bold tracking-[-0.015em] text-ql-ink"
            >
              {L('Financial snapshot', 'আর্থিক সারসংক্ষেপ')}
            </h2>
            <span className="ql-terra-divider" aria-hidden="true" />
            <span className="text-[12.5px] font-medium text-ql-ink-muted">
              {data?.period ? data.period.label || data.period.code : L('Current period', 'চলতি হিসাবকাল')}
            </span>
          </div>
          <div className="inline-flex flex-wrap items-center gap-2 text-[12px] font-medium text-ql-ink-muted">
            <span className="ql-terra-live-dot" aria-hidden="true" />
            <span>{L('Values in BDT', 'মান টাকায় (BDT)')}</span>
            <span className="text-ql-border-strong" aria-hidden="true">/</span>
            <span className="ql-num">
              {data?.period
                ? `${formatDate(data.period.startDate, locale)} – ${formatDate(data.period.endDate, locale)}`
                : todayFormatted}
            </span>
            {data?.lastLoadedAt ? (
              <>
                <span className="text-ql-border-strong" aria-hidden="true">·</span>
                <span className="ql-num">
                  {L('Loaded', 'সর্বশেষ লোড')}: {formatDateTime(data.lastLoadedAt, locale)}
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="ql-terra-stat-grid sm:grid-cols-2 xl:grid-cols-4">
          <SnapshotCell
            label={L('Cash & bank balances', 'নগদ ও ব্যাংক ব্যালেন্স')}
            value={cashValue}
            statusLabel={
              data?.cash
                ? L(`${formatCount(data.cash.entries.length, numeralScript)} active`, `${formatCount(data.cash.entries.length, numeralScript)}টি সক্রিয়`)
                : data?.sources.bankAccounts.state === 'failed' || data?.sources.trialBalance.state === 'failed'
                  ? L('Unavailable', 'উপলব্ধ নয়')
                  : undefined
            }
            statusTone={
              data?.sources.bankAccounts.state === 'failed' || data?.sources.trialBalance.state === 'failed'
                ? 'warning'
                : 'accent'
            }
            hint={
              data?.cash
                ? L('Bank, cash & MFS wallets', 'ব্যাংক, নগদ ও এমএফএস হিসাব')
                : data?.sources.bankAccounts.state === 'failed' || data?.sources.trialBalance.state === 'failed'
                  ? L('Cash balance could not be loaded right now.', 'নগদ ব্যালেন্স এই মুহূর্তে লোড করা যায়নি।')
                  : canViewReports
                    ? L('Add a bank, cash or MFS account to track cash.', 'নগদ অবস্থা দেখতে ব্যাংক বা এমএফএস হিসাব যোগ করুন।')
                    : L('Restricted to reporting permissions.', 'রিপোর্ট দেখার অনুমতি প্রয়োজন।')
            }
            href="/app/banking"
            tone={
              data?.sources.bankAccounts.state === 'failed' || data?.sources.trialBalance.state === 'failed'
                ? 'warning'
                : 'neutral'
            }
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />

          <SnapshotCell
            label={L('Open receivables', 'মোট প্রাপ্য')}
            value={arOpenValue}
            statusLabel={
              data?.receivables
                ? data.receivables.overdueCount > 0
                  ? L(`${formatCount(data.receivables.overdueCount, numeralScript)} overdue`, `${formatCount(data.receivables.overdueCount, numeralScript)}টি মেয়াদোত্তীর্ণ`)
                  : L('On schedule', 'সময়মতো')
                : data?.sources.receivables.state === 'failed'
                  ? L('Unavailable', 'উপলব্ধ নয়')
                  : undefined
            }
            statusTone={
              data?.sources.receivables.state === 'failed' || (data?.receivables && data.receivables.overdueCount > 0)
                ? 'warning'
                : 'accent'
            }
            hint={
              data?.receivables
                ? data.receivables.overduePoisha > 0n
                  ? L(`${money(data.receivables.overduePoisha)} overdue across open invoices`, `খোলা চালানে ${money(data.receivables.overduePoisha)} মেয়াদোত্তীর্ণ`)
                  : L(`${formatCount(data.receivables.openCount, numeralScript)} open customer invoice(s)`, `${formatCount(data.receivables.openCount, numeralScript)}টি খোলা গ্রাহক চালান`)
                : data?.sources.receivables.state === 'failed'
                  ? L('Receivables queue unavailable right now.', 'প্রাপ্য তালিকা এই মুহূর্তে উপলব্ধ নয়।')
                  : L('Customer receivables appear once invoices are posted.', 'চালান পোস্ট হলে প্রাপ্য তথ্য দেখা যাবে।')
            }
            href="/app/sales?tab=AGEING"
            tone={
              data?.sources.receivables.state === 'failed' || (data?.receivables && data.receivables.overduePoisha > 0n)
                ? 'warning'
                : 'neutral'
            }
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />

          <SnapshotCell
            label={L('Open payables', 'মোট প্রদেয়')}
            value={apOpenValue}
            statusLabel={
              data?.payables
                ? data.payables.overdueCount > 0
                  ? L(`${formatCount(data.payables.overdueCount, numeralScript)} overdue`, `${formatCount(data.payables.overdueCount, numeralScript)}টি মেয়াদোত্তীর্ণ`)
                  : L(`${formatCount(data.payables.openCount, numeralScript)} open`, `${formatCount(data.payables.openCount, numeralScript)}টি খোলা`)
                : data?.sources.payables.state === 'failed'
                  ? L('Unavailable', 'উপলব্ধ নয়')
                  : undefined
            }
            statusTone={
              data?.sources.payables.state === 'failed' || (data?.payables && data.payables.overdueCount > 0)
                ? 'warning'
                : 'sand'
            }
            hint={
              data?.payables
                ? data.payables.overduePoisha > 0n
                  ? L(`${money(data.payables.overduePoisha)} overdue across supplier bills`, `সরবরাহকারী বিলে ${money(data.payables.overduePoisha)} মেয়াদোত্তীর্ণ`)
                  : L('Supplier bills awaiting settlement', 'পরিশোধের অপেক্ষায় থাকা বিল')
                : data?.sources.payables.state === 'failed'
                  ? L('Payables queue unavailable right now.', 'প্রদেয় তালিকা এই মুহূর্তে উপলব্ধ নয়।')
                  : L('Supplier payables appear once bills are posted.', 'বিল পোস্ট হলে প্রদেয় তথ্য দেখা যাবে।')
            }
            href="/app/purchases?tab=AGEING"
            tone={
              data?.sources.payables.state === 'failed' || (data?.payables && data.payables.overduePoisha > 0n)
                ? 'warning'
                : 'neutral'
            }
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />

          <SnapshotCell
            label={L('Net VAT (Mushak 9.1)', 'নিট ভ্যাট (মূসক ৯.১)')}
            value={vatDue === null ? null : vatDue === 0n ? money(0n) : money(vatDue, { sign: true })}
            statusLabel={
              data?.vat
                ? data.vat.zeroVariance && data.vat.exceptions === 0
                  ? L('Reconciled', 'সুষম')
                  : L('Needs review', 'যাচাই প্রয়োজন')
                : data?.sources.vat.state === 'failed'
                  ? L('Unavailable', 'উপলব্ধ নয়')
                  : undefined
            }
            statusTone={
              data?.sources.vat.state === 'failed' || (data?.vat && (!data.vat.zeroVariance || data.vat.exceptions > 0))
                ? 'warning'
                : 'accent'
            }
            hint={
              data?.vat
                ? L(
                    `Output ${money(data.vat.outputVatPoisha)} · Input ${money(data.vat.inputVatClaimablePoisha)}`,
                    `আউটপুট ${money(data.vat.outputVatPoisha)} · ইনপুট ${money(data.vat.inputVatClaimablePoisha)}`,
                  )
                : data?.sources.vat.state === 'failed'
                  ? L('VAT summary unavailable right now.', 'ভ্যাট সারসংক্ষেপ এই মুহূর্তে উপলব্ধ নয়।')
                  : L('Select an active period with VAT activity.', 'ভ্যাট কার্যক্রমসহ একটি হিসাবকাল নির্বাচন করুন।')
            }
            href="/app/reports?report=VAT_RETURN_DRAFT"
            tone={
              data?.sources.vat.state === 'failed' || (data?.vat && !data.vat.zeroVariance)
                ? 'warning'
                : 'neutral'
            }
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />
        </div>
      </section>

      {showCfoCard ? (
        <div className="mt-5">
          <CfoIntelligenceCard
            pnl={data?.pnl ?? null}
            balanceSheet={data?.balanceSheet ?? null}
            cash={data?.cash ?? null}
            receivables={data?.receivables ?? null}
            payables={data?.payables ?? null}
            money={money}
            L={L}
            numeralScript={numeralScript}
          />
        </div>
      ) : null}

      <div className="mt-5 grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(320px,0.95fr)]">
        <CashFlowActivityCard
          salesDocs={data?.salesRecent ?? []}
          purchaseDocs={data?.purchaseRecent ?? []}
          money={money}
          locale={locale}
          numeralScript={numeralScript}
          L={L}
          canCreate={canCreate}
          canViewReports={canViewReports}
        />

        <section
          aria-labelledby="needs-attention"
          className="ql-apple-card flex h-full flex-col overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 sm:px-6">
            <div className="min-w-0">
              <div className="ql-terra-eyebrow">
                <span className="ql-terra-diamond" aria-hidden="true" />
                <span>{L('Action queue', 'করণীয় তালিকা')}</span>
              </div>
              <h2
                id="needs-attention"
                className="mt-1.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
              >
                {L('Priority follow-ups', 'অগ্রাধিকারমূলক কাজ')}
              </h2>
              <p className="mt-1 text-[12.5px] text-ql-ink-muted">
                {L('Stay on top of what needs attention.', 'গুরুত্বপূর্ণ বিষয়গুলোতে নজর রাখুন।')}
              </p>
            </div>
            <span
              className="ql-terra-count shrink-0"
              aria-label={
                failedPriorityKeys.length > 0
                  ? L(
                      'Priority count unavailable because some queues failed to load',
                      'কিছু তালিকা লোড না হওয়ায় অগ্রাধিকারমূলক কাজের সংখ্যা উপলব্ধ নয়',
                    )
                  : L(
                      `${formatCount(attentionItems.length, numeralScript)} priority item(s)`,
                      `${formatCount(attentionItems.length, numeralScript)}টি অগ্রাধিকারমূলক কাজ`,
                    )
              }
            >
              {priorityCountFormatted}
            </span>
          </div>

          <div className="flex-1 px-3 sm:px-4 space-y-2">
            {hasApprovalQueueGap || hasNonApprovalQueueGap ? (
              <div
                role="alert"
                className="mx-1 rounded-[10px] border border-ql-warning/40 bg-ql-warning-soft px-3.5 py-3 text-[12.5px] text-ql-ink"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0 text-ql-warning" aria-hidden="true" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="font-semibold text-ql-ink">
                      {hasApprovalQueueGap
                        ? L('Approval queue unavailable', 'অনুমোদন তালিকা উপলব্ধ নয়')
                        : L('Some follow-up queues are unavailable', 'কিছু কাজের তালিকা উপলব্ধ নয়')}
                    </p>
                    <p className="text-[12px] leading-relaxed text-ql-ink-muted">
                      {L(
                        `Unavailable: ${failedPriorityKeys.map((key) => sourceLabel(key)).join(', ')}.`,
                        `উপলব্ধ নয়: ${failedPriorityKeys.map((key) => sourceLabel(key)).join(', ')}।`,
                      )}
                      {data?.approvals && data.approvals.knownTotal > 0
                        ? ` ${L(
                            `Known authorized approvals still shown: ${formatCount(data.approvals.knownTotal, numeralScript)}.`,
                            `জানা অনুমোদনযোগ্য কাজ: ${formatCount(data.approvals.knownTotal, numeralScript)}টি।`,
                          )}`
                        : ''}
                    </p>
                    <button
                      type="button"
                      onClick={() => void retryMissingSections()}
                      disabled={retryingMissing}
                      className="ql-btn ql-btn-sm ql-btn-secondary mt-1"
                    >
                      {retryingMissing ? (
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw size={13} aria-hidden="true" />
                      )}
                      {L('Retry missing sections', 'অনুপলব্ধ অংশ পুনরায় চেষ্টা করুন')}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {attentionItems.length === 0 ? (
              allClearAllowed ? (
                <div className="flex items-start gap-3.5 px-2.5 py-5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-ql-success-soft text-ql-success">
                    <CheckCircle2 size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[13.5px] font-bold text-ql-ink">
                      {L('No outstanding tasks for this period', 'এই হিসাবকালে কোনো কাজ বাকি নেই')}
                    </p>
                    <p className="mt-1 text-[12.5px] leading-5 text-ql-ink-muted">
                      {L(
                        'All applicable drafts, queues, bank lines, and VAT checks loaded cleanly with nothing waiting.',
                        'প্রযোজ্য সব খসড়া, তালিকা, ব্যাংক লাইন ও ভ্যাট যাচাই সঠিকভাবে লোড হয়েছে এবং কোনো কাজ বাকি নেই।',
                      )}
                    </p>
                  </div>
                </div>
              ) : !hasApprovalQueueGap && !hasNonApprovalQueueGap ? (
                <div className="px-2.5 py-4 text-[12.5px] text-ql-ink-muted">
                  {L(
                    'No queue items apply to your current role or workspace state.',
                    'আপনার বর্তমান ভূমিকা বা ওয়ার্কস্পেসের জন্য কোনো তালিকা প্রযোজ্য নয়।',
                  )}
                </div>
              ) : null
            ) : (
              <ul className="divide-y divide-ql-border/75">
                {attentionItems.slice(0, 5).map((item) => (
                  <li key={item.key}>
                    <Link
                      to={item.href}
                      className="group flex items-center gap-3 rounded-lg px-2.5 py-3.5 transition-colors hover:bg-ql-surface-muted/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <AttentionIcon tone={item.tone} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-semibold text-ql-ink group-hover:text-ql-brand">
                            {item.title}
                          </span>
                          {item.count !== undefined ? (
                            <span
                              className={`ql-badge ql-num shrink-0 ${
                                item.tone === 'danger'
                                  ? 'ql-badge-danger'
                                  : item.tone === 'warning'
                                    ? 'ql-badge-warning'
                                    : 'bg-ql-sand text-ql-sand-ink'
                              }`}
                            >
                              {formatCount(item.count, numeralScript)}
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] text-ql-ink-muted">
                          {item.detail}
                        </span>
                      </span>
                      <ChevronRight
                        size={15}
                        className="shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-auto px-5 pt-3 pb-5 sm:px-6 sm:pb-6">
            {closeSummary.state === 'unavailable' ? (
              <div
                aria-labelledby="close-status"
                className="rounded-[10px] border border-ql-warning/40 bg-ql-warning-soft p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    id="close-status"
                    className={`text-[12px] font-bold text-ql-warning ${
                      locale === 'bn-BD' ? '' : 'uppercase tracking-[0.08em]'
                    }`}
                  >
                    {L('Month-end close readiness', 'মাস সমাপনী প্রস্তুতি')}
                  </span>
                  <span className="ql-num text-[13px] font-bold text-ql-warning">—</span>
                </div>
                <p className="text-[12.5px] font-semibold text-ql-ink">
                  {L('Close readiness unavailable', 'সমাপনী প্রস্তুতি উপলব্ধ নয়')}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void retryMissingSections()}
                    disabled={retryingMissing}
                    className="ql-btn ql-btn-sm ql-btn-secondary"
                  >
                    {retryingMissing ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw size={13} aria-hidden="true" />
                    )}
                    {L('Retry missing sections', 'আবার চেষ্টা করুন')}
                  </button>
                  <Link
                    to="/app/close"
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-ql-brand hover:text-ql-accent"
                  >
                    <span>{L('Open close', 'সমাপনী')}</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ) : (
              <Link
                to="/app/close"
                aria-labelledby="close-status"
                className="group block rounded-[10px] border border-ql-border bg-ql-surface-muted p-4 transition-colors hover:border-ql-accent/45 hover:bg-ql-accent-soft/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    id="close-status"
                    className={`text-[12px] font-bold text-ql-ink-muted ${
                      locale === 'bn-BD' ? '' : 'uppercase tracking-[0.08em]'
                    }`}
                  >
                    {L('Month-end close readiness', 'মাস সমাপনী প্রস্তুতি')}
                  </span>
                  <span className="ql-num text-[13px] font-bold text-ql-accent">
                    {closeSummary.state === 'inaccessible'
                      ? L('Restricted', 'সীমিত')
                      : closePct !== null
                        ? `${formatCount(closePct, numeralScript)}%`
                        : data?.closeRun
                          ? humanizeEnumLabel(data.closeRun.status, locale)
                          : humanizeEnumLabel(data?.period?.status ?? 'OPEN', locale)}
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-ql-border">
                  <span
                    className="block h-full rounded-full bg-ql-accent transition-[width] duration-500"
                    style={{ width: `${closePct !== null ? Math.max(4, closePct) : 0}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
                  <span className="truncate">
                    {closeSummary.state === 'inaccessible'
                      ? L('Close checks require reporting access.', 'সমাপনী যাচাই দেখতে রিপোর্ট অনুমতি প্রয়োজন।')
                      : data?.closeRun
                        ? L(
                            `${formatCount(passedChecks, numeralScript)}/${formatCount(applicableChecks, numeralScript)} checks passed · ${
                              (closeSummary.blockingCount ?? 0) > 0
                                ? `${formatCount(closeSummary.blockingCount ?? 0, numeralScript)} blocker(s)`
                                : 'Ready for review'
                            }`,
                            `${formatCount(passedChecks, numeralScript)}/${formatCount(applicableChecks, numeralScript)}টি যাচাই সম্পন্ন · ${
                              (closeSummary.blockingCount ?? 0) > 0
                                ? `${formatCount(closeSummary.blockingCount ?? 0, numeralScript)}টি বাধা`
                                : 'পর্যালোচনার জন্য প্রস্তুত'
                            }`,
                          )
                        : L(
                            `${data?.period ? data.period.label || data.period.code : 'Current period'} · Start close checklist`,
                            `${data?.period ? data.period.label || data.period.code : 'চলতি হিসাবকাল'} · সমাপনী যাচাই শুরু করুন`,
                          )}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-ql-brand group-hover:text-ql-accent">
                    <span>
                      {canSubmitClose || canApprove
                        ? L('Open close', 'সমাপনী')
                        : L('Checklist', 'তালিকা')}
                    </span>
                    <ArrowRight
                      size={14}
                      className="transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </div>
              </Link>
            )}
          </div>
        </section>
      </div>

      <div className="mt-4 grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(320px,0.95fr)]">
        <RecentCommercialActivityCard
          salesDocs={data?.salesRecent ?? []}
          purchaseDocs={data?.purchaseRecent ?? []}
          money={money}
          locale={locale}
          numeralScript={numeralScript}
          L={L}
          canCreate={canCreate}
        />

        <section
          aria-labelledby="cash-breakdown"
          className="ql-apple-card flex h-full flex-col overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 sm:px-6">
            <div className="min-w-0">
              <div className="ql-terra-eyebrow">
                <span className="ql-terra-diamond" aria-hidden="true" />
                <span>{L('Liquidity mix', 'নগদ ও ব্যাংক স্থিতি')}</span>
              </div>
              <h2
                id="cash-breakdown"
                className="mt-1.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
              >
                {L('Cash, bank & MFS accounts', 'নগদ, ব্যাংক ও এমএফএস হিসাব')}
              </h2>
              <p className="mt-1 text-[12.5px] text-ql-ink-muted">
                {L('Live closing balances across active accounts.', 'সক্রিয় হিসাবসমূহের তাৎক্ষণিক সমাপনী জের।')}
              </p>
            </div>
            <Link
              to="/app/banking"
              aria-label={L('Open banking', 'ব্যাংকিং খুলুন')}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border text-ql-ink-muted transition-colors hover:border-ql-accent/50 hover:text-ql-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
            >
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <div className="mx-5 mt-1 rounded-[10px] border border-ql-border bg-ql-surface-muted p-4 sm:mx-6">
            <p
              className={`text-[12px] font-bold text-ql-ink-muted ${
                locale === 'bn-BD' ? '' : 'uppercase tracking-[0.09em]'
              }`}
            >
              {L('Total cash balance', 'মোট নগদ ও ব্যাংক ব্যালেন্স')}
            </p>
            <p className="ql-num ql-money mt-1.5 text-[24px] font-bold leading-none tracking-[-0.03em] text-ql-ink">
              {data?.cash ? money(data.cash.totalPoisha) : '—'}
            </p>
            <p className="mt-2.5 flex items-center gap-2 text-[12px] text-ql-ink-muted">
              <span className="ql-terra-live-dot" aria-hidden="true" />
              <span>
                {data?.cash
                  ? L(
                      `${formatCount(data.cash.entries.length, numeralScript)} active ledger account(s) connected`,
                      `${formatCount(data.cash.entries.length, numeralScript)}টি সক্রিয় হিসাব সংযুক্ত`,
                    )
                  : L('Connect a bank, cash or MFS wallet to track balances', 'ব্যালেন্স দেখতে ব্যাংক, নগদ বা এমএফএস হিসাব যুক্ত করুন')}
              </span>
            </p>
          </div>

          <div className="flex-1 px-3 py-2 sm:px-4">
            {data?.cash && data.cash.entries.length > 0 ? (
              <ul className="divide-y divide-ql-border/75">
                {data.cash.entries.slice(0, 6).map((entry) => {
                  const abs = entry.balancePoisha < 0n ? -entry.balancePoisha : entry.balancePoisha;
                  const pct = Number((abs * 100n) / maxCashAbs);
                  return (
                    <li key={entry.glAccountId}>
                      <Link
                        to="/app/banking"
                        className="group flex items-center gap-3 rounded-lg px-2.5 py-3 transition-colors hover:bg-ql-surface-muted/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                      >
                        <AccountKindMark kind={entry.kind} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-ql-ink group-hover:text-ql-brand">
                            {entry.name}
                          </span>
                          <span className="mt-1.5 flex items-center gap-2.5">
                            <span className="shrink-0 text-[12px] text-ql-ink-muted">
                              {humanizeEnumLabel(entry.kind, locale)}
                            </span>
                            <span className="h-1 flex-1 overflow-hidden rounded-full bg-ql-surface-muted">
                              <span
                                className="block h-full rounded-full bg-ql-accent"
                                style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                              />
                            </span>
                          </span>
                        </span>
                        <span className="ql-num ql-money shrink-0 text-[13px] font-bold text-ql-ink">
                          {money(entry.balancePoisha)}
                        </span>
                        <ChevronRight
                          size={14}
                          className="shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex h-full min-h-[140px] flex-col items-center justify-center gap-2 px-4 py-6 text-center">
                <p className="text-[13px] font-semibold text-ql-ink">
                  {L('No treasury accounts linked yet', 'এখনো কোনো ব্যাংক বা নগদ হিসাব নেই')}
                </p>
                <p className="text-[12px] text-ql-ink-muted">
                  {canManageSettings
                    ? L('Configure bank, cash or bKash/Nagad wallets in setup.', 'সেটআপে ব্যাংক, নগদ বা এমএফএস হিসাব যোগ করুন।')
                    : L('Bank and cash balances will appear once configured.', 'ব্যাংক ও নগদ হিসাব যুক্ত হলে ব্যালেন্স দেখা যাবে।')}
                </p>
                {canManageSettings ? (
                  <Link to="/app/setup" className="ql-btn ql-btn-sm ql-btn-secondary mt-1">
                    {L('Open setup', 'সেটআপ খুলুন')}
                  </Link>
                ) : null}
              </div>
            )}
          </div>

          <Link
            to="/app/banking"
            className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-ql-border px-5 py-3.5 text-[12px] transition-colors hover:bg-ql-surface-muted/45 sm:px-6"
          >
            <span className="inline-flex items-center gap-2 text-ql-ink-muted">
              <span className="ql-terra-live-dot" aria-hidden="true" />
              {data?.unmatchedBankLines !== null && data?.unmatchedBankLines !== undefined
                ? L(
                    `${formatCount(data.unmatchedBankLines, numeralScript)} unmatched statement line(s)`,
                    `${formatCount(data.unmatchedBankLines, numeralScript)}টি অমিল ব্যাংক লাইন`,
                  )
                : data?.sources.bankAccounts.state === 'failed' || data?.sources.unmatchedBankLines.state === 'failed'
                  ? L('Bank line status unavailable', 'ব্যাংক লাইনের অবস্থা উপলব্ধ নয়')
                  : L('Bank feeds ready', 'ব্যাংক ফিড প্রস্তুত')}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-ql-brand hover:text-ql-accent">
              {L('Reconcile', 'সমন্বয় করুন')} <ArrowRight size={13} aria-hidden="true" />
            </span>
          </Link>
        </section>
      </div>

      <div className="mt-4 grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(320px,0.95fr)]">
        <BangladeshTaxRadarCard
          vat={data?.vat ?? null}
          pendingTreasury={data?.pendingTreasury ?? null}
          money={money}
          locale={locale}
          numeralScript={numeralScript}
          L={L}
        />

        <section
          aria-labelledby="quick-actions"
          className="ql-apple-card flex h-full flex-col overflow-hidden"
        >
          <div className="border-b border-ql-border px-5 py-4 sm:px-6">
            <div className="ql-terra-eyebrow">
              <span className="ql-terra-diamond" aria-hidden="true" />
              <span>{L('Shortcuts', 'শর্টকাট')}</span>
            </div>
            <h2
              id="quick-actions"
              className="mt-1.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
            >
              {L('Quick actions', 'দ্রুত কাজ')}
            </h2>
            <p className="mt-1 text-[12.5px] text-ql-ink-muted">
              {role === 'AUDITOR'
                ? L(
                    'Jump directly to ledgers, registers, and supporting schedules.',
                    'সরাসরি খতিয়ান, রেজিস্টার ও সহায়ক বিবরণীতে যান।',
                  )
                : L(
                    'Start your daily accounting and tax workflows in one click.',
                    'এক ক্লিকে আপনার দৈনন্দিন হিসাব ও কর সংক্রান্ত কাজ শুরু করুন।',
                  )}
            </p>
          </div>
          <div className="grid flex-1 grid-cols-1 gap-2 p-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {canCreate ? (
              <QuickAction
                to="/app/sales?new=1"
                icon={FilePlus2}
                label={L('New sales invoice', 'নতুন বিক্রয় চালান')}
              />
            ) : null}
            {canCreate ? (
              <QuickAction
                to="/app/purchases?new=1"
                icon={ShoppingCart}
                label={L('Record a purchase bill', 'ক্রয় বিল লিপিবদ্ধ করুন')}
              />
            ) : null}
            {canPost ? (
              <QuickAction
                to="/app/sales?tab=RECEIPTS"
                icon={Receipt}
                label={L('Record customer payment', 'গ্রাহকের প্রাপ্তি লিখুন')}
              />
            ) : null}
            {canPost ? (
              <QuickAction
                to="/app/purchases?tab=PAYMENTS"
                icon={Landmark}
                label={L('Pay supplier & deduct TDS/VDS', 'সরবরাহকারী পরিশোধ ও উৎসে কর')}
              />
            ) : null}
            {canViewReports ? (
              <QuickAction
                to="/app/treasury"
                icon={Landmark}
                label={L('Deposit treasury challan', 'ট্রেজারি চালান জমা দিন')}
              />
            ) : null}
            {canPost ? (
              <QuickAction
                to="/app/ledger?tab=NEW"
                icon={BookOpen}
                label={L('Post journal entry', 'জার্নাল এন্ট্রি দিন')}
              />
            ) : null}
            {canSubmitClose ? (
              <QuickAction
                to="/app/close"
                icon={ClipboardCheck}
                label={L('Month-end close checklist', 'মাস সমাপনী চেকলিস্ট')}
              />
            ) : null}
            {canViewReports ? (
              <QuickAction
                to="/app/reports"
                icon={FileText}
                label={L('Financial reports & VAT returns', 'আর্থিক রিপোর্ট ও ভ্যাট রিটার্ন')}
              />
            ) : null}
            <QuickAction
              to="/app/inventory"
              icon={Package}
              label={L('Stock & Mushak 4.3 recipes', 'স্টক ও মূসক ৪.৩ সহগ')}
            />
            <QuickAction
              to="/app/audit"
              icon={ShieldCheck}
              label={L('Activity & audit history', 'কার্যক্রম ও অডিট ইতিহাস')}
            />
          </div>
          <div className="mt-auto flex items-center justify-between border-t border-ql-border px-5 py-3 text-[12px] text-ql-ink-muted sm:px-6">
            <span>{L('Role-verified workspace shortcuts', 'অনুমতি ভিত্তিক দ্রুত মেনু')}</span>
            <Link to="/app/audit" className="font-semibold text-ql-brand hover:text-ql-accent">
              {L('Audit trail', 'অডিট লগ')}
            </Link>
          </div>
        </section>
      </div>

      <p className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[12px] leading-5 text-ql-ink-muted">
        <span className="inline-flex items-center gap-2">
          <CheckCircle2 size={14} className="shrink-0 text-ql-accent" aria-hidden="true" />
          {L(
            'Live overview built from your posted entries, open bills, and tax schedules. Statutory returns remain drafts until finalized.',
            'আপনার পোস্টকৃত লেনদেন, খোলা বিল এবং কর তফসিলের ভিত্তিতে প্রস্তুত লাইভ সারসংক্ষেপ। চূড়ান্ত না করা পর্যন্ত রিটার্নগুলো খসড়া হিসেবে থাকে।',
          )}
        </span>
        <Link to="/app/compliance" className="inline-flex items-center gap-1 font-semibold text-ql-brand hover:text-ql-accent">
          <span>{L('View statutory calendar', 'সংবিধিবদ্ধ ক্যালেন্ডার')}</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </p>
    </>
  );
}

function SnapshotCell({
  label,
  value,
  statusLabel,
  statusTone,
  hint,
  href,
  tone,
  notAvailable,
}: {
  label: string;
  value: string | null;
  statusLabel?: string;
  statusTone: 'accent' | 'warning' | 'sand';
  hint: string;
  href: string;
  tone: 'neutral' | 'warning';
  notAvailable: string;
}) {
  const pillClass =
    statusTone === 'warning'
      ? 'bg-ql-warning-soft text-ql-warning'
      : statusTone === 'sand'
        ? 'bg-ql-sand text-ql-sand-ink'
        : 'bg-ql-accent-soft text-ql-accent';

  return (
    <Link
      to={href}
      className="group flex min-h-[124px] flex-col justify-between p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus sm:px-[22px] sm:py-[20px]"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12.5px] font-medium text-ql-ink-muted">{label}</span>
          <ArrowUpRight
            size={15}
            aria-hidden="true"
            className="shrink-0 text-ql-ink-subtle transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ql-accent"
          />
        </div>
        <p
          className={`ql-num ql-money mt-3 text-[24px] font-bold leading-none tracking-[-0.03em] sm:text-[27px] ${
            tone === 'warning' ? 'text-ql-warning' : 'text-ql-ink'
          }`}
        >
          {value ?? (
            <span className="text-[15px] font-semibold tracking-normal text-ql-ink-subtle">
              {notAvailable}
            </span>
          )}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] leading-snug text-ql-ink-muted">
        {statusLabel ? (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${pillClass}`}>
            {statusLabel}
          </span>
        ) : null}
        <span className="min-w-0 truncate">{hint}</span>
      </div>
    </Link>
  );
}

function AccountKindMark({ kind }: { kind: BankAccount['kind'] }) {
  if (kind === 'MFS') {
    return (
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-ql-accent/25 bg-ql-accent-soft text-ql-accent">
        <Smartphone size={16} aria-hidden="true" />
      </span>
    );
  }
  if (kind === 'CASH') {
    return (
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-ql-border bg-ql-sand text-ql-sand-ink">
        <Banknote size={16} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-ql-border bg-ql-brand-soft text-ql-brand">
      <Landmark size={16} aria-hidden="true" />
    </span>
  );
}

function QuickAction({
  to,
  icon: Icon,
  label,
}: {
  to: string;
  icon: typeof FilePlus2;
  label: string;
}) {
  return (
    <Link
      to={to}
      className="group flex min-h-11 items-center gap-2.5 rounded-[10px] border border-ql-border bg-ql-surface px-3 py-2 text-[12.5px] font-semibold text-ql-ink transition-colors hover:border-ql-accent/45 hover:bg-ql-surface-muted/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] bg-ql-brand-soft text-ql-brand transition-colors group-hover:bg-ql-brand group-hover:text-ql-brand-ink">
        <Icon size={14} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ChevronRight
        size={14}
        className="shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent"
        aria-hidden="true"
      />
    </Link>
  );
}

function AttentionIcon({ tone }: { tone: AttentionTone }) {
  if (tone === 'danger') {
    return (
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-ql-danger-soft text-ql-danger">
        <AlertTriangle size={15} aria-hidden="true" />
      </span>
    );
  }
  if (tone === 'warning') {
    return (
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-ql-warning-soft text-ql-warning">
        <AlertTriangle size={15} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-ql-brand-soft text-ql-brand">
      <FileText size={15} aria-hidden="true" />
    </span>
  );
}
