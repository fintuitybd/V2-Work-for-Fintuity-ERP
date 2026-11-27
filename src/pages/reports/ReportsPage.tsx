import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  Banknote,
  BookOpen,
  CalendarRange,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Layers,
  Printer,
  RefreshCw,
  Scale,
  ScrollText,
  ShieldCheck,
  Table2,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { formatDate } from '../../core/money';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { setupApi, type SetupAccount } from '../../setup/api';
import { masterApi, type Party } from '../../masters/api';
import { treasuryApi, type TreasuryLiability } from '../../treasury/api';
import {
  reportsApi,
  type AgeingReport,
  type BalanceSheetReport,
  type CashFlowReport,
  type ChangesInEquityReport,
  type CorporateTaxEntityProfile,
  type CorporateTaxScheduleDto,
  type ItaSection30AuditDto,
  type GeneralLedgerReport,
  type JournalListingReport,
  type ProfitAndLossReport,
  type ReportCatalog,
  type ReportEnvelope,
  type ReportKey,
  type ReportQuery,
  type StockValuation,
  type TrialBalanceReport,
  type VatRegisterReport,
  type VatReturnDraft,
  type WithholdingRegister,
} from '../../reports/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { Dialog } from '../../components/ui/Dialog';
import { ReportAmount, CheckList, SectionTable, TemplateBadge, ReportEmpty } from './reportUi';
import { JournalEvidenceModal } from './JournalEvidenceModal';
import { StatementDrillDownDrawer } from './StatementDrillDownDrawer';
import { formatDate as formatLedgerDate } from '../ledger/ledgerUi';
import { formatTrialBalanceVerification } from '../ledger/trialBalanceProof';

const CorporateTaxItaPanel = lazy(() => import('./CorporateTaxItaPanel'));
const VatMushakRegistersPanel = lazy(() => import('./VatMushakRegistersPanel'));
const WithholdingReturnPage = lazy(async () => {
  const { WithholdingReturnPage } = await import('./WithholdingReturnPage');
  return { default: WithholdingReturnPage };
});
const ReportPrintModal = lazy(async () => {
  const { ReportPrintModal } = await import('./ReportPrintModal');
  return { default: ReportPrintModal };
});

type TabKey =
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'CASH_FLOW'
  | 'CHANGES_IN_EQUITY'
  | 'TRIAL_BALANCE'
  | 'GENERAL_LEDGER'
  | 'AR_AGEING'
  | 'AP_AGEING'
  | 'STOCK_VALUATION'
  | 'VAT_RETURN_DRAFT'
  | 'SECTION_177_RETURN'
  | 'QUARTERLY_TAX_RETURN'
  | 'CORPORATE_TAX'
  | 'VAT_PURCHASE_REGISTER'
  | 'VAT_SALES_REGISTER'
  | 'MUSHAK_6_2_1'
  | 'MUSHAK_6_5'
  | 'MUSHAK_6_8'
  | 'MUSHAK_6_10'
  | 'WITHHOLDING_REGISTER'
  | 'CFO_ANALYTICS'
  | 'JOURNAL_LISTING';

type SuiteKey = 'STATEMENTS' | 'VAT' | 'TAX' | 'SUBLEDGERS';

type Preset = 'MONTH' | 'QUARTER' | 'YTD' | 'YEAR' | 'CUSTOM';

const REPORT_SUITES: Array<{ key: SuiteKey; en: string; bn: string; icon: typeof FileText }> = [
  { key: 'STATEMENTS', en: 'Financial Statements', bn: 'আর্থিক বিবরণী', icon: Landmark },
  { key: 'VAT', en: 'NBR VAT & Mushak Registers', bn: 'এনবিআর ভ্যাট ও মূসক রেজিস্টার', icon: ScrollText },
  { key: 'TAX', en: 'Corporate Tax & ITA 2023', bn: 'কর্পোরেট কর ও আয়কর আইন ২০২৩', icon: ShieldCheck },
  { key: 'SUBLEDGERS', en: 'Sub-Ledgers & Aging', bn: 'সহায়ক খতিয়ান ও এজিং', icon: BookOpen },
];

const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; suite: SuiteKey }> = [
  { key: 'PROFIT_AND_LOSS', en: 'Profit or loss', bn: 'মুনাফা বা ক্ষতি', icon: TrendingUp, suite: 'STATEMENTS' },
  { key: 'BALANCE_SHEET', en: 'Financial position', bn: 'আর্থিক অবস্থান', icon: Landmark, suite: 'STATEMENTS' },
  { key: 'CASH_FLOW', en: 'Cash flows', bn: 'নগদ প্রবাহ', icon: Banknote, suite: 'STATEMENTS' },
  { key: 'CHANGES_IN_EQUITY', en: 'Changes in equity', bn: 'ইকুইটির পরিবর্তন', icon: Scale, suite: 'STATEMENTS' },
  { key: 'TRIAL_BALANCE', en: 'Trial balance', bn: 'রেওয়ামিল', icon: Table2, suite: 'STATEMENTS' },
  { key: 'CFO_ANALYTICS', en: 'Financial ratios & analysis', bn: 'আর্থিক অনুপাত ও বিশ্লেষণ', icon: Activity, suite: 'STATEMENTS' },
  { key: 'VAT_RETURN_DRAFT', en: 'Mushak 9.1 VAT Return', bn: 'মূসক ৯.১ ভ্যাট রিটার্ন', icon: ShieldCheck, suite: 'VAT' },
  { key: 'VAT_PURCHASE_REGISTER', en: 'VAT purchase (6.1)', bn: 'ভ্যাট ক্রয় (৬.১)', icon: FileText, suite: 'VAT' },
  { key: 'VAT_SALES_REGISTER', en: 'VAT sales (6.2)', bn: 'ভ্যাট বিক্রয় (৬.২)', icon: FileText, suite: 'VAT' },
  { key: 'MUSHAK_6_2_1', en: 'Mushak 6.2.1 (Trading)', bn: 'মূসক ৬.২.১ (ট্রেডিং)', icon: FileText, suite: 'VAT' },
  { key: 'MUSHAK_6_5', en: 'Mushak 6.5 transfer', bn: 'মূসক ৬.৫ স্থানান্তর', icon: FileSpreadsheet, suite: 'VAT' },
  { key: 'MUSHAK_6_8', en: 'Mushak 6.8 debit notes', bn: 'মূসক ৬.৮ ডেবিট নোট', icon: FileText, suite: 'VAT' },
  { key: 'MUSHAK_6_10', en: 'Mushak 6.10 (>200k)', bn: 'মূসক ৬.১০ (>২ লাখ)', icon: ScrollText, suite: 'VAT' },
  { key: 'WITHHOLDING_REGISTER', en: 'VDS/TDS register', bn: 'ভিডিএস/টিডিএস রেজিস্টার', icon: ScrollText, suite: 'VAT' },
  { key: 'CORPORATE_TAX', en: 'Corporate tax (s.30 / s.163)', bn: 'কর্পোরেট কর (ধারা ৩০ / ১৬৩)', icon: Scale, suite: 'TAX' },
  { key: 'SECTION_177_RETURN', en: 'Monthly TDS (ITA s.177)', bn: 'মাসিক টিডিএস (ধারা ১৭৭)', icon: ShieldCheck, suite: 'TAX' },
  { key: 'QUARTERLY_TAX_RETURN', en: 'Quarterly return (Q1–Q4)', bn: 'ত্রৈমাসিক রিটার্ন (Q1–Q4)', icon: CalendarRange, suite: 'TAX' },
  { key: 'GENERAL_LEDGER', en: 'GL detail', bn: 'জিএল বিবরণ', icon: BookOpen, suite: 'SUBLEDGERS' },
  { key: 'AR_AGEING', en: 'Receivables ageing', bn: 'প্রাপ্য এজিং', icon: CalendarRange, suite: 'SUBLEDGERS' },
  { key: 'AP_AGEING', en: 'Payables ageing', bn: 'প্রদেয় এজিং', icon: CalendarRange, suite: 'SUBLEDGERS' },
  { key: 'STOCK_VALUATION', en: 'Stock valuation', bn: 'স্টক মূল্যায়ন', icon: FileSpreadsheet, suite: 'SUBLEDGERS' },
  { key: 'JOURNAL_LISTING', en: 'Journal listing', bn: 'জার্নাল তালিকা', icon: BookOpen, suite: 'SUBLEDGERS' },
];

const AS_OF_TABS = new Set<TabKey>(['BALANCE_SHEET', 'AR_AGEING', 'AP_AGEING', 'STOCK_VALUATION']);
const COMPARATIVE_TABS = new Set<TabKey>([...AS_OF_TABS, 'PROFIT_AND_LOSS', 'CASH_FLOW', 'CHANGES_IN_EQUITY']);
const WORKBENCH_TABS = new Set<TabKey>(['SECTION_177_RETURN', 'QUARTERLY_TAX_RETURN', 'CFO_ANALYTICS']);
const COMPANY_ONLY_TABS = new Set<TabKey>(['VAT_RETURN_DRAFT', 'CORPORATE_TAX']);
const SERVICE_SME_REPORT_TABS = new Set<TabKey>([
  'PROFIT_AND_LOSS',
  'BALANCE_SHEET',
  'CASH_FLOW',
  'CHANGES_IN_EQUITY',
  'TRIAL_BALANCE',
  'CFO_ANALYTICS',
  'GENERAL_LEDGER',
  'AR_AGEING',
  'JOURNAL_LISTING',
]);
const TAB_KEYS = new Set<TabKey>(TABS.map((entry) => entry.key));

function tabFromQuery(value: string | null): TabKey | null {
  if (!value) return null;
  if (value === 'WITHHOLDING_RETURN') return 'SECTION_177_RETURN';
  return TAB_KEYS.has(value as TabKey) ? (value as TabKey) : null;
}

function reportKey(tab: TabKey): ReportKey {
  if (tab === 'SECTION_177_RETURN' || tab === 'QUARTERLY_TAX_RETURN') return 'WITHHOLDING_REGISTER';
  if (tab === 'CFO_ANALYTICS') return 'PROFIT_AND_LOSS';
  return tab as ReportKey;
}

function presetLabel(preset: Preset, locale: 'en-BD' | 'bn-BD'): string {
  const labels: Record<Preset, [string, string]> = {
    MONTH: ['Month', 'মাস'],
    QUARTER: ['Quarter', 'ত্রৈমাসিক'],
    YTD: ['Year to date', 'বছরের শুরু থেকে'],
    YEAR: ['Fiscal year', 'অর্থবছর'],
    CUSTOM: ['Custom range', 'কাস্টম পরিসর'],
  };
  return localized(locale, labels[preset][0], labels[preset][1]);
}

type ReportResult = {
  report: ReportEnvelope;
  corporateTax?: { schedule: CorporateTaxScheduleDto; audit: ItaSection30AuditDto };
};

type ReportRequest =
  | { key: string; status: 'loading' }
  | { key: string; status: 'loaded'; result: ReportResult }
  | { key: string; status: 'error'; message: string };

