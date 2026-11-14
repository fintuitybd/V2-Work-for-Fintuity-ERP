import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  FileText,
  Landmark,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Users,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { formatCount, formatDate } from '../../core/money';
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
import { ledgerApi } from '../../ledger/api';
import { treasuryApi, type TreasuryLiability } from '../../treasury/api';
import { PageHeader } from '../../shell/PageHeader';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import {
  computeCashPosition,
  computeOverdue,
  fiscalYearStartFor,
  pickCurrentPeriod,
  type CashPosition,
  type OverdueSummary,
} from './dashboardData';
import {
  BangladeshTaxRadarCard,
  CashFlowActivityCard,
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
  closeBlockers: number;
  approvals: {
    payments: number;
    journals: number;
    closeRuns: number;
    total: number;
  } | null;
  unmatchedBankLines: number | null;
  suspenseItems: number | null;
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

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function greetingLabel(firstName: string | null, L: (en: string, bn: string) => string): string {
  const hour = new Date().getHours();
  if (hour < 12) {
    return firstName ? L(`Good morning, ${firstName}`, `সুপ্রভাত, ${firstName}`) : L('Good morning', 'সুপ্রভাত');
  }
  if (hour < 17) {
    return firstName ? L(`Good afternoon, ${firstName}`, `শুভ অপরাহ্ণ, ${firstName}`) : L('Good afternoon', 'শুভ অপরাহ্ণ');
  }
  return firstName ? L(`Good evening, ${firstName}`, `শুভ সন্ধ্যা, ${firstName}`) : L('Good evening', 'শুভ সন্ধ্যা');
}

export default function DashboardPage() {
  const auth = useAuth();
  const { locale, money, numeralScript, experienceMode } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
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

  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showCfoPreview, setShowCfoPreview] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setFatalError(null);
    const warnings: string[] = [];
    const optional = async <T,>(label: string, promise: Promise<T>): Promise<T | null> => {
      try {
        return await promise;
      } catch (error) {
        warnings.push(`${label}: ${errorText(error, L('could not be loaded', 'লোড করা যায়নি'))}`);
        return null;
      }
    };

    try {
      const [periodsResponse, fiscalYearsResponse] = await Promise.all([
        optional(L('periods', 'হিসাবকাল'), setupApi.periods(companyId)),
        optional(L('fiscal years', 'অর্থবছর'), setupApi.fiscalYears(companyId)),
      ]);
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
        canReadDocs
          ? optional(L('sales drafts', 'বিক্রয় খসড়া'), salesApi.documents(companyId, { status: 'DRAFT', limit: 1 }))
          : Promise.resolve(null),
        canReadDocs
          ? optional(L('purchase drafts', 'ক্রয় খসড়া'), purchaseApi.documents(companyId, { status: 'DRAFT', limit: 1 }))
          : Promise.resolve(null),
        canReadDocs
          ? optional(L('recent sales', 'সাম্প্রতিক বিক্রয়'), salesApi.documents(companyId, { limit: 8 }))
          : Promise.resolve(null),
        canReadDocs
          ? optional(L('recent purchases', 'সাম্প্রতিক ক্রয়'), purchaseApi.documents(companyId, { limit: 8 }))
          : Promise.resolve(null),
        canViewReports
          ? optional(L('receivables', 'প্রাপ্য'), salesApi.ageing(companyId, todayIso()))
          : Promise.resolve(null),
        canViewReports
          ? optional(L('payables', 'প্রদেয়'), purchaseApi.apAgeing(companyId, todayIso()))
          : Promise.resolve(null),
        canViewReports && period
          ? optional(L('VAT summary', 'ভ্যাট সারসংক্ষেপ'), reportsApi.run<VatReturnDraft>(companyId, 'VAT_RETURN_DRAFT', { periodId: period.id }))
          : Promise.resolve(null),
        canViewReports && period
          ? optional(
              L('profit and loss', 'লাভ-ক্ষতি'),
              reportsApi.run<ProfitAndLossReport>(companyId, 'PROFIT_AND_LOSS', {
                from: period.startDate,
                to: period.endDate,
              }),
            )
          : Promise.resolve(null),
        canViewReports && period
          ? optional(
              L('balance sheet', 'উদ্বৃত্তপত্র'),
              reportsApi.run<BalanceSheetReport>(companyId, 'BALANCE_SHEET', { asOf: period.endDate }),
            )
          : Promise.resolve(null),
        canViewReports
          ? optional(L('treasury', 'ট্রেজারি'), treasuryApi.liabilities(companyId, { status: 'PENDING', limit: 25 }))
          : Promise.resolve(null),
        canViewReports && period
          ? optional(L('close checklist', 'সমাপনী তালিকা'), closeApi.list(companyId, period.id))
          : Promise.resolve(null),
        canViewReports
          ? optional(L('suspense items', 'সাসপেন্স'), closeApi.suspense(companyId))
          : Promise.resolve(null),
        canViewReports
          ? optional(L('bank accounts', 'ব্যাংক হিসাব'), setupApi.bankAccounts(companyId))
          : Promise.resolve(null),
        canViewReports && fiscalYearStart
          ? optional(L('trial balance', 'রেওয়ামিল'), ledgerApi.trialBalance(companyId, { from: fiscalYearStart, to: todayIso() }))
          : Promise.resolve(null),
        canApprove
          ? optional(
              L('payment approvals', 'পরিশোধ অনুমোদন'),
              purchaseApi.paymentApprovals(companyId, { status: 'PENDING', limit: 1 }),
            )
          : Promise.resolve(null),
        canViewReports
          ? optional(
              L('submitted journals', 'জমাকৃত জার্নাল'),
              ledgerApi.journals(companyId, { status: 'SUBMITTED', limit: 1 }),
            )
          : Promise.resolve(null),
      ]);

      const bankAccounts: BankAccount[] = bankResponse?.bankAccounts ?? [];
      let unmatchedBankLines: number | null = null;
      if (canViewReports && bankAccounts.length > 0) {
        const active = bankAccounts.filter((account) => account.status === 'ACTIVE');
        const lineResults = await Promise.all(
          active.map((account) =>
            optional(
              `${L('bank lines', 'ব্যাংক লাইন')} · ${account.name}`,
              bankingApi.lines(companyId, account.id, { status: 'UNMATCHED', limit: 1 }),
            ),
          ),
        );
        if (lineResults.every((result) => result !== null)) {
          unmatchedBankLines = lineResults.reduce((total, result) => total + (result?.total ?? 0), 0);
        }
      }

      const closeRuns = closeResponse?.closeRuns ?? [];
      const closeRun = [...closeRuns].sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null;
      const closeBlockers = closeRun
        ? closeRun.checks.filter((check) => check.applicable && check.blocking && !check.passed).length
        : 0;
      const closeSubmitted = closeRuns.filter((run) => run.status === 'SUBMITTED').length;
      const paymentsPending = paymentApprovalsResponse?.total ?? 0;
      const journalsSubmitted = submittedJournalsResponse?.total ?? 0;
      const approvals =
        canApprove || canViewReports
          ? {
              payments: canApprove ? paymentsPending : 0,
              journals: journalsSubmitted,
              closeRuns: closeSubmitted,
              total: (canApprove ? paymentsPending : 0) + journalsSubmitted + closeSubmitted,
            }
          : null;

      const cash =
        bankResponse && bankAccounts.length > 0
          ? trialResponse
            ? computeCashPosition(bankAccounts, trialResponse.trialBalance)
            : null
          : null;

      const vatTotals = vatResponse?.report.totals;

      setData({
        period,
        fiscalYears,
        salesDrafts: draftsResponse?.total ?? null,
        purchaseDrafts: purchasesResponse?.total ?? null,
        salesRecent: recentSalesResponse?.entries ?? [],
        purchaseRecent: recentPurchasesResponse?.entries ?? [],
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
        closeBlockers,
        approvals,
        unmatchedBankLines,
        suspenseItems: suspenseResponse ? suspenseResponse.suspense.items.length : null,
        warnings,
      });
    } catch (error) {
      setFatalError(errorText(error, L('Could not load your overview right now.', 'এই মুহূর্তে সারসংক্ষেপ লোড করা যায়নি।')));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [L, canApprove, canReadDocs, canViewReports, companyId]);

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
    if (data.approvals && data.approvals.total > 0) {
      items.push({
        key: 'approvals',
        title: canApprove ? L('Waiting for your sign-off', 'আপনার অনুমোদনের অপেক্ষায়') : L('Pending team approval', 'অনুমোদনের অপেক্ষায়'),
        detail: L(
          `${formatCount(data.approvals.payments, numeralScript)} payment(s), ${formatCount(data.approvals.journals, numeralScript)} journal(s), ${formatCount(data.approvals.closeRuns, numeralScript)} close check(s).`,
          `${formatCount(data.approvals.payments, numeralScript)}টি পরিশোধ, ${formatCount(data.approvals.journals, numeralScript)}টি জার্নাল, ${formatCount(data.approvals.closeRuns, numeralScript)}টি সমাপনী যাচাই।`,
        ),
        href: data.approvals.payments > 0 ? '/app/purchases?tab=PAYMENTS' : data.approvals.closeRuns > 0 ? '/app/close' : '/app/ledger',
        tone: 'warning',
        count: data.approvals.total,
      });
    }
    if (data.closeBlockers > 0) {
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

  const periodLabel = data?.period
    ? `${data.period.label || data.period.code} · ${formatDate(data.period.startDate, locale)} – ${formatDate(data.period.endDate, locale)}`
    : L('No accounting period configured', 'কোনো হিসাবকাল নির্ধারিত নেই');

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
      <>
        <PageHeader
          title={L('Home', 'হোম')}
          description={L('Preparing your latest financial overview and compliance highlights.', 'আপনার সর্বশেষ আর্থিক সারসংক্ষেপ প্রস্তুত করা হচ্ছে।')}
          meta={<span className="ql-badge ql-badge-neutral">{company.legalName}</span>}
        />
        <div role="status" aria-live="polite" className="space-y-4">
          <span className="sr-only">{L('Loading dashboard', 'ড্যাশবোর্ড লোড হচ্ছে')}</span>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="ql-apple-card p-4">
                <div className="ql-skeleton h-3 w-24" />
                <div className="ql-skeleton mt-3 h-7 w-32" />
                <div className="ql-skeleton mt-3 h-3 w-full" />
              </div>
            ))}
          </div>
          <div className="ql-skeleton h-64 w-full rounded-[18px]" />
        </div>
      </>
    );
  }

  const vatDue = data?.vat ? data.vat.netPayablePoisha : null;
  const cashValue = data?.cash ? money(data.cash.totalPoisha) : null;
  const arOpenValue = data?.receivables ? money(data.receivables.openPoisha) : null;
  const apOpenValue = data?.payables ? money(data.payables.openPoisha) : null;

  const firstName = auth.user?.name ? auth.user.name.split(' ')[0] : null;
  const greeting = (
    <span className="inline-flex items-center gap-2.5">
      <span>{greetingLabel(firstName, L)}</span>
      <Sun className="shrink-0 text-amber-500" size={24} aria-hidden />
    </span>
  );

  const heroSubtitle =
    experienceMode === 'cfo'
      ? L(
          'Liquidity, profitability margins, DuPont ROE drivers, working capital, and Bangladesh statutory compliance at a glance.',
          'তারল্য, মুনাফার হার, ডুপন্ট আরওই, কার্যকরী মূলধন এবং বাংলাদেশ কর ও ভ্যাট অবস্থান এক নজরে।',
        )
      : experienceMode === 'guided'
        ? L(
            "Here's what's happening with your business today — cash on hand, upcoming bills, and tax dates made simple.",
            'আজ আপনার ব্যবসার পুরো চিত্র — হাতের নগদ, আসন্ন বিল ও সহজ করের তারিখ একসাথে দেখুন।',
          )
        : L(
            'Daily overview of cash & bank balances, receivables, payables, Mushak 9.1 VAT, withholding challans, and period close.',
            'নগদ ও ব্যাংক ব্যালেন্স, প্রাপ্য, প্রদেয়, মূসক ৯.১ ভ্যাট, উৎসে কর চালান এবং মাস সমাপনীর দৈনন্দিন চিত্র।',
          );

  const showCfoCard = experienceMode === 'cfo' || showCfoPreview;

  return (
    <>
      <PageHeader
        eyebrow={todayFormatted}
        title={greeting}
        description={heroSubtitle}
        meta={
          <>
            <span className="ql-badge ql-badge-neutral">{company.legalName}</span>
            <span className="ql-badge ql-badge-brand">{periodLabel}</span>
            {data?.period?.status === 'CLOSED' ? (
              <span className="ql-badge ql-badge-warning">{L('Period closed', 'হিসাবকাল বন্ধ')}</span>
            ) : null}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {experienceMode !== 'cfo' ? (
              <button
                type="button"
                onClick={() => setShowCfoPreview((prev) => !prev)}
                className="ql-btn ql-btn-sm ql-btn-secondary"
              >
                <BarChart3 size={14} aria-hidden />
                {showCfoPreview ? L('Hide CFO ratios', 'সিএফও অনুপাত লুকান') : L('CFO ratios', 'সিএফও অনুপাত')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setRefreshKey((value) => value + 1)}
              className="ql-btn ql-btn-sm ql-btn-secondary"
            >
              <RefreshCw size={14} aria-hidden />
              {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      />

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
          <p className="flex items-center gap-2 font-semibold text-ql-warning">
            <AlertTriangle size={16} aria-hidden /> {L('Some sections are still catching up', 'কিছু তথ্য লোড করা যায়নি')}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-ql-ink-muted">
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {!data?.period ? (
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

      <section
        aria-labelledby="dashboard-kpis"
        className="ql-apple-card overflow-hidden"
      >
        <div
          className="h-[3px] w-full bg-gradient-to-r from-[#082d58] via-[#0b416d] to-[#00b9a8]"
          aria-hidden="true"
        />
        <h2 id="dashboard-kpis" className="sr-only">
          {L('Key figures', 'প্রধান সংখ্যা')}
        </h2>
        <div className="grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          <KpiCard
            label={L('Cash & bank balances', 'নগদ ও ব্যাংক ব্যালেন্স')}
            value={cashValue}
            hint={
              data?.cash
                ? L(
                    `Across ${formatCount(data.cash.entries.length, numeralScript)} active bank, cash & MFS accounts.`,
                    `${formatCount(data.cash.entries.length, numeralScript)}টি ব্যাংক, নগদ ও এমএফএস হিসাব মিলিয়ে।`,
                  )
                : L(
                    'Add a bank, cash or MFS account to see your live cash position.',
                    'নগদ অবস্থা দেখতে ব্যাংক, নগদ বা এমএফএস হিসাব যোগ করুন।',
                  )
            }
            href="/app/banking"
            linkLabel={L('Open banking', 'ব্যাংকিং খুলুন')}
            icon={Banknote}
            tone="success"
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />
          <KpiCard
            label={L('Open receivables', 'মোট প্রাপ্য')}
            value={arOpenValue}
            hint={
              data?.receivables
                ? data.receivables.overdueCount > 0
                  ? L(
                      `${money(data.receivables.overduePoisha)} overdue across ${formatCount(data.receivables.overdueCount, numeralScript)} invoice(s).`,
                      `${formatCount(data.receivables.overdueCount, numeralScript)}টি চালানে ${money(data.receivables.overduePoisha)} মেয়াদোত্তীর্ণ।`,
                    )
                  : L(
                      `All ${formatCount(data.receivables.openCount, numeralScript)} open customer invoice(s) are on schedule.`,
                      `সব ${formatCount(data.receivables.openCount, numeralScript)}টি খোলা চালান সময়মতো আছে।`,
                    )
                : L('Customer receivables summary appears here once invoices are posted.', 'চালান পোস্ট হলে প্রাপ্য তথ্য এখানে দেখা যাবে।')
            }
            href="/app/sales?tab=AGEING"
            linkLabel={L('View receivables', 'প্রাপ্য দেখুন')}
            icon={Receipt}
            tone={data?.receivables && data.receivables.overduePoisha > 0n ? 'warning' : 'neutral'}
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />
          <KpiCard
            label={L('Open payables', 'মোট প্রদেয়')}
            value={apOpenValue}
            hint={
              data?.payables
                ? data.payables.overdueCount > 0
                  ? L(
                      `${money(data.payables.overduePoisha)} overdue across ${formatCount(data.payables.overdueCount, numeralScript)} supplier bill(s).`,
                      `${formatCount(data.payables.overdueCount, numeralScript)}টি বিলে ${money(data.payables.overduePoisha)} মেয়াদোত্তীর্ণ।`,
                    )
                  : L(
                      `${formatCount(data.payables.openCount, numeralScript)} open supplier bill(s) awaiting payment.`,
                      `${formatCount(data.payables.openCount, numeralScript)}টি খোলা সরবরাহকারী বিল পরিশোধের অপেক্ষায়।`,
                    )
                : L('Supplier payables summary appears here once bills are posted.', 'বিল পোস্ট হলে প্রদেয় তথ্য এখানে দেখা যাবে।')
            }
            href="/app/purchases?tab=AGEING"
            linkLabel={L('View payables', 'প্রদেয় দেখুন')}
            icon={ShoppingCart}
            tone={data?.payables && data.payables.overduePoisha > 0n ? 'warning' : 'neutral'}
            notAvailable={L('Not available', 'উপলব্ধ নয়')}
          />
          <KpiCard
            label={L('Net VAT (Mushak 9.1)', 'নিট ভ্যাট (মূসক ৯.১)')}
            value={vatDue === null ? null : vatDue === 0n ? money(0n) : money(vatDue, { sign: true })}
            hint={
              data?.vat
                ? L(
                    `Output ${money(data.vat.outputVatPoisha)} · Claimable input ${money(data.vat.inputVatClaimablePoisha)}`,
                    `আউটপুট ${money(data.vat.outputVatPoisha)} · ইনপুট ${money(data.vat.inputVatClaimablePoisha)}`,
                  )
                : L(
                    'Select an active period with VAT activity to view Mushak 9.1 readiness.',
                    'মূসক ৯.১ দেখতে ভ্যাট কার্যক্রমসহ একটি হিসাবকাল নির্বাচন করুন।',
                  )
            }
            href="/app/reports?report=VAT_RETURN_DRAFT"
            linkLabel={L('Open Mushak 9.1', 'মূসক ৯.১ খুলুন')}
            icon={FileText}
            tone={data?.vat && !data.vat.zeroVariance ? 'warning' : 'neutral'}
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
          />
        </div>
      ) : null}

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.6fr)]">
        <div className="space-y-5">
          <CashFlowActivityCard
            salesDocs={data?.salesRecent ?? []}
            purchaseDocs={data?.purchaseRecent ?? []}
            money={money}
            locale={locale}
            numeralScript={numeralScript}
            experienceMode={experienceMode}
            L={L}
          />

          <BangladeshTaxRadarCard
            vat={data?.vat ?? null}
            pendingTreasury={data?.pendingTreasury ?? null}
            money={money}
            locale={locale}
            numeralScript={numeralScript}
            experienceMode={experienceMode}
            L={L}
          />

          <section
            aria-labelledby="needs-attention"
            className="ql-apple-card overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold tracking-tight text-ql-accent">
                  {L('What needs you today', 'আজকের করণীয় তালিকা')}
                </p>
                <h2
                  id="needs-attention"
                  className="mt-0.5 text-[17px] font-bold tracking-[-0.02em] text-ql-ink"
                >
                  {L('Priority follow-ups', 'অগ্রাধিকারমূলক কাজ')}
                </h2>
              </div>
              <span className="rounded-lg border border-ql-border bg-ql-surface-muted px-2.5 py-1 font-mono text-[11.5px] font-bold text-ql-ink">
                {formatCount(attentionItems.length, numeralScript)} {L('item(s)', 'টি')}
              </span>
            </div>
            {attentionItems.length === 0 ? (
              <div className="flex items-start gap-3.5 px-5 py-6">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 size={18} aria-hidden />
                </span>
                <div>
                  <p className="text-[14.5px] font-bold tracking-[-0.015em] text-ql-ink">
                    {L('All caught up — nothing waiting on you right now', 'সব কিছু গুছানো আছে — এখনই কোনো জরুরি কাজ বাকি নেই')}
                  </p>
                  <p className="mt-1 text-[13px] leading-5 text-ql-ink-muted">
                    {L(
                      'No unposted drafts, unmatched bank entries, or overdue tax exceptions need your attention right now.',
                      'অপোস্টকৃত খসড়া, অমিল ব্যাংক লাইন বা জরুরি কর সংক্রান্ত কোনো কাজ এখন বাকি নেই।',
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-ql-border">
                {attentionItems.map((item) => (
                  <li key={item.key}>
                    <Link
                      to={item.href}
                      className="group flex items-start gap-3.5 px-5 py-3.5 transition-colors hover:bg-ql-surface-muted/60 focus-visible:bg-ql-surface-muted"
                    >
                      <AttentionIcon tone={item.tone} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-bold tracking-[-0.015em] text-ql-ink group-hover:text-ql-brand">
                            {item.title}
                          </span>
                          {item.count !== undefined ? (
                            <span
                              className={`ql-badge font-mono text-[11px] ${
                                item.tone === 'danger'
                                  ? 'ql-badge-danger'
                                  : item.tone === 'warning'
                                    ? 'ql-badge-warning'
                                    : 'ql-badge-neutral'
                              }`}
                            >
                              {formatCount(item.count, numeralScript)}
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-[12.5px] leading-5 text-ql-ink-muted">
                          {item.detail}
                        </span>
                      </span>
                      <ArrowRight
                        size={15}
                        className="mt-1.5 shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data?.cash && data.cash.entries.length > 0 ? (
            <section
              aria-labelledby="cash-breakdown"
              className="ql-apple-card overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border px-5 py-4">
                <div>
                  <p className="text-[11px] font-semibold tracking-tight text-ql-accent">
                    {L('Accounts at a glance', 'নগদ ও ব্যাংক কাঠামো')}
                  </p>
                  <h2
                    id="cash-breakdown"
                    className="mt-0.5 text-[17px] font-bold tracking-[-0.02em] text-ql-ink"
                  >
                    {L('Cash, bank & mobile wallets', 'নগদ, ব্যাংক ও মোবাইল ওয়ালেট')}
                  </h2>
                </div>
                <Link
                  to="/app/banking"
                  className="inline-flex items-center gap-1 text-[12.5px] font-bold text-ql-accent hover:underline"
                >
                  {L('Reconcile accounts', 'হিসাব মিলান')} <ArrowRight size={13} aria-hidden />
                </Link>
              </div>
              <ul className="divide-y divide-ql-border">
                {(() => {
                  const maxAbs = data.cash.entries.reduce((acc, entry) => {
                    const abs = entry.balancePoisha < 0n ? -entry.balancePoisha : entry.balancePoisha;
                    return abs > acc ? abs : acc;
                  }, 1n);
                  return data.cash.entries.slice(0, 8).map((entry) => {
                    const abs = entry.balancePoisha < 0n ? -entry.balancePoisha : entry.balancePoisha;
                    const pct = Number((abs * 100n) / maxAbs);
                    return (
                      <li
                        key={entry.glAccountId}
                        className="px-5 py-3 transition-colors hover:bg-ql-surface-muted/40"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className="rounded-md border border-ql-border bg-ql-surface-muted px-2 py-0.5 text-[11px] font-semibold text-ql-ink-muted">
                              {humanizeEnumLabel(entry.kind, locale)}
                            </span>
                            <span className="truncate font-bold text-ql-ink">{entry.name}</span>
                          </span>
                          <span className="ql-money font-bold text-ql-ink">
                            {money(entry.balancePoisha)}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ql-surface-muted">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#082d58] to-[#00b9a8]"
                            style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                          />
                        </div>
                      </li>
                    );
                  });
                })()}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="space-y-5">
          <section
            aria-labelledby="quick-actions"
            className="ql-apple-card p-5"
          >
            <p className="text-[11px] font-semibold tracking-tight text-ql-accent">
              {L('Everyday shortcuts', 'প্রতিদিনের কাজ')}
            </p>
            <h2
              id="quick-actions"
              className="mt-0.5 text-[17px] font-bold tracking-[-0.02em] text-ql-ink"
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
                    'Start your most common accounting and tax tasks in one click.',
                    'এক ক্লিকে আপনার দৈনন্দিন হিসাব ও কর সংক্রান্ত কাজ শুরু করুন।',
                  )}
            </p>
            <div className="mt-3.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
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
          </section>

          <section
            aria-labelledby="close-status"
            className="overflow-hidden rounded-[18px] border border-[#0f3966] bg-[#082a4e] p-5 text-[#e6f4f1] shadow-[0_18px_40px_-22px_rgba(8,42,78,0.55)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold tracking-tight text-[#04c2b1]">
                  {L('Month-end wrap-up', 'মাস সমাপনী অবস্থা')}
                </p>
                <h2
                  id="close-status"
                  className="mt-0.5 text-[17px] font-bold tracking-[-0.02em] text-white"
                >
                  {L('Close readiness', 'সমাপনী প্রস্তুতি')}
                </h2>
                <p className="mt-0.5 text-[11.5px] text-[#88a8c0]">{periodLabel}</p>
              </div>
              {data?.closeRun ? (
                <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#5eead4]">
                  {humanizeEnumLabel(data.closeRun.status, locale)}
                </span>
              ) : (
                <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#9db4c7]">
                  {L('Ready to start', 'শুরুর জন্য প্রস্তুত')}
                </span>
              )}
            </div>
            <dl className="mt-4 space-y-2.5 border-y border-white/10 py-3.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#9db4c7]">{L('Open checklist items', 'বাকি যাচাই আইটেম')}</dt>
                <dd className="font-mono font-bold text-white">{data?.closeBlockers ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#9db4c7]">{L('Last checked', 'সর্বশেষ যাচাই')}</dt>
                <dd className="font-semibold text-white">
                  {data?.closeRun ? formatDate(data.closeRun.createdAt.slice(0, 10), locale) : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#9db4c7]">{L('Period status', 'হিসাবকাল অবস্থা')}</dt>
                <dd className="font-semibold text-[#5eead4]">
                  {data?.period?.status ? humanizeEnumLabel(data.period.status, locale) : '—'}
                </dd>
              </div>
            </dl>
            <Link
              to="/app/close"
              className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-[10px] bg-[#00b9a8] px-4 py-2 text-[12.5px] font-bold text-[#042222] transition hover:bg-[#17d3c0]"
            >
              {canSubmitClose || canApprove
                ? L('Open month-end close', 'মাস সমাপনী খুলুন')
                : L('View close checklist', 'সমাপনী চেকলিস্ট দেখুন')}
              <ArrowRight size={14} aria-hidden />
            </Link>
          </section>
        </div>
      </div>

      <p className="mt-5 text-[12px] leading-5 text-ql-ink-muted">
        {L(
          'Live overview built from your posted entries, open bills, and tax schedules. Statutory returns remain drafts until you finalize and file them.',
          'আপনার পোস্টকৃত লেনদেন, খোলা বিল এবং কর তফসিলের ভিত্তিতে প্রস্তুত লাইভ সারসংক্ষেপ। চূড়ান্ত ও দাখিল না করা পর্যন্ত রিটার্নগুলো খসড়া হিসেবে থাকে।',
        )}
      </p>
    </>
  );
}

function KpiCard({
  label,
  value,
  hint,
  href,
  linkLabel,
  icon: Icon,
  tone,
  notAvailable,
}: {
  label: string;
  value: string | null;
  hint: string;
  href: string;
  linkLabel: string;
  icon: typeof Banknote;
  tone: 'neutral' | 'warning' | 'success';
  notAvailable: string;
}) {
  const valueTone = tone === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-ql-ink';
  const iconTone =
    tone === 'warning'
      ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
      : tone === 'success'
        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
        : 'bg-ql-accent/12 text-ql-accent';

  return (
    <article className="group relative flex flex-col justify-between p-5 transition-colors duration-200 hover:bg-ql-surface-muted/40 sm:p-6">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold tracking-tight text-ql-ink-muted">
            {label}
          </h3>
          <span
            className={`grid h-8 w-8 place-items-center rounded-[10px] transition-transform duration-200 group-hover:scale-105 ${iconTone}`}
          >
            <Icon size={15} aria-hidden />
          </span>
        </div>
        <p
          className={`ql-money mt-3.5 text-[27px] font-bold leading-none tracking-[-0.035em] sm:text-[30px] ${valueTone}`}
        >
          {value ?? (
            <span className="text-[16px] font-semibold tracking-normal text-ql-ink-subtle">
              {notAvailable}
            </span>
          )}
        </p>
        <p className="mt-2.5 text-[12.5px] leading-5 text-ql-ink-muted">{hint}</p>
      </div>
      <Link
        to={href}
        className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ql-ink transition-colors hover:text-ql-accent"
      >
        <span>{linkLabel}</span>
        <ArrowRight
          size={13}
          aria-hidden
          className="text-ql-accent transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </article>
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
      className="group flex min-h-[42px] items-center gap-2.5 rounded-[11px] border border-ql-border bg-ql-surface px-3.5 py-2 text-[13px] font-semibold tracking-[-0.01em] text-ql-ink transition-all hover:-translate-y-0.5 hover:border-ql-accent/50 hover:bg-ql-surface-muted/50 hover:shadow-sm"
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-ql-accent/12 text-ql-accent transition-colors group-hover:bg-ql-brand group-hover:text-white">
        <Icon size={14} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ArrowRight
        size={13}
        className="shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent"
        aria-hidden
      />
    </Link>
  );
}

function AttentionIcon({ tone }: { tone: AttentionTone }) {
  if (tone === 'danger') {
    return (
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
        <AlertTriangle size={15} aria-hidden />
      </span>
    );
  }
  if (tone === 'warning') {
    return (
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
        <AlertTriangle size={15} aria-hidden />
      </span>
    );
  }
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-teal-50 text-teal-600 dark:bg-teal-950/40 dark:text-teal-400">
      <FileText size={15} aria-hidden />
    </span>
  );
}