export default function ReportsPage() {
  const auth = useAuth();
  const { locale, numeralScript, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const companyId = auth.activeCompany?.id ?? '';

  const [searchParams] = useSearchParams();
  const requestedTab = tabFromQuery(searchParams.get('report') ?? searchParams.get('tab'));
  const [catalog, setCatalog] = useState<ReportCatalog | null>(null);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>(requestedTab ?? 'PROFIT_AND_LOSS');
  const [preset, setPreset] = useState<Preset>('MONTH');
  const [branchId, setBranchId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [asOf, setAsOf] = useState('');
  const [comparativePeriodId, setComparativePeriodId] = useState('');
  const [glAccountId, setGlAccountId] = useState('');
  const [reportRequest, setReportRequest] = useState<ReportRequest | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [feedback, setFeedback] = useState<{ key: string; tone: 'info' | 'error'; message: string } | null>(null);
  const [printReport, setPrintReport] = useState<ReportEnvelope | null>(null);
  const [evidenceJournalId, setEvidenceJournalId] = useState<string | null>(null);
  const [drillDownTarget, setDrillDownTarget] = useState<{
    noteRef?: string;
    accountCode?: string;
    accountId?: string;
    title?: string;
  } | null>(null);
  const [page, setPage] = useState(1);

  const [taxEntityProfile, setTaxEntityProfile] = useState<CorporateTaxEntityProfile>('NON_PUBLIC_COMPANY');

  const isServiceSmePilot = auth.pilotScopeProfile === 'service_sme';
  const availableTabs = useMemo(
    () => (isServiceSmePilot ? TABS.filter((entry) => SERVICE_SME_REPORT_TABS.has(entry.key)) : TABS),
    [isServiceSmePilot],
  );
  const availableSuites = useMemo(
    () => REPORT_SUITES.filter((suite) => availableTabs.some((entry) => entry.suite === suite.key)),
    [availableTabs],
  );

  useEffect(() => {
    if (requestedTab && availableTabs.some((entry) => entry.key === requestedTab)) {
      setTab(requestedTab);
      setPage(1);
    }
  }, [availableTabs, requestedTab]);

  useEffect(() => {
    if (!availableTabs.some((entry) => entry.key === tab)) {
      setTab(availableTabs[0]?.key ?? 'PROFIT_AND_LOSS');
      setPage(1);
    }
  }, [availableTabs, tab]);

  const selectedPeriod = useMemo(
    () => catalog?.periods.find((period) => period.id === periodId) ?? null,
    [catalog, periodId],
  );
  const selectedFiscalYear = useMemo(
    () => catalog?.fiscalYears.find((year) => year.id === selectedPeriod?.fiscalYearId) ?? null,
    [catalog, selectedPeriod],
  );
  const orderedPeriods = useMemo(
    () => [...(catalog?.periods ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [catalog],
  );
  const precedingPeriods = selectedPeriod
    ? orderedPeriods.filter((period) =>
        period.fiscalYearId === selectedPeriod.fiscalYearId && period.endDate <= selectedPeriod.endDate,
      )
    : [];
  const quarterStart = precedingPeriods[Math.max(0, precedingPeriods.length - 3)]?.startDate;
  const yearStart = selectedFiscalYear?.startDate ?? selectedPeriod?.startDate ?? '';
  const from = {
    MONTH: selectedPeriod?.startDate ?? '',
    QUARTER: quarterStart ?? selectedPeriod?.startDate ?? '',
    YTD: yearStart,
    YEAR: yearStart,
    CUSTOM: customFrom,
  }[preset];
  const to = preset === 'CUSTOM'
    ? customTo
    : (preset === 'YEAR' ? selectedFiscalYear?.endDate : undefined) ?? selectedPeriod?.endDate ?? '';
  const activeSuite = availableTabs.find((entry) => entry.key === tab)?.suite ?? 'STATEMENTS';
  const suiteTabs = availableTabs.filter((entry) => entry.suite === activeSuite);

  function selectPeriod(nextPeriodId: string) {
    const index = orderedPeriods.findIndex((period) => period.id === nextPeriodId);
    setPeriodId(nextPeriodId);
    setAsOf(orderedPeriods[index]?.endDate ?? '');
    setComparativePeriodId(orderedPeriods[index - 1]?.id ?? '');
    setPage(1);
  }

  function selectPreset(nextPreset: Preset) {
    if (nextPreset === 'CUSTOM') {
      setCustomFrom(from);
      setCustomTo(to);
    }
    setPreset(nextPreset);
    setPage(1);
  }

  function selectCustomRange(nextFrom: string, nextTo: string) {
    setCustomFrom(nextFrom);
    setCustomTo(nextTo);
    setPreset('CUSTOM');
    setPage(1);
  }

  useEffect(() => {
    setCatalog(null);
    setAccounts([]);
    setReportRequest(null);
    setPrintReport(null);
    setEvidenceJournalId(null);
    setDrillDownTarget(null);
    setFeedback(null);
    if (!companyId) return;
    if (auth.demoMode) {
      setLoadingCatalog(false);
      return;
    }
    let cancelled = false;
    setLoadingCatalog(true);
    setError(null);
    void Promise.all([reportsApi.catalog(companyId), setupApi.accounts(companyId)])
      .then(([catalogResponse, accountResponse]) => {
        if (cancelled) return;
        setCatalog(catalogResponse.catalog);
        setAccounts(accountResponse.accounts);
        const periods = [...catalogResponse.catalog.periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
        const latest = periods[periods.length - 1];
        setBranchId('');
        setPeriodId(latest?.id ?? '');
        setCustomFrom(latest?.startDate ?? '');
        setCustomTo(latest?.endDate ?? '');
        setAsOf(latest?.endDate ?? '');
        setComparativePeriodId(periods[periods.length - 2]?.id ?? '');
        setGlAccountId(accountResponse.accounts.find((account) => account.isActive)?.id ?? '');
        setPage(1);
      })
      .catch((caught) => {
        if (!cancelled) setError(apiErrorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, [auth.demoMode, companyId]);

  const branchScopeUnsupported = COMPANY_ONLY_TABS.has(tab);

  const reportQuery = useMemo((): ReportQuery => {
    const query: ReportQuery = {};
    if (branchId && !branchScopeUnsupported) query.branchId = branchId;
    if (AS_OF_TABS.has(tab)) {
      if (periodId) query.periodId = periodId;
      if (asOf) query.asOf = asOf;
      if (comparativePeriodId) query.comparativePeriodId = comparativePeriodId;
    } else {
      if (preset === 'MONTH' && periodId) query.periodId = periodId;
      else if (from && to) {
        query.from = from;
        query.to = to;
      }
      if (comparativePeriodId && COMPARATIVE_TABS.has(tab)) {
        query.comparativePeriodId = comparativePeriodId;
      }
    }
    if (tab === 'VAT_SALES_REGISTER' || tab === 'VAT_PURCHASE_REGISTER') {
      query.page = page;
      query.pageSize = 100;
    }
    if (tab === 'JOURNAL_LISTING') {
      query.limit = 100;
      query.offset = (page - 1) * 100;
    }
    return query;
  }, [asOf, branchId, branchScopeUnsupported, comparativePeriodId, from, page, periodId, preset, tab, to]);

  const canLoadReport =
    Boolean(companyId && catalog?.company.id === companyId && !auth.demoMode) &&
    !WORKBENCH_TABS.has(tab) &&
    Boolean(reportQuery.periodId || reportQuery.asOf || (reportQuery.from && reportQuery.to)) &&
    (tab !== 'GENERAL_LEDGER' || Boolean(glAccountId));
  const accountFilter = tab === 'GENERAL_LEDGER' ? glAccountId : undefined;
  const entityProfile = tab === 'CORPORATE_TAX' ? taxEntityProfile : undefined;
  const reportRequestKey = canLoadReport
    ? JSON.stringify([companyId, tab, periodId, preset, reportQuery, accountFilter, entityProfile, reloadCount])
    : '';
  const currentRequest = reportRequest?.key === reportRequestKey ? reportRequest : null;
  const reportResult = currentRequest?.status === 'loaded' ? currentRequest.result : null;
  const report = reportResult?.report ?? null;
  const loadingReport = Boolean(reportRequestKey) && (!currentRequest || currentRequest.status === 'loading');
  const reportError = currentRequest?.status === 'error' ? currentRequest.message : null;
  const reportFeedback = feedback?.key === reportRequestKey ? feedback : null;

  useEffect(() => {
    if (!reportRequestKey) return;
    let cancelled = false;
    setReportRequest({ key: reportRequestKey, status: 'loading' });

    async function fetchReport(): Promise<ReportResult> {
      if (entityProfile) {
        const [{ report, schedule }, { audit }] = await Promise.all([
          reportsApi.getCorporateTaxSchedule(companyId, { ...reportQuery, entityProfile }),
          reportsApi.getItaSection30Audit(companyId, reportQuery),
        ]);
        const branch = catalog?.branches.find((entry) => entry.id === report.scope.branchId);
        return {
          report: {
            ...report,
            scope: {
              ...report.scope,
              companyName: catalog?.company.legalName ?? report.scope.companyName,
              companyBin: catalog?.company.bin ?? report.scope.companyBin,
              branchCode: branch?.code ?? null,
              branchName: branch?.nameEn ?? null,
            },
          },
          corporateTax: { schedule, audit },
        };
      }

      return reportsApi.run<ReportEnvelope>(companyId, reportKey(tab), reportQuery, accountFilter);
    }

    void fetchReport()
      .then((result) => {
        if (!cancelled) setReportRequest({ key: reportRequestKey, status: 'loaded', result });
      })
      .catch((caught) => {
        if (!cancelled) {
          setReportRequest({
            key: reportRequestKey,
            status: 'error',
            message: apiErrorMessage(caught),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accountFilter, catalog, companyId, entityProfile, reportQuery, reportRequestKey, tab]);

  const reloadReport = () => setReloadCount((count) => count + 1);
  const hasExportPermission = auth.hasCompanyPermission('EXPORT_DATA');
  const canExport = report?.canExport === true && hasExportPermission;
  const printOpen = report !== null && report === printReport && canExport;
  const corporateTax = reportResult?.corporateTax;
  const auditPackFiscalYear = catalog?.fiscalYears.find((year) => {
    const start = report?.scope.from;
    const end = report?.scope.to;
    return start && end && year.startDate <= start && end <= year.endDate;
  });

  const failedChecks = report?.checks.filter((check) => check.blocksExport && !check.passed) ?? [];

  const reportExportQuery = (current: ReportEnvelope): ReportQuery => {
    const query: ReportQuery = {};
    if (current.scope.branchScope === 'UNASSIGNED') query.branchId = 'UNASSIGNED';
    else if (current.scope.branchId) query.branchId = current.scope.branchId;
    if (current.scope.periodId) query.periodId = current.scope.periodId;
    else if (current.scope.from && current.scope.to) {
      query.from = current.scope.from;
      query.to = current.scope.to;
    }
    if (current.scope.asOf) query.asOf = current.scope.asOf;
    if (current.scope.comparativeFrom && current.scope.comparativeTo) {
      query.comparativeFrom = current.scope.comparativeFrom;
      query.comparativeTo = current.scope.comparativeTo;
    }
    if (current.scope.comparativeAsOf) query.comparativeAsOf = current.scope.comparativeAsOf;
    if (tab === 'GENERAL_LEDGER') query.accountId = (current as GeneralLedgerReport).accountId;
    return query;
  };

  const download = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = async () => {
    if (!report || !canExport) return;
    try {
      const response = await reportsApi.exportCsv(companyId, reportKey(tab), reportExportQuery(report));
      download(new Blob([response.text], { type: 'text/csv;charset=utf-8' }), response.filename ?? `${tab.toLowerCase()}.csv`);
      setFeedback({ key: reportRequestKey, tone: 'info', message: L('CSV exported.', 'সিএসভি রপ্তানি হয়েছে।') });
    } catch (caught) {
      setFeedback({ key: reportRequestKey, tone: 'error', message: apiErrorMessage(caught) });
    }
  };

  const exportXlsx = async () => {
    if (!report || !canExport) return;
    try {
      // Audit-gate first: the server re-runs the report and refuses if a blocking check fails.
      await reportsApi.auditExport(companyId, {
        reportKey: reportKey(tab),
        format: 'XLSX',
        periodId: report.scope.periodId ?? undefined,
        from: report.scope.from ?? undefined,
        to: report.scope.to ?? undefined,
        asOf: report.scope.asOf ?? undefined,
        comparativeFrom: report.scope.comparativeFrom ?? undefined,
        comparativeTo: report.scope.comparativeTo ?? undefined,
        comparativeAsOf: report.scope.comparativeAsOf ?? undefined,
        branchId:
          report.scope.branchScope === 'UNASSIGNED'
            ? 'UNASSIGNED'
            : report.scope.branchId ?? undefined,
        accountId: tab === 'GENERAL_LEDGER' ? (report as GeneralLedgerReport).accountId : undefined,
        rowCount: 0,
      });
      const response = await reportsApi.exportCsv(companyId, reportKey(tab), reportExportQuery(report));
      const base = (response.filename ?? `${tab.toLowerCase()}.csv`).replace(/\.csv$/i, '');
      const { downloadSpreadsheetFromCsv } = await import('../../core/import-export/xlsxEngine');
      downloadSpreadsheetFromCsv(`${base}.xlsx`, response.text);
      setFeedback({ key: reportRequestKey, tone: 'info', message: L('XLSX exported and recorded in the audit log.', 'এক্সএলএসএক্স রপ্তানি অডিট লগে নথিভুক্ত হয়েছে।') });
    } catch (caught) {
      setFeedback({ key: reportRequestKey, tone: 'error', message: apiErrorMessage(caught) });
    }
  };

  const openPrint = () => {
    if (report && canExport) setPrintReport(report);
  };

  const auditPrint = async (format: 'PRINT' | 'PDF'): Promise<boolean> => {
    if (!report || !printOpen) return false;
    if (tab === 'CORPORATE_TAX') return true;
    try {
      await reportsApi.auditExport(companyId, {
        reportKey: reportKey(tab),
        format,
        periodId: report.scope.periodId ?? undefined,
        from: report.scope.from ?? undefined,
        to: report.scope.to ?? undefined,
        asOf: report.scope.asOf ?? undefined,
        comparativeFrom: report.scope.comparativeFrom ?? undefined,
        comparativeTo: report.scope.comparativeTo ?? undefined,
        comparativeAsOf: report.scope.comparativeAsOf ?? undefined,
        branchId:
          report.scope.branchScope === 'UNASSIGNED'
            ? 'UNASSIGNED'
            : report.scope.branchId ?? undefined,
        accountId: tab === 'GENERAL_LEDGER' ? (report as GeneralLedgerReport).accountId : undefined,
      });
      return true;
    } catch (caught) {
      setFeedback({ key: reportRequestKey, tone: 'error', message: apiErrorMessage(caught) });
      return false;
    }
  };

  if (!auth.activeCompany) {
    return <Notice message={L('Select an active company to use reports.', 'রিপোর্ট ব্যবহার করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।')} tone="warning" />;
  }

  if (auth.demoMode) {
    return (
      <div className="space-y-5">
        <header className="ql-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span className="ql-terra-eyebrow">
              {L('Financial & Statutory Reporting', 'আর্থিক ও সংবিধিবদ্ধ প্রতিবেদন')}
            </span>
          </div>
          <h1 className="mt-1.5 text-[27px] font-semibold leading-tight tracking-[-0.03em] text-ql-ink">
            {L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="ql-badge ql-badge-warn inline-flex">{L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}</span>
            <span className="ql-badge ql-badge-neutral inline-flex">{L('Preview Workspace', 'নমুনা কর্মক্ষেত্র')}</span>
          </div>
        </header>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {REPORT_SUITES.map((suite) => {
            const Icon = suite.icon;
            return (
              <div key={suite.key} className="ql-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand">
                    <Icon size={15} />
                  </span>
                  <span className="rounded-full bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-medium text-ql-ink-muted">
                    {TABS.filter((entry) => entry.suite === suite.key).length} {L('views', 'টি ভিউ')}
                  </span>
                </div>
                <p className="mt-3 text-[14px] font-semibold tracking-[-0.02em] text-ql-ink">
                  {L(suite.en, suite.bn)}
                </p>
              </div>
            );
          })}
        </div>
        <Notice
          message={L(
            'Sample preview mode is active. Sign in to your company workspace to generate live financial statements, Mushak 9.1 VAT returns, Section 177 withholding schedules, Quarterly AIT summaries, and CFO ratio analytics.',
            'নমুনা প্রিভিউ মোড চালু রয়েছে। সরাসরি আর্থিক বিবরণী, মূসক ৯.১ ভ্যাট রিটার্ন, ধারা ১৭৭ উৎসে কর তালিকা, ত্রৈমাসিক এআইটি সারসংক্ষেপ এবং সিএফও অনুপাত বিশ্লেষণ দেখতে আপনার কোম্পানি ওয়ার্কস্পেসে সাইন ইন করুন।',
          )}
          tone="info"
        />
      </div>
    );
  }

  if (loadingCatalog || (catalog && catalog.company.id !== companyId && !error)) {
    return (
      <div className="space-y-4">
        <header className="ql-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span className="ql-terra-eyebrow">
              {L('Financial & Statutory Reporting', 'আর্থিক ও সংবিধিবদ্ধ প্রতিবেদন')}
            </span>
          </div>
          <h1 className="mt-1.5 text-[27px] font-semibold leading-tight tracking-[-0.03em] text-ql-ink">
            {L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
          </h1>
          <p className="mt-2 max-w-4xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Prepared from posted journals and posted documents. Management accounts — unaudited; statutory return workbenches compile ready-to-review filing schedules.',
              'পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে প্রস্তুত। ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়; সংবিধিবদ্ধ রিটার্ন ওয়ার্কবেঞ্চে পর্যালোচনার উপযোগী তালিকা সংকলিত হয়।',
            )}
          </p>
          <span className="ql-badge ql-badge-warn mt-3 inline-flex">{L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}</span>
        </header>
        <div
          className="ql-card p-4 sm:p-6 space-y-3"
          aria-busy="true"
          aria-label={L('Loading report definitions and periods…', 'রিপোর্ট সংজ্ঞা ও সময়কাল লোড হচ্ছে…')}
        >
          <div className="ql-skeleton h-5 w-48" />
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
          </div>
        </div>
      </div>
    );
  }

  if (error || catalog?.company.id !== companyId) {
    return <ErrorBanner message={error ?? L('The report catalog could not be loaded.', 'রিপোর্ট ক্যাটালগ লোড করা যায়নি।')} />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Financial & Statutory Reporting', 'আর্থিক ও সংবিধিবদ্ধ প্রতিবেদন')}
        title={L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
        description={L(
          'Prepared from posted journals and posted documents for the selected company, branch and period. Management accounts — unaudited; statutory return workbenches compile ready-to-review schedules.',
          'নির্বাচিত কোম্পানি, শাখা ও সময়কালের পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে প্রস্তুত। ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়; সংবিধিবদ্ধ রিটার্ন ওয়ার্কবেঞ্চে পর্যালোচনার উপযোগী তালিকা সংকলিত হয়।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-warning">{L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}</span>
            <span className="ql-badge ql-badge-brand">{catalog.company.legalName}</span>
            {selectedPeriod ? (
              <span className="ql-badge ql-badge-neutral ql-num">{selectedPeriod.code}</span>
            ) : null}
          </>
        }
      />

      <nav className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label={L('Report suites', 'রিপোর্ট বিভাগসমূহ')}>
        {availableSuites.map((suite) => {
          const Icon = suite.icon;
          const active = activeSuite === suite.key;
          return (
            <button
              key={suite.key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                const firstTab = availableTabs.find((entry) => entry.suite === suite.key);
                if (!active && firstTab) {
                  setTab(firstTab.key);
                  setPage(1);
                }
              }}
              className={`ql-card flex min-h-11 items-center gap-2 px-3 py-2 text-left text-[13px] font-semibold ${
                active ? 'border-ql-brand bg-ql-brand-soft/35 text-ql-brand' : 'text-ql-ink hover:border-ql-border-strong'
              }`}
            >
              <Icon aria-hidden="true" size={16} className="shrink-0" />
              {L(suite.en, suite.bn)}
            </button>
          );
        })}
      </nav>

      <div className="ql-card flex flex-wrap items-center gap-1.5 bg-ql-surface-muted/45 p-2.5" role="group" aria-label={L('Reports in this suite', 'এই বিভাগের রিপোর্টসমূহ')}>
        {suiteTabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => {
                if (!active) {
                  setTab(entry.key);
                  setPage(1);
                }
              }}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                active
                  ? 'bg-ql-brand text-ql-brand-ink shadow-sm'
                  : 'text-ql-ink-muted hover:bg-ql-surface hover:text-ql-ink'
              }`}
              aria-pressed={active}
            >
              <Icon aria-hidden="true" size={14} />
              {L(entry.en, entry.bn)}
            </button>
          );
        })}
      </div>

      {tab !== 'SECTION_177_RETURN' ? (
        <section className="ql-card p-4 sm:p-6">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Branch scope', 'শাখার পরিসর')}
              <select
                value={branchScopeUnsupported ? '' : branchId}
                disabled={branchScopeUnsupported}
                aria-describedby={branchScopeUnsupported ? 'report-branch-scope-note' : undefined}
                onChange={(event) => { setBranchId(event.target.value); setPage(1); }}
                className="ql-select mt-1 min-h-11 w-full text-[13px] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="">{L('All branches', 'সব শাখা')}</option>
                <option value="UNASSIGNED">{L('Unassigned journals/documents', 'অনির্ধারিত জার্নাল/ডকুমেন্ট')}</option>
                {catalog.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.code} — {branch.nameEn}</option>
                ))}
              </select>
              {branchScopeUnsupported ? (
                <span id="report-branch-scope-note" className="mt-1 block text-[12px] font-normal text-ql-ink-muted">
                  {L(
                    'Company-wide consolidated return — branch filtering disabled.',
                    'কোম্পানি-ব্যাপী একীভূত রিটার্ন — শাখা ফিল্টারিং নিষ্ক্রিয়।',
                  )}
                </span>
              ) : null}
            </label>
            {tab !== 'QUARTERLY_TAX_RETURN' ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Accounting period', 'হিসাবকাল')}
                <select value={periodId} onChange={(event) => selectPeriod(event.target.value)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
                  {catalog.periods.map((period) => (
                    <option key={period.id} value={period.id}>{period.code} — {humanizeEnumLabel(period.status, locale)}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {AS_OF_TABS.has(tab) ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('As-of date', 'তারিখ অনুযায়ী')}
                <input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} className={`${INPUT_CLASS} mt-1`} />
              </label>
            ) : tab !== 'QUARTERLY_TAX_RETURN' ? (
              <>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Range preset', 'পরিসরের ধরন')}
                  <select value={preset} onChange={(event) => selectPreset(event.target.value as Preset)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
                    {(['MONTH', 'QUARTER', 'YTD', 'YEAR', 'CUSTOM'] as Preset[]).map((entry) => (
                      <option key={entry} value={entry}>{presetLabel(entry, locale)}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('From', 'থেকে')}
                  <input type="date" value={from} onChange={(event) => selectCustomRange(event.target.value, to)} className={`${INPUT_CLASS} mt-1`} />
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('To', 'পর্যন্ত')}
                  <input type="date" value={to} onChange={(event) => selectCustomRange(from, event.target.value)} className={`${INPUT_CLASS} mt-1`} />
                </label>
              </>
            ) : null}
            {COMPARATIVE_TABS.has(tab) ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Comparative', 'তুলনামূলক')}
                <select value={comparativePeriodId} onChange={(event) => setComparativePeriodId(event.target.value)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
                  <option value="">{L('Default comparative', 'ডিফল্ট তুলনামূলক সময়কাল')}</option>
                  {catalog.periods.map((period) => (
                    <option key={period.id} value={period.id}>{period.code}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {tab === 'GENERAL_LEDGER' ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Account', 'হিসাব')}
                <select value={glAccountId} onChange={(event) => setGlAccountId(event.target.value)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.code} — {account.nameEn}</option>
                  ))}
                </select>
              </label>
            ) : null}
            {tab === 'CORPORATE_TAX' ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted" data-testid="corporate-tax-workbench-controls">
                {L('Entity tax profile', 'করদাতা প্রতিষ্ঠানের শ্রেণি')}
                <select
                  value={taxEntityProfile}
                  onChange={(event) => setTaxEntityProfile(event.target.value as CorporateTaxEntityProfile)}
                  className="ql-select mt-1 min-h-11 w-full text-[13px]"
                  data-testid="corporate-tax-entity-profile"
                >
                  <option value="NON_PUBLIC_COMPANY">{L('Non-listed private company', 'অতালিকাভুক্ত প্রাইভেট কোম্পানি')}</option>
                  <option value="PUBLIC_LISTED">{L('Publicly traded listed company', 'পুঁজিবাজারে তালিকাভুক্ত কোম্পানি')}</option>
                  <option value="RMG_EXPORT">{L('Ready-made garments export sector', 'তৈরি পোশাক রপ্তানি খাত')}</option>
                </select>
              </label>
            ) : null}
          </div>

          {!WORKBENCH_TABS.has(tab) ? (
            <div className="mt-3">
              <button type="button" onClick={reloadReport} disabled={!canLoadReport || loadingReport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                <RefreshCw size={14} className={loadingReport ? 'animate-spin' : ''} /> {L('Refresh report', 'রিপোর্ট রিফ্রেশ')}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {reportError ? <ErrorBanner message={reportError} /> : null}
      {reportFeedback?.tone === 'error' ? <ErrorBanner message={reportFeedback.message} /> : null}
      {reportFeedback?.tone === 'info' ? <Notice message={reportFeedback.message} tone="info" /> : null}
      {loadingReport ? (
        <div
          className="ql-card p-4 sm:p-6 space-y-3"
          aria-busy="true"
          aria-label={L('Loading the report from posted journals…', 'পোস্টকৃত জার্নাল থেকে রিপোর্ট লোড হচ্ছে…')}
        >
          <div className="ql-skeleton h-5 w-56" />
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
          </div>
          <div className="ql-skeleton h-40 w-full" />
        </div>
      ) : null}

      {tab === 'SECTION_177_RETURN' ? (
        <Suspense fallback={<ReportPanelLoading locale={locale} />}>
          <WithholdingReturnPage key={companyId} />
        </Suspense>
      ) : tab === 'QUARTERLY_TAX_RETURN' ? (
        <QuarterlyTaxReturnWorkbench
          companyId={companyId}
          companyName={catalog.company.legalName}
          branchId={branchId}
          fiscalYears={catalog.fiscalYears}
          locale={locale}
          money={money}
        />
      ) : tab === 'CFO_ANALYTICS' ? (
        <CfoAnalyticsOverview
          key={JSON.stringify([companyId, branchId, periodId, preset, from, to, asOf])}
          companyId={companyId}
          companyName={catalog.company.legalName}
          branchId={branchId}
          periodId={preset === 'MONTH' ? periodId : ''}
          from={from}
          to={to}
          asOf={asOf}
          periodLabel={preset === 'MONTH' ? (selectedPeriod?.code ?? '') : `${from} – ${to}`}
          periodStart={from}
          periodEnd={to}
          locale={locale}
          money={money}
          onOpenCorporateTax={() => {
            setTab('CORPORATE_TAX');
            setPage(1);
          }}
        />
      ) : report ? (
        <section className="ql-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ql-border pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <TemplateBadge template={report.template} locale={locale} />
                {!corporateTax ? (
                  <span className={`ql-badge ${report.canExport ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                    {report.canExport ? <ShieldCheck size={12} /> : <TriangleAlert size={12} />}
                    {report.canExport ? L('Export checks passed', 'রপ্তানি পরীক্ষা উত্তীর্ণ') : L('Export blocked', 'রপ্তানি বন্ধ')}
                  </span>
                ) : null}
              </div>
              <h2 className="mt-2 text-[21px] font-semibold tracking-[-0.025em] text-ql-ink">
                {localized(locale, report.titleEn, report.titleBn)}
              </h2>
              <p className="mt-1 text-[12.5px] text-ql-ink-muted">
                {report.scope.companyName}
                {report.scope.branchName ? ` · ${report.scope.branchName}` : report.scope.branchScope === 'UNASSIGNED' ? ` · ${L('Unassigned', 'অনির্ধারিত')}` : ` · ${L('All branches', 'সব শাখা')}`}
                {' · '}{localized(locale, report.scope.labelEn, report.scope.labelBn)}
                {report.scope.comparativeLabelEn ? ` · ${L('Comparative', 'তুলনামূলক')}: ${localized(locale, report.scope.comparativeLabelEn, report.scope.comparativeLabelBn ?? report.scope.comparativeLabelEn)}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {tab !== 'CORPORATE_TAX' && hasExportPermission ? (
                <>
                  <button type="button" onClick={() => void exportCsv()} disabled={!canExport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                    <FileText size={14} /> {L('CSV', 'সিএসভি')}
                  </button>
                  <button type="button" onClick={() => void exportXlsx()} disabled={!canExport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                    <FileSpreadsheet size={14} /> {L('XLSX', 'এক্সএলএসএক্স')}
                  </button>
                </>
              ) : null}
              {hasExportPermission ? (
                <button type="button" onClick={openPrint} disabled={!canExport} className="ql-btn ql-btn-primary min-h-11 text-[13px]" data-testid={corporateTax ? 'print-ita-2023-working-paper-btn' : undefined}>
                  <Printer size={14} /> {tab === 'CORPORATE_TAX'
                    ? L('Print ITA working paper', 'আয়কর ওয়ার্কিং পেপার প্রিন্ট')
                    : L('Print / PDF', 'প্রিন্ট / পিডিএফ')}
                </button>
              ) : null}
            </div>
          </div>

          {!report.canExport ? (
            <div role="alert" className="mt-3 rounded-xl border border-ql-danger/35 bg-ql-danger-soft p-3 text-[12px] text-ql-ink">
              <p className="flex items-start gap-1.5 font-semibold">
                <TriangleAlert size={13} className="mt-0.5 shrink-0 text-ql-danger" />
                {L('Export is blocked until every blocking control check passes.', 'প্রতিটি বাধ্যতামূলক নিয়ন্ত্রণ পরীক্ষা উত্তীর্ণ না হওয়া পর্যন্ত রপ্তানি বন্ধ থাকে।')}
              </p>
              <ul className="mt-1 list-disc pl-5">
                {failedChecks.map((check) => (
                  <li key={check.key}>{localized(locale, check.labelEn, check.labelBn)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-4">
            <CheckList checks={report.checks} locale={locale} money={money} />
          </div>

          <div className="mt-5">
            <Suspense fallback={<ReportPanelLoading locale={locale} />}>
              {corporateTax ? (
                <CorporateTaxItaPanel
                  schedule={corporateTax.schedule}
                  audit={corporateTax.audit}
                  locale={locale}
                  money={money}
                />
              ) : activeSuite === 'VAT' ? (
                <VatMushakRegistersPanel
                  report={report}
                  locale={locale}
                  money={money}
                  page={page}
                  onPage={setPage}
                  companyId={companyId}
                  fiscalYearId={report.scope.periodId ? selectedFiscalYear?.id : auditPackFiscalYear?.id}
                />
              ) : (
                <ReportBody
                  tab={tab}
                  report={report}
                  locale={locale}
                  money={money}
                  page={page}
                  onPage={setPage}
                  accounts={accounts}
                  onDrillAccount={(accountId) => {
                    setGlAccountId(accountId);
                    setTab('GENERAL_LEDGER');
                    setPage(1);
                  }}
                  onOpenJournal={(journalId) => setEvidenceJournalId(journalId)}
                  onDrillDown={(target) => setDrillDownTarget(target)}
                />
              )}
            </Suspense>
          </div>

          <p className="mt-5 border-t border-ql-border pt-3 text-[12px] leading-relaxed text-ql-ink-muted">
            {report.template.labelEn === 'Management accounts — unaudited'
              ? L('Management accounts — unaudited. Prepared for internal financial oversight and professional tax review.', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়। অভ্যন্তরীণ আর্থিক তদারকি ও পেশাদার কর পর্যালোচনার জন্য প্রস্তুত।')
              : L(report.template.labelEn, report.template.labelBn)}
            {' '}{L('Template', 'টেমপ্লেট')}: {report.template.version}
            {!corporateTax ? <> · {L('Generated', 'তৈরি')}: {new Date(report.generatedAt).toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-GB')}</> : null}
          </p>
        </section>
      ) : null}

      {printOpen && printReport ? (
        <Suspense fallback={<ReportPanelLoading locale={locale} />}>
          <ReportPrintModal
            open={printOpen}
            report={printReport}
            reportKey={reportKey(tab)}
            locale={locale}
            numeral={numeralScript}
            money={money}
            canExportFull={canExport && tab !== 'CORPORATE_TAX'}
            onExportCsv={() => void exportCsv()}
            onExportXlsx={() => void exportXlsx()}
            onClose={() => setPrintReport(null)}
            onPrint={auditPrint}
          />
        </Suspense>
      ) : null}

      <JournalEvidenceModal
        companyId={companyId}
        journalId={evidenceJournalId}
        locale={locale}
        money={money}
        onClose={() => setEvidenceJournalId(null)}
      />

      {drillDownTarget ? (
        <StatementDrillDownDrawer
          companyId={companyId}
          target={drillDownTarget}
          period={{
            from: from || (periodId ? (selectedPeriod?.startDate ?? '2026-01-01') : '2026-01-01'),
            to: to || (periodId ? (selectedPeriod?.endDate ?? '2026-12-31') : '2026-12-31'),
          }}
          onClose={() => setDrillDownTarget(null)}
        />
      ) : null}
    </div>
  );
}

function ReportPanelLoading({ locale }: { locale: 'en-BD' | 'bn-BD' }) {
  return (
    <div className="ql-card p-4 text-[13px] text-ql-ink-muted" role="status">
      {localized(locale, 'Loading report view…', 'রিপোর্ট ভিউ লোড হচ্ছে…')}
    </div>
  );
}

function ReportBody({
  tab,
  report,
  locale,
  money,
  page,
  onPage,
  accounts,
  onDrillAccount,
  onOpenJournal,
  onDrillDown,
}: {
  tab: TabKey;
  report: ReportEnvelope;
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  page: number;
  onPage: (page: number) => void;
  accounts: SetupAccount[];
  onDrillAccount: (accountId: string) => void;
  onOpenJournal: (journalId: string) => void;
  onDrillDown?: (target: { noteRef?: string; accountCode?: string; accountId?: string; title?: string }) => void;
}) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  if (tab === 'PROFIT_AND_LOSS' || tab === 'BALANCE_SHEET' || tab === 'CASH_FLOW') {
    const statement = report as ProfitAndLossReport | BalanceSheetReport | CashFlowReport;
    return (
      <div className="space-y-4">
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {statementTotals(tab, statement, locale).map((entry) => (
            <div key={entry.labelEn} className="ql-card p-4">
              <dt className="text-[12px] font-medium text-ql-ink-muted">{L(entry.labelEn, entry.labelBn)}</dt>
              <dd className="ql-num mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-ql-ink">{money(BigInt(entry.value))}</dd>
            </div>
          ))}
        </dl>
        {statement.sections.map((section) => (
          <SectionTable
            key={section.key}
            section={section}
            locale={locale}
            money={money}
            currentLabel={L('Current', 'চলতি')}
            comparativeLabel={L('Comparative', 'তুলনামূলক')}
            onDrillAccount={onDrillAccount}
            onDrillDown={onDrillDown}
          />
        ))}
        {tab === 'CASH_FLOW' ? (
          <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
            {L('Opening cash', 'প্রারম্ভিক নগদ')}: <span className="ql-num">{money(BigInt((statement as CashFlowReport).openingCashPoisha))}</span> ·{' '}
            {L('Net change', 'নিট পরিবর্তন')}: <span className="ql-num">{money(BigInt((statement as CashFlowReport).netChangePoisha))}</span> ·{' '}
            {L('Closing cash', 'সমাপনী নগদ')}: <span className="ql-num">{money(BigInt((statement as CashFlowReport).closingCashPoisha))}</span>
            <span className="ml-2 text-ql-ink-muted">{L('Cash accounts', 'নগদ হিসাব')}: {(statement as CashFlowReport).cashAccountCodes.join(', ') || L('none configured', 'কনফিগার করা নেই')}</span>
          </div>
        ) : null}
      </div>
    );
  }

  if (tab === 'CHANGES_IN_EQUITY') {
    const equity = report as ChangesInEquityReport;
    return (
      <div className="space-y-3">
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[900px] text-[12px]">
            <caption className="sr-only">{L('Statement of changes in equity', 'ইকুইটির পরিবর্তনের বিবরণী')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Movement', 'চলাচল')}</th>
                <th scope="col" className="text-right">{L('Share capital', 'শেয়ার মূলধন')}</th>
                <th scope="col" className="text-right">{L('Retained earnings', 'সঞ্চিত মুনাফা')}</th>
                <th scope="col" className="text-right">{L('Reserves', 'সঞ্চিতি')}</th>
                <th scope="col" className="text-right">{L('Total', 'মোট')}</th>
                <th scope="col" className="text-right">{L('Comparative', 'তুলনামূলক')}</th>
              </tr>
            </thead>
            <tbody>
              {equity.rows.map((row) => (
                <tr key={row.key} className={row.kind === 'CLOSING' ? 'font-semibold' : ''}>
                  <td>{L(row.labelEn, row.labelBn)}</td>
                  <td className="text-right"><ReportAmount value={row.shareCapitalPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.retainedEarningsPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.reservesPoisha} money={money} /></td>
                  <td className="text-right font-semibold"><ReportAmount value={row.totalPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.comparativeTotalPoisha} money={money} muted /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {equity.rows.map((row) => (
            <div key={row.key} className={`ql-card p-3 text-[12px] space-y-1.5 ${row.kind === 'CLOSING' ? 'border-ql-brand font-semibold' : ''}`}>
              <p className="font-semibold text-ql-ink">{L(row.labelEn, row.labelBn)}</p>
              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[12px]">
                <div><span className="text-ql-ink-muted">{L('Share Cap:', 'মূলধন:')} </span><span className="ql-num"><ReportAmount value={row.shareCapitalPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Retained:', 'মুনাফা:')} </span><span className="ql-num"><ReportAmount value={row.retainedEarningsPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Reserves:', 'সঞ্চিতি:')} </span><span className="ql-num"><ReportAmount value={row.reservesPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Total:', 'মোট:')} </span><span className="ql-num font-bold"><ReportAmount value={row.totalPoisha} money={money} /></span></div>
              </div>
            </div>
          ))}
        </div>
        <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x xl:grid-cols-4 xl:divide-y-0">
          {[
            [L('Opening equity', 'প্রারম্ভিক ইকুইটি'), equity.openingEquityPoisha],
            [L('Profit for period', 'সময়কালের মুনাফা'), equity.profitForPeriodPoisha],
            [L('Owner/other movements', 'মালিক/অন্যান্য চলাচল'), equity.ownerMovementsPoisha],
            [L('Closing equity', 'সমাপনী ইকুইটি'), equity.closingEquityPoisha],
          ].map(([label, value]) => (
            <div key={label} className="p-3.5">
              <dt className="text-[12px] text-ql-ink-muted">{label}</dt>
              <dd className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">{money(BigInt(value))}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }

  if (tab === 'TRIAL_BALANCE') {
    const trial = report as TrialBalanceReport;
    const diffPoisha =
      trial.trialBalance.totals.differencePoisha ??
      String(
        BigInt(trial.trialBalance.totals.closingDebitPoisha || '0') -
          BigInt(trial.trialBalance.totals.closingCreditPoisha || '0'),
      );
    const verification = formatTrialBalanceVerification({
      generatedAt: trial.generatedAt,
      differencePoisha: diffPoisha,
      balanced: trial.trialBalance.balanced,
      locale,
      money,
    });
    return (
      <div className="space-y-3">
        {verification ? (
          <div className="rounded-ql border border-ql-border bg-ql-surface-muted/60 p-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`ql-badge ${verification.balanced ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                {verification.balanced
                  ? L('Debits equal credits', 'ডেবিট ও ক্রেডিট সমান')
                  : L('Out of balance', 'অসামঞ্জস্য')}
              </span>
              <span className="ql-badge ql-badge-neutral">
                {localized(locale, trial.scope.labelEn, trial.scope.labelBn)}
              </span>
            </div>
            <p className="ql-num text-[13px] font-medium text-ql-ink">{verification.sentence}</p>
            <p className="text-[12px] text-ql-ink-muted">
              {L(
                'Scoped to this trial balance period and branch filter. Close readiness is verified separately in Close & controls.',
                'এই রেওয়ামিলের হিসাবকাল ও শাখা ফিল্টারের মধ্যে সীমাবদ্ধ। সমাপনী প্রস্তুতি আলাদাভাবে সমাপনী ও নিয়ন্ত্রণ অংশে যাচাই করা হয়।',
              )}
            </p>
          </div>
        ) : null}
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[1000px] text-[12px]">
            <caption className="sr-only">{L('Trial balance by account', 'হিসাব অনুযায়ী রেওয়ামিল')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Code', 'কোড')}</th>
                <th scope="col" className="text-left">{L('Account', 'হিসাব')}</th>
                <th scope="col" className="text-right">{L('Opening Dr', 'উদ্বোধনী ডেবিট')}</th>
                <th scope="col" className="text-right">{L('Opening Cr', 'উদ্বোধনী ক্রেডিট')}</th>
                <th scope="col" className="text-right">{L('Period Dr', 'মেয়াদ ডেবিট')}</th>
                <th scope="col" className="text-right">{L('Period Cr', 'মেয়াদ ক্রেডিট')}</th>
                <th scope="col" className="text-right">{L('Closing Dr', 'সমাপনী ডেবিট')}</th>
                <th scope="col" className="text-right">{L('Closing Cr', 'সমাপনী ক্রেডিট')}</th>
              </tr>
            </thead>
            <tbody>
              {trial.trialBalance.rows.map((row) => (
                <tr key={row.accountId} className="transition-colors hover:bg-ql-brand-soft/25">
                  <td className="ql-num text-ql-ink-muted">{row.accountCode}</td>
                  <td>
                    <button type="button" onClick={() => onDrillAccount(row.accountId)} className="text-left font-medium text-ql-ink hover:text-ql-brand hover:underline">
                      {localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}
                    </button>
                  </td>
                  <td className="text-right"><ReportAmount value={row.openingDebitPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.openingCreditPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.periodDebitPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.periodCreditPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.closingDebitPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.closingCreditPoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ql-border border-b-[3px] border-double bg-ql-surface-muted/45 font-semibold">
                <td colSpan={2} className={`text-right text-[12px] text-ql-ink-muted ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.04em]'}`}>{L('Totals', 'মোট')}</td>
                <td className="text-right ql-num">{money(BigInt(trial.trialBalance.totals.openingDebitPoisha))}</td>
                <td className="text-right ql-num">{money(BigInt(trial.trialBalance.totals.openingCreditPoisha))}</td>
                <td className="text-right ql-num">{money(BigInt(trial.trialBalance.totals.periodDebitPoisha))}</td>
                <td className="text-right ql-num">{money(BigInt(trial.trialBalance.totals.periodCreditPoisha))}</td>
                <td className="text-right ql-num">{money(BigInt(trial.trialBalance.totals.closingDebitPoisha))}</td>
                <td className="text-right ql-num">{money(BigInt(trial.trialBalance.totals.closingCreditPoisha))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {trial.trialBalance.rows.map((row) => (
            <div key={row.accountId} className="ql-card p-3 text-[12px] space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <span className="ql-num text-ql-ink-muted font-semibold">{row.accountCode}</span>
                <button type="button" onClick={() => onDrillAccount(row.accountId)} className="text-left font-medium text-ql-ink hover:text-ql-brand hover:underline flex-1">
                  {localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[12px] pt-1 border-t border-ql-border">
                <div><span className="text-ql-ink-muted">{L('Op Dr:', 'উদ্বো ডে:')} </span><span className="ql-num"><ReportAmount value={row.openingDebitPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Op Cr:', 'উদ্বো ক্রে:')} </span><span className="ql-num"><ReportAmount value={row.openingCreditPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Period Dr:', 'মেয়াদ ডে:')} </span><span className="ql-num"><ReportAmount value={row.periodDebitPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Period Cr:', 'মেয়াদ ক্রে:')} </span><span className="ql-num"><ReportAmount value={row.periodCreditPoisha} money={money} /></span></div>
                <div className="font-semibold"><span className="text-ql-ink-muted">{L('Close Dr:', 'সমাপনী ডে:')} </span><span className="ql-num"><ReportAmount value={row.closingDebitPoisha} money={money} /></span></div>
                <div className="font-semibold"><span className="text-ql-ink-muted">{L('Close Cr:', 'সমাপনী ক্রে:')} </span><span className="ql-num"><ReportAmount value={row.closingCreditPoisha} money={money} /></span></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'GENERAL_LEDGER') {
    const ledger = report as GeneralLedgerReport;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
          <span><span className="ql-num font-semibold">{ledger.accountCode}</span> — {localized(locale, ledger.accountNameEn, ledger.accountNameBn ?? ledger.accountNameEn)}</span>
          <span className="ql-num">{L('Opening', 'উদ্বোধনী')}: {money(BigInt(ledger.openingNetPoisha))} · {L('Closing', 'সমাপনী')}: {money(BigInt(ledger.closingNetPoisha))}</span>
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[900px] text-[12px]">
            <caption className="sr-only">{L('General ledger detail', 'সাধারণ খাতা বিবরণ')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Date', 'তারিখ')}</th>
                <th scope="col" className="text-left">{L('Journal', 'জার্নাল')}</th>
                <th scope="col" className="text-left">{L('Narration', 'বিবরণ')}</th>
                <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                <th scope="col" className="text-right">{L('Running', 'চলমান')}</th>
              </tr>
            </thead>
            <tbody>
              {ledger.lines.length === 0 ? (
                <tr><td colSpan={6} className="text-center text-ql-ink-muted">{L('No posted lines in this range.', 'এই পরিসরে কোনো পোস্টকৃত লাইন নেই।')}</td></tr>
              ) : ledger.lines.map((line) => (
                <tr key={`${line.journalId}-${line.lineNo}`}>
                  <td className="ql-num">{formatLedgerDate(line.postingDate, locale)}</td>
                  <td>
                    <button type="button" onClick={() => onOpenJournal(line.journalId)} className="ql-num font-medium text-ql-brand hover:underline">
                      {line.journalNumber ?? line.journalId.slice(0, 8)}
                    </button>
                    {line.reversalJournalNumber ? <span className="ml-1 ql-num text-[12px] text-ql-danger">→ {line.reversalJournalNumber}</span> : null}
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">{humanizeEnumLabel(line.status, locale)} · {humanizeEnumLabel(line.sourceModule, locale)}</p>
                  </td>
                  <td>{line.narration}</td>
                  <td className="text-right"><ReportAmount value={line.debitPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={line.creditPoisha} money={money} /></td>
                  <td className="text-right ql-num">{money(BigInt(line.runningNetPoisha))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {ledger.lines.length === 0 ? (
            <div className="ql-card p-3 text-center text-ql-ink-muted text-[12px]">{L('No posted lines in this range.', 'এই পরিসরে কোনো পোস্টকৃত লাইন নেই।')}</div>
          ) : ledger.lines.map((line) => (
            <div key={`${line.journalId}-${line.lineNo}`} className="ql-card p-3 text-[12px] space-y-1.5">
              <div className="flex items-center justify-between border-b border-ql-border pb-1">
                <span className="ql-num text-[12px] text-ql-ink-muted">{formatLedgerDate(line.postingDate, locale)}</span>
                <button type="button" onClick={() => onOpenJournal(line.journalId)} className="ql-num text-ql-brand hover:underline text-[12px]">
                  #{line.journalNumber ?? line.journalId.slice(0, 8)}
                </button>
              </div>
              <p className="text-ql-ink">{line.narration}</p>
              <div className="grid grid-cols-3 gap-1 pt-1 text-[12px]">
                <div><span className="text-ql-ink-muted">{L('Dr:', 'ডে:')} </span><span className="ql-num"><ReportAmount value={line.debitPoisha} money={money} /></span></div>
                <div><span className="text-ql-ink-muted">{L('Cr:', 'ক্রে:')} </span><span className="ql-num"><ReportAmount value={line.creditPoisha} money={money} /></span></div>
                <div className="text-right font-semibold"><span className="text-ql-ink-muted">{L('Run:', 'চলমান:')} </span><span className="ql-num">{money(BigInt(line.runningNetPoisha))}</span></div>
              </div>
            </div>
          ))}
        </div>
        <p className="text-[12px] text-ql-ink-muted">{L('Open the journal from the ledger workspace to see its audit trail and source document.', 'অডিট ট্রেইল ও উৎস ডকুমেন্ট দেখতে লেজার ওয়ার্কস্পেস থেকে জার্নাল খুলুন।')}</p>
        <p className="text-[12px] text-ql-ink-muted">{accounts.length} {L('accounts available for drill-down', 'হিসাব ড্রিল-ডাউনের জন্য উপলব্ধ')}</p>
      </div>
    );
  }

  if (tab === 'AR_AGEING' || tab === 'AP_AGEING') {
    const ageing = report as AgeingReport;
    const rows = ageing.ageing.rows as Array<Record<string, unknown>>;
    return (
      <div className="space-y-3">
        <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x xl:grid-cols-4 xl:divide-y-0">
          {Object.entries(ageing.ageing.totals).map(([key, value]) => (
            <div key={key} className="p-3.5">
              <dt className="text-[12px] text-ql-ink-muted">{key.replaceAll('_', ' ')}</dt>
              <dd className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">{money(BigInt(value))}</dd>
            </div>
          ))}
        </dl>
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
          {L('Control proof', 'নিয়ন্ত্রণ প্রমাণ')}: <span className="ql-num font-semibold">{ageing.ageing.proof.controlAccountCode}</span> {ageing.ageing.proof.controlAccountName} · {L('GL', 'জিএল')} <span className="ql-num">{money(BigInt(ageing.ageing.proof.glBalancePoisha))}</span> · {L('Subledger', 'সাবলেজার')} <span className="ql-num">{money(BigInt(ageing.ageing.proof.subledgerPoisha))}</span> · {L('Difference', 'পার্থক্য')} <span className="ql-num">{money(BigInt(ageing.ageing.proof.differencePoisha))}</span>
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[1000px] text-[12px]">
            <caption className="sr-only">{L('Ageing open items', 'এজিং খোলা আইটেম')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Document', 'ডকুমেন্ট')}</th>
                <th scope="col" className="text-left">{L('Party', 'পক্ষ')}</th>
                <th scope="col" className="text-left">{L('Due date', 'পরিশোধের তারিখ')}</th>
                <th scope="col" className="text-right">{L('Outstanding', 'বকেয়া')}</th>
                <th scope="col" className="text-left">{L('Bucket', 'বাকেট')}</th>
                <th scope="col" className="text-right">{L('Days overdue', 'বিলম্বিত দিন')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={6} className="text-center text-ql-ink-muted">{L('No open items at this date.', 'এই তারিখে কোনো খোলা আইটেম নেই।')}</td></tr>
              ) : rows.map((row) => (
                <tr key={String(row.documentId)}>
                  <td className="ql-num font-medium">{String(row.documentNo ?? row.supplierInvoiceNo ?? '—')}</td>
                  <td>{String(row.partyNameEn ?? '')}</td>
                  <td className="ql-num">{String(row.dueDate ?? '')}</td>
                  <td className="text-right"><ReportAmount value={String(row.outstandingPoisha ?? '0')} money={money} /></td>
                  <td>{String(row.bucket ?? '')}</td>
                  <td className="text-right ql-num">{String(row.daysOverdue ?? '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {rows.length === 0 ? (
            <div className="ql-card p-3 text-center text-ql-ink-muted text-[12px]">{L('No open items at this date.', 'এই তারিখে কোনো খোলা আইটেম নেই।')}</div>
          ) : rows.map((row) => (
            <div key={String(row.documentId)} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="ql-num font-semibold text-ql-ink">{String(row.documentNo ?? row.supplierInvoiceNo ?? '—')}</span>
                <span className="ql-badge ql-badge-neutral text-[12px]">{String(row.bucket ?? '')}</span>
              </div>
              <p className="font-medium text-ql-ink">{String(row.partyNameEn ?? '')}</p>
              <div className="flex items-center justify-between pt-1 border-t border-ql-border text-[12px]">
                <span className="ql-num text-ql-ink-muted">{L('Due:', 'পরিশোধ:')} {String(row.dueDate ?? '')} ({String(row.daysOverdue ?? '0')}d)</span>
                <span className="ql-num font-bold text-ql-ink"><ReportAmount value={String(row.outstandingPoisha ?? '0')} money={money} /></span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'STOCK_VALUATION') {
    const stock = report as StockValuation;
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
          {L('Total stock value', 'মোট স্টক মূল্য')}: <span className="ql-num font-semibold text-ql-ink">{money(BigInt(stock.totalValuePoisha))}</span>
          {' · '}{L('Inventory GL', 'ইনভেন্টরি জিএল')}: <span className="ql-num">{money(BigInt(String(stock.glProof.inventoryGlPoisha ?? '0')))}</span>
          {' · '}{L('Difference', 'পার্থক্য')}: <span className="ql-num">{money(BigInt(String(stock.glProof.differencePoisha ?? '0')))}</span>
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[950px] text-[12px]">
            <caption className="sr-only">{L('Stock valuation by item and warehouse', 'আইটেম ও গুদাম অনুযায়ী স্টক মূল্যায়ন')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('SKU', 'এসকেইউ')}</th>
                <th scope="col" className="text-left">{L('Item', 'আইটেম')}</th>
                <th scope="col" className="text-left">{L('Warehouse', 'গুদাম')}</th>
                <th scope="col" className="text-right">{L('Quantity', 'পরিমাণ')}</th>
                <th scope="col" className="text-right">{L('Value', 'মূল্য')}</th>
                <th scope="col" className="text-right">{L('Unit cost', 'একক ব্যয়')}</th>
              </tr>
            </thead>
            <tbody>
              {stock.rows.map((row) => (
                <tr key={`${row.itemId}-${row.warehouseId}`}>
                  <td className="ql-num">{row.sku}</td>
                  <td>{localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}</td>
                  <td className="ql-num">{row.warehouseCode}</td>
                  <td className="text-right ql-num">{row.quantity}</td>
                  <td className="text-right"><ReportAmount value={row.valuePoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.weightedUnitCostPoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {stock.rows.map((row) => (
            <div key={`${row.itemId}-${row.warehouseId}`} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="ql-num text-ql-ink-muted">{row.sku}</span>
                <span className="ql-num text-[12px] text-ql-ink-muted">{row.warehouseCode}</span>
              </div>
              <p className="font-semibold text-ql-ink">{localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}</p>
              <div className="grid grid-cols-3 gap-1 pt-1 border-t border-ql-border text-[12px]">
                <div><span className="text-ql-ink-muted">{L('Qty:', 'পরিমাণ:')} </span><span className="ql-num font-bold">{row.quantity}</span></div>
                <div><span className="text-ql-ink-muted">{L('Rate:', 'দর:')} </span><span className="ql-num"><ReportAmount value={row.weightedUnitCostPoisha} money={money} /></span></div>
                <div className="text-right font-semibold"><span className="text-ql-ink-muted">{L('Val:', 'মূল্য:')} </span><span className="ql-num text-ql-ink"><ReportAmount value={row.valuePoisha} money={money} /></span></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'JOURNAL_LISTING') {
    const listing = report as JournalListingReport;
    return (
      <div className="space-y-3">
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[1150px] text-[12px]">
            <caption className="sr-only">{L('Journal listing', 'জার্নাল তালিকা')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Number', 'নম্বর')}</th>
                <th scope="col" className="text-left">{L('Date', 'তারিখ')}</th>
                <th scope="col" className="text-left">{L('Branch', 'শাখা')}</th>
                <th scope="col" className="text-left">{L('Source', 'উৎস')}</th>
                <th scope="col" className="text-left">{L('Narration', 'বিবরণ')}</th>
                <th scope="col" className="text-left">{L('Status', 'অবস্থা')}</th>
                <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
              </tr>
            </thead>
            <tbody>
              {listing.entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="ql-num font-medium">
                    {entry.journalNumber ?? '—'}
                    {entry.reversalJournalNumber ? <span className="ml-1 text-ql-danger">→ {entry.reversalJournalNumber}</span> : null}
                  </td>
                  <td className="ql-num">{formatDate(entry.postingDate, locale)}</td>
                  <td className="ql-num">{entry.branchCode ?? L('Unassigned', 'অনির্ধারিত')}</td>
                  <td>{humanizeEnumLabel(entry.sourceModule, locale)}{entry.sourceDocRef ? ` · ${entry.sourceDocRef}` : ''}</td>
                  <td>{entry.narrationEn}</td>
                  <td>{humanizeEnumLabel(entry.status, locale)}</td>
                  <td className="text-right"><ReportAmount value={entry.totalDebitPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={entry.totalCreditPoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {listing.entries.map((entry) => (
            <div key={entry.id} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="ql-num font-bold text-ql-brand">#{entry.journalNumber ?? '—'}</span>
                <span className="ql-num text-ql-ink-muted text-[12px]">{formatDate(entry.postingDate, locale)}</span>
              </div>
              <p className="text-ql-ink">{entry.narrationEn}</p>
              <div className="flex items-center justify-between text-[12px] text-ql-ink-muted">
                <span>{humanizeEnumLabel(entry.sourceModule, locale)}{entry.sourceDocRef ? ` · ${entry.sourceDocRef}` : ''}</span>
                <span className="ql-badge ql-badge-neutral text-[12px]">{humanizeEnumLabel(entry.status, locale)}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-ql-border text-[12px]">
                <span>{L('Dr:', 'ডে:')} <span className="ql-num font-medium"><ReportAmount value={entry.totalDebitPoisha} money={money} /></span></span>
                <span>{L('Cr:', 'ক্রে:')} <span className="ql-num font-medium"><ReportAmount value={entry.totalCreditPoisha} money={money} /></span></span>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
          <span>{L('Showing', 'দেখানো হচ্ছে')} <span className="ql-num">{listing.entries.length} / {listing.total}</span></span>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1} className="ql-btn ql-btn-secondary min-h-11 text-[12px]">{L('Previous', 'পূর্ববর্তী')}</button>
            <button type="button" onClick={() => onPage(page + 1)} disabled={listing.entries.length < listing.limit} className="ql-btn ql-btn-secondary min-h-11 text-[12px]">{L('Next', 'পরবর্তী')}</button>
          </div>
        </div>
      </div>
    );
  }

  return <ReportEmpty messageEn="Choose a report." messageBn="একটি রিপোর্ট নির্বাচন করুন।" locale={locale} />;
}

function statementTotals(
  tab: TabKey,
  statement: ProfitAndLossReport | BalanceSheetReport | CashFlowReport,
  locale: 'en-BD' | 'bn-BD',
): Array<{ labelEn: string; labelBn: string; value: string }> {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  if (tab === 'PROFIT_AND_LOSS') {
    const totals = (statement as ProfitAndLossReport).totals;
    return [
      { labelEn: L('Revenue', 'রাজস্ব'), labelBn: 'রাজস্ব', value: totals.revenuePoisha ?? '0' },
      { labelEn: L('Gross profit', 'মোট মুনাফা'), labelBn: 'মোট মুনাফা', value: totals.grossProfitPoisha ?? '0' },
      { labelEn: L('Operating profit', 'পরিচালন মুনাফা'), labelBn: 'পরিচালন মুনাফা', value: totals.operatingProfitPoisha ?? '0' },
      { labelEn: L('Profit for period', 'সময়কালের মুনাফা'), labelBn: 'সময়কালের মুনাফা', value: totals.profitForPeriodPoisha ?? '0' },
    ];
  }
  if (tab === 'BALANCE_SHEET') {
    const totals = (statement as BalanceSheetReport).totals;
    return [
      { labelEn: L('Total assets', 'মোট সম্পদ'), labelBn: 'মোট সম্পদ', value: totals.totalAssetsPoisha ?? '0' },
      { labelEn: L('Total equity', 'মোট ইকুইটি'), labelBn: 'মোট ইকুইটি', value: totals.equityPoisha ?? '0' },
      { labelEn: L('Total liabilities', 'মোট দায়'), labelBn: 'মোট দায়', value: String(BigInt(totals.liabilitiesNonCurrentPoisha ?? '0') + BigInt(totals.liabilitiesCurrentPoisha ?? '0')) },
      { labelEn: L('Imbalance', 'অসামঞ্জস্য'), labelBn: 'অসামঞ্জস্য', value: totals.imbalancePoisha ?? '0' },
    ];
  }
  const cash = statement as CashFlowReport;
  return [
    { labelEn: L('Opening cash', 'প্রারম্ভিক নগদ'), labelBn: 'প্রারম্ভিক নগদ', value: cash.openingCashPoisha },
    { labelEn: L('Net change', 'নিট পরিবর্তন'), labelBn: 'নিট পরিবর্তন', value: cash.netChangePoisha },
    { labelEn: L('Closing cash', 'সমাপনী নগদ'), labelBn: 'সমাপনী নগদ', value: cash.closingCashPoisha },
  ];
}

function poishaToBdtPlain(poisha: bigint): string {
  const neg = poisha < 0n;
  const abs = neg ? -poisha : poisha;
  const whole = abs / 100n;
  const frac = abs % 100n;
  return `${neg ? '-' : ''}${whole.toString()}.${frac.toString().padStart(2, '0')}`;
}

function csvEscapeCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function triggerCsvDownload(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const lines = [headers.map(csvEscapeCell).join(','), ...rows.map((r) => r.map(csvEscapeCell).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

type BdQuarterId = 'Q1' | 'Q2' | 'Q3' | 'Q4';

const BD_QUARTERS: Array<{
  id: BdQuarterId;
  en: string;
  bn: string;
  range: (startYear: number) => { from: string; to: string };
}> = [
  {
    id: 'Q1',
    en: 'Q1: Jul–Sep',
    bn: '১ম ত্রৈমাসিক: জুলাই–সেপ্টেম্বর',
    range: (y) => ({ from: `${y}-07-01`, to: `${y}-09-30` }),
  },
  {
    id: 'Q2',
    en: 'Q2: Oct–Dec',
    bn: '২য় ত্রৈমাসিক: অক্টোবর–ডিসেম্বর',
    range: (y) => ({ from: `${y}-10-01`, to: `${y}-12-31` }),
  },
  {
    id: 'Q3',
    en: 'Q3: Jan–Mar',
    bn: '৩য় ত্রৈমাসিক: জানুয়ারি–মার্চ',
    range: (y) => ({
      from: `${y + 1}-01-01`,
      to: new Date(Date.UTC(y + 1, 2, 31)).toISOString().slice(0, 10),
    }),
  },
  {
    id: 'Q4',
    en: 'Q4: Apr–Jun',
    bn: '৪র্থ ত্রৈমাসিক: এপ্রিল–জুন',
    range: (y) => ({ from: `${y + 1}-04-01`, to: `${y + 1}-06-30` }),
  },
];

function inferCurrentBdFyStart(): number {
  const now = new Date();
  return now.getUTCMonth() + 1 >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

function QuarterlyTaxReturnWorkbench({
  companyId,
  companyName,
  branchId,
  fiscalYears,
  locale,
  money,
}: {
  companyId: string;
  companyName: string;
  branchId: string;
  fiscalYears: ReportCatalog['fiscalYears'];
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
}) {
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const fyOptions = useMemo(() => {
    const startYears = new Set<number>([inferCurrentBdFyStart(), 2026, 2025]);
    for (const fy of fiscalYears) {
      const y = Number(fy.startDate.slice(0, 4));
      if (Number.isFinite(y) && y > 2000) startYears.add(y);
    }
    return Array.from(startYears)
      .sort((a, b) => b - a)
      .map((startYear) => ({
        startYear,
        label: `${startYear}-${startYear + 1}`,
      }));
  }, [fiscalYears]);

  const [fyStartYear, setFyStartYear] = useState<number>(() => fyOptions[0]?.startYear ?? inferCurrentBdFyStart());
  const [quarter, setQuarter] = useState<BdQuarterId>('Q1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withholding, setWithholding] = useState<WithholdingRegister | null>(null);
  const [vatDraft, setVatDraft] = useState<VatReturnDraft | null>(null);
  const [liabilities, setLiabilities] = useState<TreasuryLiability[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [printOpen, setPrintOpen] = useState(false);

  const quarterDef = BD_QUARTERS.find((q) => q.id === quarter) ?? BD_QUARTERS[0]!;
  const { from, to } = useMemo(() => quarterDef.range(fyStartYear), [quarterDef, fyStartYear]);

  const loadQuarterly = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const query: ReportQuery = { from, to, ...(branchId ? { branchId } : {}) };
      const [whRes, vatRes, liabRes, partyRes] = await Promise.allSettled([
        reportsApi.run<WithholdingRegister>(companyId, 'WITHHOLDING_REGISTER', query),
        !branchId
          ? reportsApi.run<VatReturnDraft>(companyId, 'VAT_RETURN_DRAFT', { from, to })
          : Promise.resolve(null),
        treasuryApi.liabilities(companyId, { limit: 500 }),
        masterApi.parties(companyId, { type: 'SUPPLIER', pageSize: 200 }),
      ]);
      if (whRes.status === 'fulfilled') {
        setWithholding(whRes.value.report);
      } else {
        setWithholding(null);
        setError(apiErrorMessage(whRes.reason));
      }
      setVatDraft(vatRes.status === 'fulfilled' && vatRes.value ? vatRes.value.report : null);
      setLiabilities(liabRes.status === 'fulfilled' ? liabRes.value.entries : []);
      setSuppliers(partyRes.status === 'fulfilled' ? partyRes.value.parties : []);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, from, to, branchId]);

  useEffect(() => {
    void loadQuarterly();
  }, [loadQuarterly]);

  const partyById = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of suppliers) map.set(p.id, p);
    return map;
  }, [suppliers]);

  const partyByName = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of suppliers) map.set(p.nameEn.trim().toLowerCase(), p);
    return map;
  }, [suppliers]);

  const liabilityById = useMemo(() => {
    const map = new Map<string, TreasuryLiability>();
    for (const l of liabilities) map.set(l.id, l);
    return map;
  }, [liabilities]);

  interface QuarterlyLine {
    id: string;
    taxType: string;
    sectionLabel: string;
    economicCode: string;
    taxPeriod: string;
    partyId: string;
    partyCode: string;
    partyName: string;
    tin: string;
    bin: string;
    docRef: string;
    basePoisha: bigint;
    rateBps: number;
    taxPoisha: bigint;
    status: string;
    challanNumber: string;
  }

  const lines = useMemo<QuarterlyLine[]>(() => {
    if (!withholding) return [];
    return withholding.rows.map((row, idx) => {
      const id = String(row.liabilityId ?? `row-${idx}`);
      const liab = liabilityById.get(id);
      const pId = String(row.partyId ?? liab?.partyId ?? '');
      const partyName = String(row.partyNameEn ?? liab?.partyNameEn ?? '—');
      const party = partyById.get(pId) ?? partyByName.get(partyName.trim().toLowerCase());
      const taxType = String(row.taxType ?? liab?.taxType ?? 'TDS');
      const rawSection = String(row.sectionCode ?? row.schedule ?? '');
      const rateBps = Number(row.rateBps ?? liab?.rateBps ?? 0);
      const sectionLabel =
        rawSection ||
        (taxType === 'VDS'
          ? 'VAT Act 2012 s.49 (Mushak 6.6)'
          : taxType === 'REVERSE_CHARGE'
            ? 'VAT Act s.20 (Imported Services)'
            : rateBps === 1000
              ? 'ITA 2023 s.90 (Professional / Technical)'
              : rateBps === 500
                ? 'ITA 2023 s.89 / s.91 (Supply / Rent)'
                : 'ITA 2023 s.89–108 Withholding');
      return {
        id,
        taxType,
        sectionLabel,
        economicCode: String(row.economicCode ?? liab?.economicCode ?? '1/1141/0010/0311'),
        taxPeriod: String(row.taxPeriod ?? liab?.taxPeriod ?? from.slice(0, 7)),
        partyId: pId,
        partyCode: party?.code ?? liab?.partyCode ?? '',
        partyName,
        tin: String(row.partyTin ?? party?.tin ?? '').trim(),
        bin: String(row.partyBin ?? party?.bin ?? '').trim(),
        docRef: String(row.billNo ?? row.paymentNumber ?? liab?.billNo ?? liab?.paymentNumber ?? '—'),
        basePoisha: BigInt(String(row.basePoisha ?? liab?.basePoisha ?? '0')),
        rateBps,
        taxPoisha: BigInt(String(row.amountPoisha ?? liab?.amountPoisha ?? '0')),
        status: String(row.status ?? liab?.status ?? 'PENDING'),
        challanNumber: String(row.challanNumber ?? liab?.challanNumber ?? ''),
      };
    });
  }, [withholding, liabilityById, partyById, partyByName, from]);

  const metrics = useMemo(() => {
    let grossPayments = 0n;
    let tdsDeducted = 0n;
    let vdsDeducted = 0n;
    let depositedTotal = 0n;
    let outstandingTotal = 0n;
    for (const l of lines) {
      grossPayments += l.basePoisha;
      if (l.taxType === 'TDS') tdsDeducted += l.taxPoisha;
      if (l.taxType === 'VDS' || l.taxType === 'REVERSE_CHARGE') vdsDeducted += l.taxPoisha;
      if (l.status === 'DEPOSITED') depositedTotal += l.taxPoisha;
      else if (l.status !== 'REVERSED') outstandingTotal += l.taxPoisha;
    }
    return { grossPayments, tdsDeducted, vdsDeducted, depositedTotal, outstandingTotal };
  }, [lines]);

  const sectionBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        taxType: string;
        sectionLabel: string;
        economicCode: string;
        count: number;
        basePoisha: bigint;
        withheldPoisha: bigint;
        depositedPoisha: bigint;
        pendingPoisha: bigint;
      }
    >();
    for (const l of lines) {
      const key = `${l.taxType}|${l.sectionLabel}|${l.economicCode}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          taxType: l.taxType,
          sectionLabel: l.sectionLabel,
          economicCode: l.economicCode,
          count: 0,
          basePoisha: 0n,
          withheldPoisha: 0n,
          depositedPoisha: 0n,
          pendingPoisha: 0n,
        };
        map.set(key, entry);
      }
      entry.count += 1;
      entry.basePoisha += l.basePoisha;
      entry.withheldPoisha += l.taxPoisha;
      if (l.status === 'DEPOSITED') entry.depositedPoisha += l.taxPoisha;
      else if (l.status !== 'REVERSED') entry.pendingPoisha += l.taxPoisha;
    }
    return Array.from(map.values()).sort((a, b) => Number(b.withheldPoisha - a.withheldPoisha));
  }, [lines]);

  const supplierAudit = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        partyCode: string;
        partyName: string;
        tin: string;
        bin: string;
        txnCount: number;
        grossPoisha: bigint;
        withheldPoisha: bigint;
        hasTds: boolean;
        hasVds: boolean;
      }
    >();
    for (const l of lines) {
      const key = l.partyId || l.partyName.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          partyCode: l.partyCode,
          partyName: l.partyName,
          tin: l.tin,
          bin: l.bin,
          txnCount: 0,
          grossPoisha: 0n,
          withheldPoisha: 0n,
          hasTds: false,
          hasVds: false,
        };
        map.set(key, entry);
      }
      entry.txnCount += 1;
      entry.grossPoisha += l.basePoisha;
      entry.withheldPoisha += l.taxPoisha;
      if (l.taxType === 'TDS') entry.hasTds = true;
      if (l.taxType === 'VDS' || l.taxType === 'REVERSE_CHARGE') entry.hasVds = true;
    }
    return Array.from(map.values()).sort((a, b) => {
      const aMissing = (!a.tin ? 2 : 0) + (!a.bin ? 1 : 0);
      const bMissing = (!b.tin ? 2 : 0) + (!b.bin ? 1 : 0);
      return bMissing - aMissing || Number(b.withheldPoisha - a.withheldPoisha);
    });
  }, [lines]);

  const missingTinCount = supplierAudit.filter((s) => !s.tin).length;
  const missingBinCount = supplierAudit.filter((s) => !s.bin).length;

  const downloadReturnPackCsv = () => {
    const headers = [
      'Company',
      'Fiscal Year',
      'Quarter',
      'Period From',
      'Period To',
      'Tax Type',
      'Statutory Section / Schedule',
      'Economic Code',
      'Tax Period',
      'Supplier Code',
      'Supplier Name',
      'Supplier e-TIN',
      'Supplier BIN',
      'TIN Readiness',
      'Document Reference',
      'Gross Payment Base (BDT)',
      'Rate (%)',
      'Tax Withheld (BDT)',
      'Deposit Status',
      'Challan Number',
    ];
    const rows = lines.map((l) => [
      companyName,
      `${fyStartYear}-${fyStartYear + 1}`,
      quarter,
      from,
      to,
      l.taxType,
      l.sectionLabel,
      l.economicCode,
      l.taxPeriod,
      l.partyCode,
      l.partyName,
      l.tin || 'MISSING',
      l.bin || 'MISSING',
      l.tin ? 'Verified' : 'e-TIN Missing',
      l.docRef,
      poishaToBdtPlain(l.basePoisha),
      (l.rateBps / 100).toFixed(2),
      poishaToBdtPlain(l.taxPoisha),
      humanizeEnumLabel(l.status, 'en-BD'),
      l.challanNumber,
    ]);
    triggerCsvDownload(`quarterly-withholding-return-FY${fyStartYear}-${fyStartYear + 1}-${quarter}.csv`, headers, rows);
  };

  return (
    <div className="space-y-4">
      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
              {L(`FY ${fyStartYear}-${fyStartYear + 1} · ${quarterDef.en}`, `অর্থবছর ${fyStartYear}-${fyStartYear + 1} · ${quarterDef.bn}`)}
            </h2>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {companyName} · <span className="ql-num">{from}</span> {L('to', 'থেকে')} <span className="ql-num">{to}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              disabled={lines.length === 0}
              onClick={downloadReturnPackCsv}
            >
              <Download size={15} /> {L('Download Quarterly Return Pack (CSV)', 'ত্রৈমাসিক রিটার্ন প্যাক ডাউনলোড (CSV)')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              onClick={() => setPrintOpen(true)}
            >
              <Printer size={15} /> {L('Print Summary', 'সারসংক্ষেপ প্রিন্ট')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
              onClick={() => void loadQuarterly()}
              aria-label={L('Refresh quarterly return', 'ত্রৈমাসিক রিটার্ন রিফ্রেশ করুন')}
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">{L('Bangladesh Fiscal Quarter', 'বাংলাদেশ অর্থবছরের ত্রৈমাসিক')}</span>
            <div className="ql-pill-switch">
              {BD_QUARTERS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="ql-pill-option"
                  data-active={quarter === q.id}
                  aria-pressed={quarter === q.id}
                  onClick={() => setQuarter(q.id)}
                >
                  {L(q.en, q.bn)}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Fiscal year', 'অর্থবছর')}</span>
            <select
              className={INPUT_CLASS}
              value={fyStartYear}
              onChange={(e) => setFyStartYear(Number(e.target.value))}
            >
              {fyOptions.map((fy) => (
                <option key={fy.startYear} value={fy.startYear}>FY {fy.label}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {error ? <ErrorBanner message={error} /> : null}
      {loading ? (
        <div
          className="ql-card p-4 sm:p-6 space-y-3"
          aria-busy="true"
          aria-label={L('Compiling quarterly withholding registers and VAT returns…', 'ত্রৈমাসিক উৎসে কর রেজিস্টার ও ভ্যাট রিটার্ন সংকলন হচ্ছে…')}
        >
          <div className="ql-skeleton h-5 w-64" />
          <div className="grid gap-3 sm:grid-cols-5">
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
          </div>
        </div>
      ) : null}

      <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x lg:grid-cols-5 lg:divide-y-0">
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Quarterly Gross Payments', 'ত্রৈমাসিক মোট পরিশোধ')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{money(metrics.grossPayments)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted"><span className="ql-num">{lines.length}</span> {L('transactions', 'টি লেনদেন')}</p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('TDS Deducted (ITA 2023)', 'কর্তিত টিডিএস (আয়কর ২০২৩)')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{money(metrics.tdsDeducted)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Income tax at source', 'উৎসে আয়কর')}</p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('VDS Deducted (Mushak 6.6)', 'কর্তিত ভিডিএস (মূসক ৬.৬)')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{money(metrics.vdsDeducted)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Source & reverse-charge VAT', 'উৎসে ও রিভার্স-চার্জ ভ্যাট')}</p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-success">{L('Deposited via Challans', 'চালানে জমাকৃত')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-success">{money(metrics.depositedTotal)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted"><span className="ql-num">{withholding?.deposits.length ?? 0}</span> {L('challan(s)', 'টি চালান')}</p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-warning">{L('Outstanding Balance', 'বকেয়া জমা')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-warning">{money(metrics.outstandingTotal)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Pending treasury deposit', 'ট্রেজারি জমার অপেক্ষায়')}</p>
        </div>
      </dl>

      {/* ITA 2023 & VDS Section Breakdown */}
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold text-ql-ink">{L('Withholding Breakdown by Section & Economic Code', 'ধারা ও অর্থনৈতিক কোড অনুযায়ী উৎসে কর বিভাজন')}</h3>
            <p className="text-[12px] text-ql-ink-muted">{L('Aggregated quarterly TDS & VDS schedules aligned to ITA 2023 and Mushak 6.6', 'আয়কর আইন ২০২৩ এবং মূসক ৬.৬ অনুযায়ী ত্রৈমাসিক টিডিএস ও ভিডিএস সারসংক্ষেপ')}</p>
          </div>
          {vatDraft ? (
            <span className="ql-badge ql-badge-neutral">
              {L('Mushak 9.1 Net VAT', 'মূসক ৯.১ নিট ভ্যাট')}: <span className="ql-num">{money(BigInt(vatDraft.totals.netPayablePoisha ?? '0'))}</span>
            </span>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[820px] text-[12px]">
            <caption className="sr-only">{L('Withholding breakdown by section and economic code', 'ধারা ও অর্থনৈতিক কোড অনুযায়ী উৎসে কর বিভাজন')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Tax Type', 'করের ধরন')}</th>
                <th scope="col" className="text-left">{L('ITA 2023 / VAT Section', 'আয়কর / ভ্যাট ধারা')}</th>
                <th scope="col" className="text-left">{L('Economic Code', 'অর্থনৈতিক কোড')}</th>
                <th scope="col" className="text-right">{L('Items', 'সংখ্যা')}</th>
                <th scope="col" className="text-right">{L('Gross Base', 'মোট ভিত্তি')}</th>
                <th scope="col" className="text-right">{L('Tax Withheld', 'কর্তিত কর')}</th>
                <th scope="col" className="text-right">{L('Deposited', 'জমাকৃত')}</th>
                <th scope="col" className="text-right">{L('Outstanding', 'বকেয়া')}</th>
              </tr>
            </thead>
            <tbody>
              {sectionBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-ql-ink-muted">
                    {L('No withholding activity recorded in this quarter.', 'এই ত্রৈমাসিকে কোনো উৎসে কর লেনদেন পাওয়া যায়নি।')}
                  </td>
                </tr>
              ) : sectionBreakdown.map((sec) => (
                <tr key={sec.key}>
                  <td className="font-semibold">{sec.taxType === 'REVERSE_CHARGE' ? humanizeEnumLabel('REVERSE_CHARGE', locale) : sec.taxType}</td>
                  <td>{sec.sectionLabel}</td>
                  <td className="ql-num">{sec.economicCode}</td>
                  <td className="text-right ql-num">{sec.count}</td>
                  <td className="text-right ql-num">{money(sec.basePoisha, { symbol: false })}</td>
                  <td className="text-right ql-num font-semibold">{money(sec.withheldPoisha, { symbol: false })}</td>
                  <td className="text-right ql-num text-ql-success">{money(sec.depositedPoisha, { symbol: false })}</td>
                  <td className="text-right ql-num text-ql-warning">{money(sec.pendingPoisha, { symbol: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Supplier TIN / BIN Readiness Audit */}
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold text-ql-ink">{L('Supplier TIN / BIN Filing Readiness Audit', 'সরবরাহকারীর ই-টিন / বিআইএন দাখিল প্রস্তুতি অডিট')}</h3>
            <p className="text-[12px] text-ql-ink-muted">
              {L(
                'Verify 12-digit e-TIN (ITA s.134 penalty check) and 13-digit VAT BIN before filing quarterly returns.',
                'ত্রৈমাসিক রিটার্ন দাখিলের পূর্বে ১২-অঙ্কের ই-টিন (ধারা ১৩৪ জরিমানা প্রতিরোধ) ও ১৩-অঙ্কের ভ্যাট বিআইএন যাচাই করুন।',
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={`ql-badge ${missingTinCount > 0 ? 'ql-badge-danger' : 'ql-badge-success'}`}>
              {missingTinCount > 0
                ? L(`${missingTinCount} supplier(s) missing e-TIN`, `${missingTinCount} জন সরবরাহকারীর ই-টিন নেই`)
                : L('All e-TINs verified', 'সকল ই-টিন যাচাইকৃত')}
            </span>
            <span className={`ql-badge ${missingBinCount > 0 ? 'ql-badge-warn' : 'ql-badge-success'}`}>
              {missingBinCount > 0
                ? L(`${missingBinCount} supplier(s) missing BIN`, `${missingBinCount} জন সরবরাহকারীর বিআইএন নেই`)
                : L('All VAT BINs verified', 'সকল বিআইএন যাচাইকৃত')}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[820px] text-[12px]">
            <caption className="sr-only">{L('Supplier TIN and BIN filing readiness audit', 'সরবরাহকারীর ই-টিন ও বিআইএন দাখিল প্রস্তুতি অডিট')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Supplier', 'সরবরাহকারী')}</th>
                <th scope="col" className="text-left">{L('12-Digit e-TIN', '১২-অঙ্কের ই-টিন')}</th>
                <th scope="col" className="text-left">{L('13-Digit BIN', '১৩-অঙ্কের বিআইএন')}</th>
                <th scope="col" className="text-right">{L('Txns', 'লেনদেন')}</th>
                <th scope="col" className="text-right">{L('Gross Payments', 'মোট পরিশোধ')}</th>
                <th scope="col" className="text-right">{L('Tax Withheld', 'কর্তিত কর')}</th>
                <th scope="col" className="text-left">{L('Filing Readiness', 'দাখিল প্রস্তুতি')}</th>
              </tr>
            </thead>
            <tbody>
              {supplierAudit.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ql-ink-muted">
                    {L('No supplier withholding transactions in this quarter.', 'এই ত্রৈমাসিকে কোনো সরবরাহকারীর উৎসে কর লেনদেন নেই।')}
                  </td>
                </tr>
              ) : supplierAudit.map((sup) => {
                const tinOk = Boolean(sup.tin);
                const binOk = Boolean(sup.bin);
                return (
                  <tr key={sup.key}>
                    <td>
                      <p className="font-semibold text-ql-ink">{sup.partyName}</p>
                      {sup.partyCode ? <p className="ql-num text-[12px] text-ql-ink-muted">{sup.partyCode}</p> : null}
                    </td>
                    <td className="ql-num">{sup.tin || <span className="ql-badge ql-badge-danger">{L('e-TIN Needed', 'ই-টিন প্রয়োজন')}</span>}</td>
                    <td className="ql-num">{sup.bin || <span className="ql-badge ql-badge-warn">{L('BIN Needed', 'বিআইএন প্রয়োজন')}</span>}</td>
                    <td className="text-right ql-num">{sup.txnCount}</td>
                    <td className="text-right ql-num">{money(sup.grossPoisha, { symbol: false })}</td>
                    <td className="text-right ql-num font-semibold">{money(sup.withheldPoisha, { symbol: false })}</td>
                    <td>
                      {tinOk && binOk ? (
                        <span className="ql-badge ql-badge-success">{L('Ready for Filing', 'দাখিলের জন্য প্রস্তুত')}</span>
                      ) : !tinOk && sup.hasTds ? (
                        <span className="ql-badge ql-badge-danger">{L('Missing e-TIN (Sec 134 risk)', 'ই-টিন অনুপস্থিত (ধারা ১৩৪ ঝুঁকি)')}</span>
                      ) : (
                        <span className="ql-badge ql-badge-warn">{L('Update Tax Profile', 'কর তথ্য হালনাগাদ প্রয়োজন')}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Dialog
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        size="xl"
        maxWidth="48rem"
        title={L('Quarterly Withholding & AIT Return Summary', 'ত্রৈমাসিক উৎসে কর ও এআইটি রিটার্ন সারসংক্ষেপ')}
        description={`${companyName} · FY ${fyStartYear}-${fyStartYear + 1} · ${L(quarterDef.en, quarterDef.bn)} (${from} – ${to})`}
        closeLabel={L('Close', 'বন্ধ')}
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setPrintOpen(false)} className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12.5px]">
              {L('Close', 'বন্ধ')}
            </button>
            <button type="button" onClick={() => window.print()} className="ql-btn ql-btn-primary min-h-10 px-3.5 text-[12.5px]">
              <Printer size={14} /> {L('Print / Save PDF', 'প্রিন্ট / পিডিএফ')}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <dl className="ql-card grid grid-cols-2 divide-y divide-ql-border sm:grid-cols-4 sm:divide-x sm:divide-y-0 text-[12px]">
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('Gross Payments', 'মোট পরিশোধ')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.grossPayments)}</dd>
            </div>
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('TDS Deducted', 'কর্তিত টিডিএস')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.tdsDeducted)}</dd>
            </div>
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('VDS Deducted', 'কর্তিত ভিডিএস')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.vdsDeducted)}</dd>
            </div>
            <div className="p-3">
              <dt className="text-ql-ink-muted">{L('Deposited', 'জমাকৃত')}</dt>
              <dd className="ql-num mt-0.5 font-semibold text-ql-ink">{money(metrics.depositedTotal)}</dd>
            </div>
          </dl>
          <div className="overflow-x-auto">
            <table className="ql-table w-full min-w-[540px] text-[12px]">
              <caption className="sr-only">{L('Quarterly withholding return breakdown by tax section', 'ধারা অনুযায়ী ত্রৈমাসিক উৎসে কর বিভাজন')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">{L('Tax', 'কর')}</th>
                  <th scope="col" className="text-left">{L('Section / Schedule', 'ধারা / তফসিল')}</th>
                  <th scope="col" className="text-left">{L('Economic Code', 'অর্থনৈতিক কোড')}</th>
                  <th scope="col" className="text-right">{L('Base (BDT)', 'ভিত্তি (টাকা)')}</th>
                  <th scope="col" className="text-right">{L('Withheld (BDT)', 'কর্তিত কর (টাকা)')}</th>
                </tr>
              </thead>
              <tbody>
                {sectionBreakdown.map((sec) => (
                  <tr key={sec.key}>
                    <td className="font-semibold">{sec.taxType}</td>
                    <td>{sec.sectionLabel}</td>
                    <td className="ql-num">{sec.economicCode}</td>
                    <td className="text-right ql-num">{poishaToBdtPlain(sec.basePoisha)}</td>
                    <td className="text-right ql-num font-semibold">{poishaToBdtPlain(sec.withheldPoisha)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function ratioFormat(numerator: number, denominator: number, decimals = 2, suffix = '×'): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const val = numerator / denominator;
  if (!Number.isFinite(val)) return '—';
  return `${val.toFixed(decimals)}${suffix}`;
}

function pctFormat(numerator: number, denominator: number): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const val = (numerator / denominator) * 100;
  if (!Number.isFinite(val)) return '—';
  return `${val.toFixed(1)}%`;
}

function CfoAnalyticsOverview({
  companyId,
  companyName,
  branchId,
  periodId,
  from,
  to,
  asOf,
  periodLabel,
  periodStart,
  periodEnd,
  locale,
  money,
  onOpenCorporateTax,
}: {
  companyId: string;
  companyName: string;
  branchId: string;
  periodId: string;
  from: string;
  to: string;
  asOf: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  onOpenCorporateTax: () => void;
}) {
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pnl, setPnl] = useState<ProfitAndLossReport | null>(null);
  const [bs, setBs] = useState<BalanceSheetReport | null>(null);
  const [arAgeing, setArAgeing] = useState<AgeingReport | null>(null);
  const [apAgeing, setApAgeing] = useState<AgeingReport | null>(null);
  const [vatPurchaseRegister, setVatPurchaseRegister] = useState<VatRegisterReport | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (!companyId || (!periodId && !from && !asOf)) return;
    setLoading(true);
    setError(null);
    try {
      const flowQuery: ReportQuery = {
        ...(branchId ? { branchId } : {}),
        ...(periodId ? { periodId } : {}),
        ...(from && to ? { from, to } : {}),
      };
      const pointQuery: ReportQuery = {
        ...(branchId ? { branchId } : {}),
        ...(periodId ? { periodId } : {}),
        ...(asOf ? { asOf } : {}),
      };
      const [pnlRes, bsRes, arRes, apRes, vatRes] = await Promise.allSettled([
        reportsApi.run<ProfitAndLossReport>(companyId, 'PROFIT_AND_LOSS', flowQuery),
        reportsApi.run<BalanceSheetReport>(companyId, 'BALANCE_SHEET', pointQuery),
        reportsApi.run<AgeingReport>(companyId, 'AR_AGEING', pointQuery),
        reportsApi.run<AgeingReport>(companyId, 'AP_AGEING', pointQuery),
        reportsApi.run<VatRegisterReport>(companyId, 'VAT_PURCHASE_REGISTER', { ...flowQuery, page: 1, pageSize: 1 }),
      ]);
      if (pnlRes.status === 'fulfilled') setPnl(pnlRes.value.report);
      else setError(apiErrorMessage(pnlRes.reason));
      if (bsRes.status === 'fulfilled') setBs(bsRes.value.report);
      if (arRes.status === 'fulfilled') setArAgeing(arRes.value.report);
      if (apRes.status === 'fulfilled') setApAgeing(apRes.value.report);
      if (vatRes.status === 'fulfilled') setVatPurchaseRegister(vatRes.value.report);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, branchId, periodId, from, to, asOf]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const analytics = useMemo(() => {
    const periodDays = (() => {
      if (periodStart && periodEnd) {
        const ms = Date.parse(periodEnd) - Date.parse(periodStart);
        const days = Math.round(ms / 86400000) + 1;
        if (Number.isFinite(days) && days > 0) return days;
      }
      return 30;
    })();

    const revP = BigInt(pnl?.totals.revenuePoisha ?? '0');
    const gpP = BigInt(pnl?.totals.grossProfitPoisha ?? '0');
    const ebitP = BigInt(pnl?.totals.operatingProfitPoisha ?? '0');
    const pbtP = BigInt(pnl?.totals.profitBeforeTaxPoisha ?? '0');
    const taxP = BigInt(pnl?.totals.taxExpensePoisha ?? '0');
    const niP = BigInt(pnl?.totals.profitForPeriodPoisha ?? '0');

    let cogsP = 0n;
    let opexP = 0n;
    let depAmortP = 0n;
    if (pnl) {
      for (const sec of pnl.sections) {
        const secKey = `${sec.key} ${sec.titleEn}`.toLowerCase();
        if (/cost of sales|cost of goods|cogs|direct cost/.test(secKey)) {
          cogsP += BigInt(sec.totalPoisha);
        } else if (/operating|admin|selling|distribution|expense/.test(secKey) && !/tax|revenue|income|sales/.test(secKey)) {
          opexP += BigInt(sec.totalPoisha);
        }
        for (const line of sec.lines) {
          if (/depreciat|amortis/.test(line.accountNameEn.toLowerCase())) {
            depAmortP += BigInt(line.amountPoisha);
          }
        }
      }
    }
    if (cogsP === 0n && revP > gpP && gpP >= 0n) cogsP = revP - gpP;
    if (opexP === 0n && gpP > ebitP) opexP = gpP - ebitP;
    const ebitdaP = ebitP + depAmortP;

    const totalAssetsP = BigInt(bs?.totals.totalAssetsPoisha ?? '0');
    const equityP = BigInt(bs?.totals.equityPoisha ?? '0');
    const currLiabP = BigInt(bs?.totals.liabilitiesCurrentPoisha ?? '0');
    const nonCurrLiabP = BigInt(bs?.totals.liabilitiesNonCurrentPoisha ?? '0');
    const totalLiabP = currLiabP + nonCurrLiabP;

    let cashP = 0n;
    let bsArP = 0n;
    let inventoryP = 0n;
    let currAssetsP = 0n;
    let fixedAssetsP = 0n;
    let bsApP = 0n;

    if (bs) {
      for (const sec of bs.sections) {
        const secText = `${sec.key} ${sec.titleEn}`.toLowerCase();
        const isCurrentAsset = /current asset/.test(secText) && !/non.?current/.test(secText);
        const isNonCurrentAsset = /non.?current asset|fixed asset|property/.test(secText);
        if (isCurrentAsset) currAssetsP += BigInt(sec.totalPoisha);
        if (isNonCurrentAsset) fixedAssetsP += BigInt(sec.totalPoisha);
        for (const line of sec.lines) {
          const name = line.accountNameEn.toLowerCase();
          const code = line.accountCode ?? '';
          const amt = BigInt(line.amountPoisha);
          if (/cash|bank|petty/.test(name) || code.startsWith('10')) cashP += amt;
          else if (/receivable|debtor/.test(name) || code.startsWith('12')) bsArP += amt;
          else if (/inventor|stock/.test(name) || code.startsWith('13')) inventoryP += amt;
          else if (/payable|creditor/.test(name) || code.startsWith('20')) bsApP += amt;
        }
      }
    }
    if (currAssetsP === 0n && totalAssetsP > fixedAssetsP) {
      currAssetsP = cashP + bsArP + inventoryP > 0n ? cashP + bsArP + inventoryP : totalAssetsP - fixedAssetsP;
    }
    if (fixedAssetsP === 0n && totalAssetsP >= currAssetsP) {
      fixedAssetsP = totalAssetsP - currAssetsP;
    }

    const arTotalP = BigInt(arAgeing?.ageing?.totals?.totalOutstandingPoisha ?? '0') || bsArP;
    const apTotalP = BigInt(apAgeing?.ageing?.totals?.totalOutstandingPoisha ?? '0') || bsApP;

    const revN = Number(revP);
    const cogsN = Number(cogsP);
    const niN = Number(niP);
    const assetsN = Number(totalAssetsP);
    const equityN = Number(equityP);
    const caN = Number(currAssetsP);
    const clN = Number(currLiabP);
    const quickAssetsN = Number(cashP + arTotalP);
    const liabN = Number(totalLiabP);
    const arN = Number(arTotalP);
    const apN = Number(apTotalP);
    const invN = Number(inventoryP);

    const dso = revN > 0 ? (arN / revN) * periodDays : null;
    const dpo = cogsN > 0 ? (apN / cogsN) * periodDays : null;
    const dio = cogsN > 0 ? (invN / cogsN) * periodDays : null;
    const ccc = dso !== null && dpo !== null ? dso + (dio ?? 0) - dpo : null;

    // DuPont 3-step: ROE = Net Profit Margin * Asset Turnover * Equity Multiplier
    const npm = revN > 0 ? niN / revN : null;
    const assetTurnover = assetsN > 0 ? revN / assetsN : null;
    const eqMultiplier = equityN > 0 ? assetsN / equityN : null;
    const dupontRoe = npm !== null && assetTurnover !== null && eqMultiplier !== null ? npm * assetTurnover * eqMultiplier : null;

    const claimedInputVatP = BigInt(vatPurchaseRegister?.totals.claimablePoisha ?? '0');
    const blockedInputVatP = BigInt(vatPurchaseRegister?.totals.disallowedPoisha ?? '0');
    const totalInputVatP = claimedInputVatP + blockedInputVatP;

    return {
      periodDays,
      revP,
      cogsP,
      gpP,
      opexP,
      ebitP,
      ebitdaP,
      pbtP,
      taxP,
      niP,
      totalAssetsP,
      cashP,
      arTotalP,
      inventoryP,
      currAssetsP,
      fixedAssetsP,
      apTotalP,
      currLiabP,
      nonCurrLiabP,
      totalLiabP,
      equityP,
      revN,
      assetsN,
      caN,
      clN,
      quickAssetsN,
      liabN,
      equityN,
      dso,
      dpo,
      dio,
      ccc,
      npm,
      assetTurnover,
      eqMultiplier,
      dupontRoe,
      claimedInputVatP,
      blockedInputVatP,
      totalInputVatP,
    };
  }, [pnl, bs, arAgeing, apAgeing, vatPurchaseRegister, periodStart, periodEnd]);

  const commonSizePnl = useMemo(
    () => [
      { label: L('Revenue', 'রাজস্ব'), poisha: analytics.revP, barTone: 'bg-ql-brand' },
      { label: L('Cost of Goods Sold (COGS)', 'বিক্রিত পণ্যের ব্যয়'), poisha: analytics.cogsP, barTone: 'bg-ql-warning' },
      { label: L('Gross Profit', 'মোট মুনাফা'), poisha: analytics.gpP, barTone: 'bg-ql-success' },
      { label: L('Operating Expenses', 'পরিচালন ব্যয়'), poisha: analytics.opexP, barTone: 'bg-ql-ink-muted' },
      { label: L('Operating Profit (EBIT)', 'পরিচালন মুনাফা (EBIT)'), poisha: analytics.ebitP, barTone: 'bg-ql-info' },
      { label: L('Net Profit for Period', 'নিট মুনাফা'), poisha: analytics.niP, barTone: 'bg-ql-success' },
    ],
    [analytics, L],
  );

  const commonSizeBs = useMemo(
    () => [
      { label: L('Cash & Bank Equivalents', 'নগদ ও ব্যাংক স্থিতি'), poisha: analytics.cashP, barTone: 'bg-ql-success' },
      { label: L('Accounts Receivable', 'প্রাপ্য হিসাব'), poisha: analytics.arTotalP, barTone: 'bg-ql-info' },
      { label: L('Inventory / Stock', 'মজুদ পণ্য'), poisha: analytics.inventoryP, barTone: 'bg-ql-warning' },
      { label: L('Fixed / Non-Current Assets', 'স্থায়ী সম্পদ'), poisha: analytics.fixedAssetsP, barTone: 'bg-ql-brand' },
      { label: L('Accounts Payable & Current Liab.', 'প্রদেয় ও চলতি দায়'), poisha: analytics.currLiabP, barTone: 'bg-ql-danger' },
      { label: L('Non-Current Liabilities', 'দীর্ঘমেয়াদী দায়'), poisha: analytics.nonCurrLiabP, barTone: 'bg-ql-accent' },
      { label: L('Shareholders’ Equity', 'মালিকানাস্বত্ব / ইকুইটি'), poisha: analytics.equityP, barTone: 'bg-ql-brand' },
    ],
    [analytics, L],
  );

  return (
    <div className="space-y-4">
      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
              {L('Financial Structure, Liquidity, DuPont & Tax Efficiency', 'আর্থিক কাঠামো, তারল্য, ডুপন্ট আরওই ও কর দক্ষতা')}
            </h2>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {companyName} · {periodLabel} (<span className="ql-num">{analytics.periodDays}</span> {L('day window', 'দিনের হিসাব')})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="ql-badge ql-badge-neutral">
              <Layers size={12} /> {L('Live 5-Statement Feed', '৫-বিবরণী লাইভ ফিড')}
            </span>
            <button type="button" className="ql-btn ql-btn-secondary min-h-10 text-[13px]" onClick={() => void loadAnalytics()}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {L('Refresh analysis', 'বিশ্লেষণ রিফ্রেশ')}
            </button>
          </div>
        </div>
      </section>

      {error ? <ErrorBanner message={error} /> : null}
      {loading ? (
        <div
          className="ql-card p-4 sm:p-6 space-y-3"
          aria-busy="true"
          aria-label={L('Running P&L, Balance Sheet, AR/AP Ageing, and Mushak 9.1 analytics…', 'আয়-ব্যয়, স্থিতিপত্র, এজিং ও মূসক ৯.১ বিশ্লেষণ চলছে…')}
        >
          <div className="ql-skeleton h-5 w-64" />
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
          </div>
        </div>
      ) : null}

      {/* Ratio & Liquidity KPI Dashboard */}
      <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Margins (Gross / EBITDA / Net)', 'মুনাফার হার (মোট / EBITDA / নিট)')}</dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {pctFormat(Number(analytics.gpP), analytics.revN)} · {pctFormat(Number(analytics.ebitdaP), analytics.revN)} · {pctFormat(Number(analytics.niP), analytics.revN)}
          </dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Operating (EBIT)', 'পরিচালন')}: <span className="ql-num">{pctFormat(Number(analytics.ebitP), analytics.revN)}</span>
          </p>
        </div>

        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Liquidity (Current / Quick)', 'তারল্য (চলতি / দ্রুত অনুপাত)')}</dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {ratioFormat(analytics.caN, analytics.clN)} <span className="text-ql-ink-muted">/</span> {ratioFormat(analytics.quickAssetsN, analytics.clN)}
          </dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Working Capital', 'কার্যকরী মূলধন')}: <span className="ql-num">{money(analytics.currAssetsP - analytics.currLiabP)}</span>
          </p>
        </div>

        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Leverage (Debt-to-Equity)', 'ঋণ-ইকুইটি অনুপাত')}</dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {ratioFormat(analytics.liabN, analytics.equityN)}
          </dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Total Liabilities', 'মোট দায়')}: <span className="ql-num">{money(analytics.totalLiabP)}</span>
          </p>
        </div>

        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Cash Conversion Cycle', 'নগদ রূপান্তর চক্র')}</dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {analytics.ccc !== null ? `${analytics.ccc.toFixed(0)} ${L('days', 'দিন')}` : '—'}
          </dd>
          <p className="ql-num mt-1 text-[12px] text-ql-ink-muted">
            DSO {analytics.dso !== null ? `${analytics.dso.toFixed(0)}d` : '—'} · DIO {analytics.dio !== null ? `${analytics.dio.toFixed(0)}d` : '—'} · DPO {analytics.dpo !== null ? `${analytics.dpo.toFixed(0)}d` : '—'}
          </p>
        </div>
      </dl>

      {/* Common-Size P&L & Balance Sheet */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="ql-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ql-ink">{L('Common-Size Income Statement', 'কমন-সাইজ আয় বিবরণী')}</h3>
              <p className="text-[12px] text-ql-ink-muted">{L('All lines indexed to Revenue = 100.0%', 'মোট রাজস্বকে ১০০% ধরে শতকরা বিশ্লেষণ')}</p>
            </div>
            <span className="ql-badge ql-badge-neutral ql-num">{money(analytics.revP)}</span>
          </div>
          <div className="space-y-2.5">
            {commonSizePnl.map((row) => {
              const pct = analytics.revN > 0 ? (Number(row.poisha) / analytics.revN) * 100 : null;
              const width = pct !== null ? Math.min(100, Math.max(0, Math.abs(pct))) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-ql-ink">{row.label}</span>
                    <span className="ql-num text-ql-ink-muted">
                      {money(row.poisha)} · <strong className="text-ql-ink">{pct !== null ? `${pct.toFixed(1)}%` : '—'}</strong>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-ql-surface-muted">
                    <div className={`h-full rounded-full ${row.barTone}`} style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="ql-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ql-ink">{L('Common-Size Balance Sheet', 'কমন-সাইজ আর্থিক অবস্থান বিবরণী')}</h3>
              <p className="text-[12px] text-ql-ink-muted">{L('Asset, liability & equity mix as % of Total Assets', 'মোট সম্পদের শতাংশ হিসেবে সম্পদ, দায় ও ইকুইটি কাঠামো')}</p>
            </div>
            <span className="ql-badge ql-badge-neutral ql-num">{money(analytics.totalAssetsP)}</span>
          </div>
          <div className="space-y-2.5">
            {commonSizeBs.map((row) => {
              const pct = analytics.assetsN > 0 ? (Number(row.poisha) / analytics.assetsN) * 100 : null;
              const width = pct !== null ? Math.min(100, Math.max(0, Math.abs(pct))) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-ql-ink">{row.label}</span>
                    <span className="ql-num text-ql-ink-muted">
                      {money(row.poisha)} · <strong className="text-ql-ink">{pct !== null ? `${pct.toFixed(1)}%` : '—'}</strong>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-ql-surface-muted">
                    <div className={`h-full rounded-full ${row.barTone}`} style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* DuPont 3-Step ROE Decomposition */}
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div>
          <h3 className="text-[16px] font-semibold text-ql-ink">
            {L('DuPont 3-Step ROE Decomposition', 'ডুপন্ট ৩-ধাপ আরওই (ROE) বিশ্লেষণ')}
          </h3>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('ROE = Net Profit Margin × Asset Turnover × Equity Multiplier', 'ROE = নিট মুনাফার হার × সম্পদ আবর্তন × ইকুইটি গুণক')}
          </p>
        </div>
        <dl className="grid divide-y divide-ql-border rounded-xl border border-ql-border sm:grid-cols-4 sm:divide-x sm:divide-y-0 overflow-hidden">
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Net Profit Margin', 'নিট মুনাফার হার')}</dt>
            <dd className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
              {analytics.npm !== null ? `${(analytics.npm * 100).toFixed(2)}%` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Net Income / Revenue', 'নিট মুনাফা / রাজস্ব')}</p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Asset Turnover', 'সম্পদ আবর্তন')}</dt>
            <dd className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
              {analytics.assetTurnover !== null ? `${analytics.assetTurnover.toFixed(2)}×` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Revenue / Total Assets', 'রাজস্ব / মোট সম্পদ')}</p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Equity Multiplier', 'ইকুইটি গুণক')}</dt>
            <dd className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
              {analytics.eqMultiplier !== null ? `${analytics.eqMultiplier.toFixed(2)}×` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Total Assets / Equity', 'মোট সম্পদ / ইকুইটি')}</p>
          </div>
          <div className="bg-ql-brand-soft/35 p-3.5">
            <dt className="text-[12px] font-semibold text-ql-brand">{L('Resulting Return on Equity', 'নীট ইকুইটি আয় (ROE)')}</dt>
            <dd className="ql-num mt-1.5 text-[22px] font-bold text-ql-ink">
              {analytics.dupontRoe !== null ? `${(analytics.dupontRoe * 100).toFixed(2)}%` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {analytics.dupontRoe !== null ? L('Period return on book equity', 'বই ইকুইটির ওপর সাময়িক আয়') : L('Requires positive Revenue, Assets & Equity', 'ধনাত্মক রাজস্ব, সম্পদ ও ইকুইটি প্রয়োজন')}
            </p>
          </div>
        </dl>
      </section>

      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[16px] font-semibold text-ql-ink">
            {L('Book tax and input VAT', 'হিসাবকৃত কর ও ইনপুট ভ্যাট')}
          </h3>
          <button type="button" className="ql-btn ql-btn-secondary min-h-10 text-[13px]" onClick={onOpenCorporateTax}>
            {L('Open ITA 2023 tax schedule', 'আয়কর আইন ২০২৩ কর তফসিল খুলুন')}
          </button>
        </div>
        <dl className="grid divide-y divide-ql-border rounded-xl border border-ql-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 overflow-hidden">
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Effective book tax rate', 'হিসাবকৃত কার্যকর কর হার')}</dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
              {analytics.pbtP > 0n ? pctFormat(Number(analytics.taxP), Number(analytics.pbtP)) : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Book tax provision', 'হিসাবকৃত কর সঞ্চিতি')}: <span className="ql-num">{pnl ? money(analytics.taxP) : '—'}</span>
            </p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Input VAT Rebate Capture Rate', 'ইনপুট ভ্যাট রিবেট অর্জন হার')}</dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-success">
              {vatPurchaseRegister ? pctFormat(Number(analytics.claimedInputVatP), Number(analytics.totalInputVatP)) : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Claimable', 'দাবিযোগ্য')}: <span className="ql-num">{vatPurchaseRegister ? money(analytics.claimedInputVatP) : '—'}</span> · {L('Blocked', 'বাতিল')}: <span className="ql-num">{vatPurchaseRegister ? money(analytics.blockedInputVatP) : '—'}</span>
            </p>
          </div>
        </dl>
      </section>
    </div>
  );
}
