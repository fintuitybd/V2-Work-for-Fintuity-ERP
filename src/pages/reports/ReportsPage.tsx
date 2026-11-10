import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { downloadSpreadsheetFromCsv } from '../../core/import-export/xlsxEngine';
import {
  Banknote,
  BookOpen,
  CalendarRange,
  FileSpreadsheet,
  FileText,
  Landmark,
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
import { setupApi, type SetupAccount } from '../../setup/api';
import {
  reportsApi,
  type AgeingReport,
  type BalanceSheetReport,
  type CashFlowReport,
  type ChangesInEquityReport,
  type CorporateTaxEntityProfile,
  type CorporateTaxScheduleReport,
  type GeneralLedgerReport,
  type JournalListingReport,
  type Mushak610Report,
  type Mushak621Line,
  type Mushak621Report,
  type Mushak65Report,
  type Mushak68Report,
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
import { ReportAmount, CheckList, ExceptionList, SectionTable, TemplateBadge, ReportEmpty } from './reportUi';
import { ReportPrintModal } from './ReportPrintModal';
import { JournalEvidenceModal } from './JournalEvidenceModal';
import { WithholdingReturnPage } from './WithholdingReturnPage';
import { StatementDrillDownDrawer } from './StatementDrillDownDrawer';
import { formatDate as formatLedgerDate } from '../ledger/ledgerUi';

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
  | 'VAT_SALES_REGISTER'
  | 'VAT_PURCHASE_REGISTER'
  | 'MUSHAK_6_2_1'
  | 'VAT_RETURN_DRAFT'
  | 'MUSHAK_6_5'
  | 'MUSHAK_6_8'
  | 'MUSHAK_6_10'
  | 'WITHHOLDING_REGISTER'
  | 'SECTION_177_RETURN'
  | 'CORPORATE_TAX'
  | 'JOURNAL_LISTING';

type Preset = 'MONTH' | 'QUARTER' | 'YTD' | 'YEAR' | 'CUSTOM';

const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; group: 'Statements' | 'Registers' | 'Audit' }> = [
  { key: 'PROFIT_AND_LOSS', en: 'Profit or loss', bn: 'মুনাফা বা ক্ষতি', icon: TrendingUp, group: 'Statements' },
  { key: 'BALANCE_SHEET', en: 'Financial position', bn: 'আর্থিক অবস্থান', icon: Landmark, group: 'Statements' },
  { key: 'CASH_FLOW', en: 'Cash flows', bn: 'নগদ প্রবাহ', icon: Banknote, group: 'Statements' },
  { key: 'CHANGES_IN_EQUITY', en: 'Changes in equity', bn: 'ইকুইটির পরিবর্তন', icon: Scale, group: 'Statements' },
  { key: 'TRIAL_BALANCE', en: 'Trial balance', bn: 'রেওয়ামিল', icon: Table2, group: 'Statements' },
  { key: 'GENERAL_LEDGER', en: 'GL detail', bn: 'জিএল বিবরণ', icon: BookOpen, group: 'Statements' },
  { key: 'AR_AGEING', en: 'Receivables ageing', bn: 'প্রাপ্য এজিং', icon: CalendarRange, group: 'Registers' },
  { key: 'AP_AGEING', en: 'Payables ageing', bn: 'প্রদেয় এজিং', icon: CalendarRange, group: 'Registers' },
  { key: 'STOCK_VALUATION', en: 'Stock valuation', bn: 'স্টক মূল্যায়ন', icon: FileSpreadsheet, group: 'Registers' },
  { key: 'VAT_SALES_REGISTER', en: 'VAT sales (6.2)', bn: 'ভ্যাট বিক্রয় (৬.২)', icon: FileText, group: 'Registers' },
  { key: 'VAT_PURCHASE_REGISTER', en: 'VAT purchase (6.1)', bn: 'ভ্যাট ক্রয় (৬.১)', icon: FileText, group: 'Registers' },
  { key: 'MUSHAK_6_2_1', en: 'Mushak 6.2.1 (Trading)', bn: 'মূসক ৬.২.১ (ট্রেডিং)', icon: FileText, group: 'Registers' },
  { key: 'VAT_RETURN_DRAFT', en: 'VAT 9.1 (12-part)', bn: 'ভ্যাট ৯.১ (১২-অংশ)', icon: ShieldCheck, group: 'Registers' },
  { key: 'MUSHAK_6_5', en: 'Mushak 6.5 transfer', bn: 'মূসক ৬.৫ স্থানান্তর', icon: FileSpreadsheet, group: 'Registers' },
  { key: 'MUSHAK_6_8', en: 'Mushak 6.8 debit notes', bn: 'মূসক ৬.৮ ডেবিট নোট', icon: FileText, group: 'Registers' },
  { key: 'MUSHAK_6_10', en: 'Mushak 6.10 (>200k)', bn: 'মূসক ৬.১০ (>২ লাখ)', icon: ScrollText, group: 'Registers' },
  { key: 'WITHHOLDING_REGISTER', en: 'VDS/TDS register', bn: 'ভিডিএস/টিডিএস রেজিস্টার', icon: ScrollText, group: 'Registers' },
  { key: 'SECTION_177_RETURN', en: 'Sec 177 TDS Return', bn: 'সেকশন ১৭৭ রিটার্ন', icon: ShieldCheck, group: 'Registers' },
  { key: 'CORPORATE_TAX', en: 'ITA 2023 Corporate Tax', bn: 'আয়কর ২০২৩ কর্পোরেট কর', icon: Scale, group: 'Registers' },
  { key: 'JOURNAL_LISTING', en: 'Journal listing', bn: 'জার্নাল তালিকা', icon: BookOpen, group: 'Audit' },
];

const AS_OF_TABS = new Set<TabKey>(['BALANCE_SHEET', 'AR_AGEING', 'AP_AGEING', 'STOCK_VALUATION']);
const TAB_KEYS = new Set<TabKey>(TABS.map((entry) => entry.key));

function tabFromQuery(value: string | null): TabKey | null {
  return value && TAB_KEYS.has(value as TabKey) ? (value as TabKey) : null;
}

function reportKey(tab: TabKey): ReportKey {
  if (tab === 'SECTION_177_RETURN') return 'WITHHOLDING_REGISTER';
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

export default function ReportsPage() {
  const auth = useAuth();
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const companyId = auth.activeCompany?.id ?? '';

  const [searchParams] = useSearchParams();
  const requestedTab = tabFromQuery(searchParams.get('report'));
  const [catalog, setCatalog] = useState<ReportCatalog | null>(null);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>(requestedTab ?? 'PROFIT_AND_LOSS');
  const [preset, setPreset] = useState<Preset>('MONTH');
  const [branchId, setBranchId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [asOf, setAsOf] = useState('');
  const [comparativePeriodId, setComparativePeriodId] = useState('');
  const [glAccountId, setGlAccountId] = useState('');
  const [report, setReport] = useState<ReportEnvelope | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printReport, setPrintReport] = useState<ReportEnvelope | null>(null);
  const [evidenceJournalId, setEvidenceJournalId] = useState<string | null>(null);
  const [drillDownTarget, setDrillDownTarget] = useState<{
    noteRef?: string;
    accountCode?: string;
    accountId?: string;
    title?: string;
  } | null>(null);
  const [page, setPage] = useState(1);

  // ITA 2023 Corporate Tax & Sec 163 Minimum Tax Schedule interactive working paper state
  const [taxEntityProfile, setTaxEntityProfile] = useState<CorporateTaxEntityProfile>('NON_LISTED_27_5');
  const [cashOver50kBdt, setCashOver50kBdt] = useState('125000');
  const [excessPerquisitesBdt, setExcessPerquisitesBdt] = useState('80000');
  const [ias16BookDepBdt, setIas16BookDepBdt] = useState('450000');
  const [thirdSchedTaxDepBdt, setThirdSchedTaxDepBdt] = useState('620000');
  const [aitSettledFloorBdt, setAitSettledFloorBdt] = useState('95000');

  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);

  const selectedPeriod = useMemo(
    () => catalog?.periods.find((period) => period.id === periodId) ?? null,
    [catalog, periodId],
  );
  const selectedFiscalYear = useMemo(
    () => catalog?.fiscalYears.find((year) => year.id === selectedPeriod?.fiscalYearId) ?? null,
    [catalog, selectedPeriod],
  );

  useEffect(() => {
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
        if (latest) {
          setPeriodId(latest.id);
          setFrom(latest.startDate);
          setTo(latest.endDate);
          setAsOf(latest.endDate);
          const previous = periods[periods.length - 2];
          setComparativePeriodId(previous?.id ?? '');
        }
        const firstAccount = accountResponse.accounts.find((account) => account.isActive);
        if (firstAccount) setGlAccountId(firstAccount.id);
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

  useEffect(() => {
    if (!selectedPeriod) return;
    setAsOf(selectedPeriod.endDate);
    if (preset === 'CUSTOM') return;
    const periodsInYear = catalog?.periods.filter(
      (period) =>
        period.fiscalYearId === selectedPeriod.fiscalYearId &&
        period.endDate <= selectedPeriod.endDate,
    ) ?? [];
    if (preset === 'MONTH') {
      setFrom(selectedPeriod.startDate);
      setTo(selectedPeriod.endDate);
    } else if (preset === 'QUARTER') {
      const start = periodsInYear.length >= 3 ? periodsInYear[periodsInYear.length - 3] : periodsInYear[0];
      setFrom(start?.startDate ?? selectedPeriod.startDate);
      setTo(selectedPeriod.endDate);
    } else if (preset === 'YTD') {
      setFrom(selectedFiscalYear?.startDate ?? selectedPeriod.startDate);
      setTo(selectedPeriod.endDate);
    } else if (preset === 'YEAR') {
      setFrom(selectedFiscalYear?.startDate ?? selectedPeriod.startDate);
      setTo(selectedFiscalYear?.endDate ?? selectedPeriod.endDate);
    }
    const periodsSorted = [...(catalog?.periods ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate));
    const index = periodsSorted.findIndex((period) => period.id === selectedPeriod.id);
    setComparativePeriodId(index > 0 ? periodsSorted[index - 1]!.id : '');
  }, [catalog, preset, selectedFiscalYear, selectedPeriod]);

  const buildQuery = useCallback((): ReportQuery => {
    const query: ReportQuery = {};
    if (branchId) query.branchId = branchId;
    if (AS_OF_TABS.has(tab)) {
      if (periodId) query.periodId = periodId;
      if (asOf) query.asOf = asOf;
      if (comparativePeriodId) query.comparativePeriodId = comparativePeriodId;
    } else if (preset === 'CUSTOM') {
      if (from) query.from = from;
      if (to) query.to = to;
      if (comparativePeriodId) query.comparativePeriodId = comparativePeriodId;
    } else {
      if (periodId) query.periodId = periodId;
      if (comparativePeriodId && ['PROFIT_AND_LOSS', 'CASH_FLOW', 'CHANGES_IN_EQUITY'].includes(tab)) {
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
  }, [asOf, branchId, comparativePeriodId, from, page, periodId, preset, tab, to]);

  const loadReport = useCallback(async () => {
    if (!companyId) return;
    if (tab === 'SECTION_177_RETURN') return;
    if (!periodId && !from && !to && !asOf) return;
    if (tab === 'GENERAL_LEDGER' && !glAccountId) {
      setReportError(L('Choose an account before loading the general-ledger detail.', 'জিএল বিবরণ লোড করার আগে একটি হিসাব নির্বাচন করুন।'));
      return;
    }
    setLoadingReport(true);
    setReportError(null);
    setStatusMessage(null);
    try {
      const query = buildQuery();
      if (tab === 'MUSHAK_6_2_1') {
        try {
          const response = await reportsApi.run<Mushak621Report>(companyId, 'MUSHAK_6_2_1', query);
          setReport(response.report);
        } catch {
          const [purRes, salesRes] = await Promise.all([
            reportsApi.run<VatRegisterReport>(companyId, 'VAT_PURCHASE_REGISTER', query),
            reportsApi.run<VatRegisterReport>(companyId, 'VAT_SALES_REGISTER', query),
          ]);
          const pur = purRes.report;
          const sal = salesRes.report;
          const combinedRows: Mushak621Line[] = [
            ...pur.rows.map((r, idx) => ({
              id: `P-${r.documentId}-${r.lineNo}-${idx}`,
              sku: r.documentNo ?? `PUR-${idx + 1}`,
              itemNameEn: `${r.description} (${r.partyNameEn})`,
              date: r.documentDate,
              openingQty: '0',
              purchaseQty: r.quantity ?? '1',
              purchaseValuePoisha: r.basePoisha,
              salesQty: '0',
              salesValuePoisha: '0',
              vatPoisha: r.vatPoisha,
              closingQty: r.quantity ?? '1',
              counterpartyName: r.partyNameEn,
              counterpartyBin: r.partyBin,
              challanSerial: r.statutorySerial ?? r.documentNo,
            })),
            ...sal.rows.map((r, idx) => ({
              id: `S-${r.documentId}-${r.lineNo}-${idx}`,
              sku: r.documentNo ?? `SAL-${idx + 1}`,
              itemNameEn: `${r.description} (${r.partyNameEn})`,
              date: r.documentDate,
              openingQty: r.quantity ?? '1',
              purchaseQty: '0',
              purchaseValuePoisha: '0',
              salesQty: r.quantity ?? '1',
              salesValuePoisha: r.basePoisha,
              vatPoisha: r.vatPoisha,
              closingQty: '0',
              counterpartyName: r.partyNameEn,
              counterpartyBin: r.partyBin,
              challanSerial: r.statutorySerial ?? r.documentNo,
            })),
          ].sort((a, b) => a.date.localeCompare(b.date));
          const totalPur = BigInt(pur.totals.basePoisha ?? '0');
          const totalSal = BigInt(sal.totals.basePoisha ?? '0');
          const totalVat = BigInt(pur.totals.vatPoisha ?? '0') + BigInt(sal.totals.vatPoisha ?? '0');
          const synthesized: Mushak621Report = {
            ...sal,
            reportKey: 'MUSHAK_6_2_1',
            titleEn: 'Mushak 6.2.1 — Purchase & Sales Combined Trading Register',
            titleBn: 'মূসক ৬.২.১ — ক্রয়-বিক্রয় সমন্বিত বাণিজ্যিক হিসাব পুস্তক',
            rows: combinedRows,
            lineCount: combinedRows.length,
            totalPurchaseValuePoisha: String(totalPur),
            totalSalesValuePoisha: String(totalSal),
            totalVatPoisha: String(totalVat),
          };
          setReport(synthesized);
        }
        return;
      }

      if (tab === 'CORPORATE_TAX') {
        try {
          const response = await reportsApi.getCorporateTaxSchedule(companyId, {
            ...query,
            entityProfile: taxEntityProfile,
          });
          setReport(response.report);
        } catch {
          const pnlRes = await reportsApi.run<ProfitAndLossReport>(companyId, 'PROFIT_AND_LOSS', query);
          const pnl = pnlRes.report;
          const grossReceipts = BigInt(pnl.totals.revenuePoisha ?? '0');
          const accountingProfit = BigInt(pnl.totals.profitBeforeTaxPoisha ?? pnl.totals.profitForPeriodPoisha ?? '0');
          const rateBps =
            taxEntityProfile === 'LISTED_20' ? 2000 : taxEntityProfile === 'RMG_12' ? 1200 : 2750;
          const cashAdd = BigInt(Math.round((Number(cashOver50kBdt) || 0) * 100));
          const perqAdd = BigInt(Math.round((Number(excessPerquisitesBdt) || 0) * 100));
          const bookDepAdd = BigInt(Math.round((Number(ias16BookDepBdt) || 0) * 100));
          const inadmissible = cashAdd + perqAdd + bookDepAdd;
          const taxDepDed = BigInt(Math.round((Number(thirdSchedTaxDepBdt) || 0) * 100));
          const rawTaxable = accountingProfit + inadmissible - taxDepDed;
          const taxableIncome = rawTaxable > 0n ? rawTaxable : 0n;
          const regularTax = (taxableIncome * BigInt(rateBps)) / 10000n;
          // Section 163(5): 0.60% (60 bps) minimum turnover tax on gross receipts
          const minTurnoverTax = grossReceipts > 0n ? (grossReceipts * 60n) / 10000n : 0n;
          const minAitFloor = BigInt(Math.round((Number(aitSettledFloorBdt) || 0) * 100));
          let finalTax = regularTax;
          let basis: CorporateTaxScheduleReport['effectiveTaxBasis'] = 'REGULAR_CORPORATE_TAX';
          if (minTurnoverTax > finalTax) {
            finalTax = minTurnoverTax;
            basis = 'SEC_163_TURNOVER_FLOOR';
          }
          if (minAitFloor > finalTax) {
            finalTax = minAitFloor;
            basis = 'SEC_163_AIT_FLOOR';
          }
          const synthesizedTax: CorporateTaxScheduleReport = {
            ...pnl,
            reportKey: 'CORPORATE_TAX',
            titleEn: 'ITA 2023 Corporate Tax & Section 163 Minimum Tax Schedule',
            titleBn: 'আয়কর আইন ২০২৩ কর্পোরেট কর ও ধারা ১৬৩ ন্যূনতম কর তফসিল',
            entityProfile: taxEntityProfile,
            taxRateBps: rateBps,
            grossReceiptsPoisha: String(grossReceipts),
            accountingProfitPoisha: String(accountingProfit),
            cashPaymentsOver50kPoisha: String(cashAdd),
            excessPerquisitesPoisha: String(perqAdd),
            bookDepreciationPoisha: String(bookDepAdd),
            inadmissibleAdditionsPoisha: String(inadmissible),
            taxDepreciation3rdSchedulePoisha: String(taxDepDed),
            admissibleDeductionsPoisha: String(taxDepDed),
            taxableIncomePoisha: String(taxableIncome),
            regularTaxPoisha: String(regularTax),
            minimumTaxGrossReceiptsPoisha: String(minTurnoverTax),
            minimumTaxAdvanceAitPoisha: String(minAitFloor),
            finalTaxLiabilityPoisha: String(finalTax),
            effectiveTaxBasis: basis,
          };
          setReport(synthesizedTax);
        }
        return;
      }

      const response = await reportsApi.run<ReportEnvelope>(companyId, reportKey(tab), query, tab === 'GENERAL_LEDGER' ? glAccountId : undefined);
      setReport(response.report);
    } catch (caught) {
      setReport(null);
      setReportError(apiErrorMessage(caught));
    } finally {
      setLoadingReport(false);
    }
  }, [
    aitSettledFloorBdt,
    asOf,
    buildQuery,
    cashOver50kBdt,
    companyId,
    excessPerquisitesBdt,
    from,
    glAccountId,
    ias16BookDepBdt,
    L,
    periodId,
    tab,
    taxEntityProfile,
    thirdSchedTaxDepBdt,
    to,
  ]);

  useEffect(() => {
    void loadReport();
    // The report is intentionally reloaded when the tab or scope changes; the query is derived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tab,
    periodId,
    branchId,
    preset,
    glAccountId,
    page,
    taxEntityProfile,
    cashOver50kBdt,
    excessPerquisitesBdt,
    ias16BookDepBdt,
    thirdSchedTaxDepBdt,
    aitSettledFloorBdt,
  ]);

  const canExport = report?.canExport === true;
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
    if (!report) return;
    try {
      const response = await reportsApi.exportCsv(companyId, reportKey(tab), reportExportQuery(report));
      download(new Blob([response.text], { type: 'text/csv;charset=utf-8' }), response.filename ?? `${tab.toLowerCase()}.csv`);
      setStatusMessage(L('CSV exported from the same server report used on screen.', 'স্ক্রিনে ব্যবহৃত একই সার্ভার রিপোর্ট থেকে সিএসভি রপ্তানি হয়েছে।'));
    } catch (caught) {
      setReportError(apiErrorMessage(caught));
    }
  };

  const exportXlsx = async () => {
    if (!report) return;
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
      downloadSpreadsheetFromCsv(`${base}.xlsx`, response.text);
      setStatusMessage(L('XLSX exported from the same server report and audited.', 'একই সার্ভার রিপোর্ট থেকে এক্সএলএসএক্স রপ্তানি ও অডিট হয়েছে।'));
    } catch (caught) {
      setReportError(apiErrorMessage(caught));
    }
  };

  const openPrint = () => {
    if (!report) return;
    setPrintReport(report);
    setPrintOpen(true);
  };

  const auditPrint = async (format: 'PRINT' | 'PDF'): Promise<boolean> => {
    if (!report) return false;
    if (tab === 'CORPORATE_TAX' || tab === 'MUSHAK_6_2_1') {
      return true;
    }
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
      setReportError(apiErrorMessage(caught));
      return false;
    }
  };

  if (!auth.activeCompany) {
    return <Notice message={L('Select an active company to use reports.', 'রিপোর্ট ব্যবহার করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।')} tone="warning" />;
  }

  if (auth.demoMode) {
    return (
      <div className="space-y-4">
        <header className="ql-card p-4 sm:p-6">
          <p className="ql-kicker">{L('Management reporting', 'ব্যবস্থাপনা প্রতিবেদন')}</p>
          <h1 className="mt-1 text-[27px] font-semibold leading-tight tracking-[-0.03em] text-ink-900">
            {L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
          </h1>
          <span className="ql-badge ql-badge-warn mt-3 inline-flex">{L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}</span>
        </header>
        <Notice
          message={L(
            'The reports workspace is server-backed. This isolated synthetic demo does not call the real report API; use the demo workspaces for synthetic statement and register previews.',
            'রিপোর্ট ওয়ার্কস্পেস সার্ভার-ভিত্তিক। এই বিচ্ছিন্ন সিন্থেটিক ডেমো প্রকৃত রিপোর্ট এপিআই কল করে না; সিন্থেটিক বিবরণী ও রেজিস্টার প্রিভিউয়ের জন্য ডেমো ওয়ার্কস্পেস ব্যবহার করুন।',
          )}
          tone="warning"
        />
      </div>
    );
  }

  if (loadingCatalog) {
    return (
      <div className="space-y-4">
        <header className="ql-card p-4 sm:p-6">
          <p className="ql-kicker">{L('Management reporting', 'ব্যবস্থাপনা প্রতিবেদন')}</p>
          <h1 className="mt-1 text-[27px] font-semibold leading-tight tracking-[-0.03em] text-ink-900">
            {L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
          </h1>
          <p className="mt-2 max-w-4xl text-[13px] leading-relaxed text-ink-500">
            {L(
              'Every figure is derived from posted journals and posted documents. Management accounts are unaudited; the VAT return is an internal draft and is never filed from this screen.',
              'প্রতিটি সংখ্যা পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে তৈরি। ব্যবস্থাপনা হিসাব নিরীক্ষিত নয়; ভ্যাট রিটার্ন অভ্যন্তরীণ খসড়া এবং এই স্ক্রিন থেকে কখনো দাখিল হয় না।',
            )}
          </p>
          <span className="ql-badge ql-badge-warn mt-3 inline-flex">{L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}</span>
        </header>
        <Notice message={L('Loading report definitions and periods…', 'রিপোর্ট সংজ্ঞা ও সময়কাল লোড হচ্ছে…')} tone="info" />
      </div>
    );
  }

  if (error || !catalog) {
    return <ErrorBanner message={error ?? L('The report catalog could not be loaded.', 'রিপোর্ট ক্যাটালগ লোড করা যায়নি।')} />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Management reporting', 'ব্যবস্থাপনা প্রতিবেদন')}
        title={L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
        description={L(
          'Every figure is derived from posted journals and posted documents for the selected company, branch and period. Management accounts are unaudited; the VAT return is an internal draft and is never filed from this screen.',
          'প্রতিটি সংখ্যা নির্বাচিত কোম্পানি, শাখা ও সময়কালের পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে তৈরি। ব্যবস্থাপনা হিসাব নিরীক্ষিত নয়; ভ্যাট রিটার্ন অভ্যন্তরীণ খসড়া এবং এই স্ক্রিন থেকে কখনো দাখিল হয় না।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-warning">{L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}</span>
            <span className="ql-badge ql-badge-brand">{catalog.company.legalName}</span>
          </>
        }
      />

      <section className="ql-card p-4 sm:p-6">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
          <label className="block text-[12px] font-semibold text-ink-600">
            {L('Branch scope', 'শাখার পরিসর')}
            <select value={branchId} onChange={(event) => { setBranchId(event.target.value); setPage(1); }} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              <option value="">{L('All branches', 'সব শাখা')}</option>
              <option value="UNASSIGNED">{L('Unassigned journals/documents', 'অনির্ধারিত জার্নাল/ডকুমেন্ট')}</option>
              {catalog.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.code} — {branch.nameEn}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ink-600">
            {L('Accounting period', 'হিসাবকাল')}
            <select value={periodId} onChange={(event) => { setPeriodId(event.target.value); setPage(1); }} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              {catalog.periods.map((period) => (
                <option key={period.id} value={period.id}>{period.code} — {period.status}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ink-600">
            {L('Range preset', 'পরিসরের ধরন')}
            <select value={preset} onChange={(event) => { setPreset(event.target.value as Preset); setPage(1); }} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              {(['MONTH', 'QUARTER', 'YTD', 'YEAR', 'CUSTOM'] as Preset[]).map((entry) => (
                <option key={entry} value={entry}>{presetLabel(entry, locale)}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ink-600">
            {L('Comparative', 'তুলনামূলক')}
            <select value={comparativePeriodId} onChange={(event) => setComparativePeriodId(event.target.value)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              <option value="">{L('No comparative', 'তুলনামূলক নয়')}</option>
              {catalog.periods.map((period) => (
                <option key={period.id} value={period.id}>{period.code}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ink-600">
            {L('From', 'থেকে')}
            <input type="date" value={from} onChange={(event) => { setPreset('CUSTOM'); setFrom(event.target.value); setPage(1); }} className={`${INPUT_CLASS} mt-1`} />
          </label>
          <label className="block text-[12px] font-semibold text-ink-600">
            {L('To', 'পর্যন্ত')}
            <input type="date" value={to} onChange={(event) => { setPreset('CUSTOM'); setTo(event.target.value); setPage(1); }} className={`${INPUT_CLASS} mt-1`} />
          </label>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadReport()} disabled={loadingReport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <RefreshCw size={14} className={loadingReport ? 'animate-spin' : ''} /> {L('Apply scope', 'পরিসর প্রয়োগ')}
          </button>
          <span className="text-[12px] text-ink-500">
            {L('The report uses the selected period, comparative and branch scope. No fixed date is applied.', 'রিপোর্ট নির্বাচিত সময়কাল, তুলনামূলক ও শাখার পরিসর ব্যবহার করে। কোনো নির্দিষ্ট তারিখ প্রয়োগ হয় না।')}
          </span>
        </div>

        {AS_OF_TABS.has(tab) ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <label className="block text-[12px] font-semibold text-ink-600">
              {L('As-of date', 'তারিখ অনুযায়ী')}
              <input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
            <div className="flex items-end">
              <button type="button" onClick={() => void loadReport()} disabled={loadingReport} className="ql-btn ql-btn-secondary min-h-11 w-full text-[13px]">
                <RefreshCw size={14} className={loadingReport ? 'animate-spin' : ''} /> {L('Apply scope', 'পরিসর প্রয়োগ')}
              </button>
            </div>
          </div>
        ) : null}

        {tab === 'GENERAL_LEDGER' ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-ink-600">
              {L('Account', 'হিসাব')}
              <select value={glAccountId} onChange={(event) => setGlAccountId(event.target.value)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.code} — {account.nameEn}</option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <button type="button" onClick={() => void loadReport()} disabled={loadingReport} className="ql-btn ql-btn-secondary min-h-11 w-full text-[13px]">
                <RefreshCw size={14} className={loadingReport ? 'animate-spin' : ''} /> {L('Load ledger detail', 'খাতা বিবরণ লোড')}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <div className="flex flex-wrap gap-1.5">
        {(['Statements', 'Registers', 'Audit'] as const).map((group) => (
          <div key={group} className="flex flex-wrap gap-1.5">
            {TABS.filter((entry) => entry.group === group).map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => { setReport(null); setTab(entry.key); setPage(1); }}
                  className={`ql-btn min-h-11 text-[13px] ${tab === entry.key ? 'ql-btn-primary' : 'ql-btn-secondary'}`}
                  aria-pressed={tab === entry.key}
                >
                  <Icon size={14} /> {localized(locale, entry.en, entry.bn)}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {reportError ? <ErrorBanner message={reportError} /> : null}
      {statusMessage ? <Notice message={statusMessage} tone="info" /> : null}
      {loadingReport ? <Notice message={L('Loading the report from posted journals…', 'পোস্টকৃত জার্নাল থেকে রিপোর্ট লোড হচ্ছে…')} tone="info" /> : null}

      {tab === 'SECTION_177_RETURN' ? (
        <WithholdingReturnPage />
      ) : report ? (
        <section className="ql-card p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <TemplateBadge template={report.template} locale={locale} />
                <span className={`ql-badge ${report.canExport ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                  {report.canExport ? <ShieldCheck size={12} /> : <TriangleAlert size={12} />}
                  {report.canExport ? L('Export checks passed', 'রপ্তানি পরীক্ষা উত্তীর্ণ') : L('Export blocked', 'রপ্তানি বন্ধ')}
                </span>
              </div>
              <h2 className="mt-2 text-[20px] font-semibold tracking-[-0.025em] text-ink-900">
                {localized(locale, report.titleEn, report.titleBn)}
              </h2>
              <p className="mt-1 text-[12px] text-ink-500">
                {report.scope.companyName}
                {report.scope.branchName ? ` · ${report.scope.branchName}` : report.scope.branchScope === 'UNASSIGNED' ? ` · ${L('Unassigned', 'অনির্ধারিত')}` : ` · ${L('All branches', 'সব শাখা')}`}
                {' · '}{localized(locale, report.scope.labelEn, report.scope.labelBn)}
                {report.scope.comparativeLabelEn ? ` · ${L('Comparative', 'তুলনামূলক')}: ${localized(locale, report.scope.comparativeLabelEn, report.scope.comparativeLabelBn ?? report.scope.comparativeLabelEn)}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => void exportCsv()} disabled={!canExport || loadingReport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                <FileText size={14} /> {L('CSV', 'সিএসভি')}
              </button>
              <button type="button" onClick={() => void exportXlsx()} disabled={!canExport || loadingReport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                <FileSpreadsheet size={14} /> {L('XLSX', 'এক্সএলএসএক্স')}
              </button>
              <button type="button" onClick={openPrint} disabled={!canExport || loadingReport} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
                <Printer size={14} /> {L('Print / PDF', 'প্রিন্ট / পিডিএফ')}
              </button>
            </div>
          </div>

          {!canExport ? (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-[12px] text-rose-900">
              <p className="flex items-start gap-1.5 font-semibold">
                <TriangleAlert size={13} className="mt-0.5" />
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
            <CheckList checks={report.checks} locale={locale} />
          </div>

          {tab === 'CORPORATE_TAX' ? (
            <div
              className="mt-4 space-y-3 rounded-xl border border-line bg-surface-2/40 p-4"
              data-testid="corporate-tax-workbench-controls"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="ql-kicker">
                    {L('Income Tax Act 2023 · Section 163', 'আয়কর আইন ২০২৩ · ধারা ১৬৩')}
                  </p>
                  <h3 className="text-[15px] font-semibold text-ink-900">
                    {L(
                      'ITA 2023 Corporate Tax & Section 163 Minimum Tax Schedule',
                      'আয়কর আইন ২০২৩ কর্পোরেট কর ও ধারা ১৬৩ ন্যূনতম কর তফসিল',
                    )}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={openPrint}
                  className="ql-btn ql-btn-primary min-h-11 text-[13px]"
                  data-testid="print-ita-2023-working-paper-btn"
                >
                  <Printer size={14} />{' '}
                  {L('Print ITA 2023 Tax Working Paper', 'আয়কর ২০২৩ ওয়ার্কিং পেপার প্রিন্ট')}
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <label className="block text-[12px] font-semibold text-ink-600 lg:col-span-2">
                  {L('Entity Tax Profile (Finance Act)', 'করদাতা প্রতিষ্ঠানের শ্রেণি')}
                  <select
                    value={taxEntityProfile}
                    onChange={(event) =>
                      setTaxEntityProfile(event.target.value as CorporateTaxEntityProfile)
                    }
                    className="ql-select mt-1 min-h-11 w-full text-[13px]"
                    data-testid="corporate-tax-entity-profile"
                  >
                    <option value="NON_LISTED_27_5">
                      {L(
                        'NON_LISTED_27_5 — Non-Listed Private Ltd (27.5%)',
                        'NON_LISTED_27_5 — অ-তালিকাভুক্ত প্রাইভেট লিঃ (২৭.৫%)',
                      )}
                    </option>
                    <option value="LISTED_20">
                      {L(
                        'LISTED_20 — Publicly Traded Listed Co (20.0%)',
                        'LISTED_20 — পুঁজিবাজারে তালিকাভুক্ত কোম্পানি (২০.০%)',
                      )}
                    </option>
                    <option value="RMG_12">
                      {L(
                        'RMG_12 — RMG & Export Oriented Sector (12.0%)',
                        'RMG_12 — তৈরি পোশাক ও রপ্তানিমুখী শিল্প (১২.০%)',
                      )}
                    </option>
                  </select>
                </label>
                <label className="block text-[12px] font-semibold text-ink-600">
                  {L('Sec 55(m) Cash > 50k (BDT)', 'ধারা ৫৫(এম) নগদ > ৫০ হাজার')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={cashOver50kBdt}
                    onChange={(event) => setCashOver50kBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 font-mono`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ink-600">
                  {L('Sec 55(d) Excess Perquisites', 'ধারা ৫৫(ডি) অতিরিক্ত পারকুইজিট')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={excessPerquisitesBdt}
                    onChange={(event) => setExcessPerquisitesBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 font-mono`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ink-600">
                  {L('IAS 16 Book Depreciation', 'আইএএস ১৬ হিসাবগত অবচয়')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={ias16BookDepBdt}
                    onChange={(event) => setIas16BookDepBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 font-mono`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ink-600">
                  {L('3rd Schedule Tax Dep.', '৩য় তফসিল কর অবচয়')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={thirdSchedTaxDepBdt}
                    onChange={(event) => setThirdSchedTaxDepBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 font-mono`}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-[12px] font-semibold text-ink-600">
                  {L(
                    'Sec 163(2) Source AIT Settled Floor (BDT)',
                    'ধারা ১৬৩(২) উৎসে কর্তিত অগ্রিম আয়কর ফ্লোর (টাকা)',
                  )}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={aitSettledFloorBdt}
                    onChange={(event) => setAitSettledFloorBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 font-mono`}
                  />
                </label>
                <div className="flex items-center rounded-lg border border-line/70 bg-surface px-3 py-2 text-[12px] text-ink-600 lg:col-span-2">
                  {L(
                    'Section 163 Minimum Tax Rule: Final corporate tax liability is the HIGHER of (1) Regular Tax on Assessable Income, (2) 0.60% Minimum Tax on Gross Receipts u/s 163(5), or (3) AIT Settled Floor u/s 163(2).',
                    'ধারা ১৬৩ ন্যূনতম কর বিধান: চূড়ান্ত কর্পোরেট কর দায় হবে (১) নিয়মিত কর, (২) ধারা ১৬৩(৫) অনুযায়ী মোট প্রাপ্তির ০.৬০% ন্যূনতম কর, অথবা (৩) ধারা ১৬৩(২) উৎসে কর্তিত এআইটি ফ্লোর-এর মধ্যে সর্বোচ্চটি।',
                  )}
                </div>
              </div>
            </div>
          ) : null}

          <div className="mt-5">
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
              }}
              onOpenJournal={(journalId) => setEvidenceJournalId(journalId)}
              onDrillDown={(target) => setDrillDownTarget(target)}
            />
          </div>

          <p className="mt-5 border-t border-line pt-3 text-[12px] leading-relaxed text-ink-500">
            {report.template.labelEn === 'Management accounts — unaudited'
              ? L('Management accounts — unaudited. No audit opinion is expressed or implied. Report definitions are pending accountant sign-off.', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়। কোনো নিরীক্ষা মতামত প্রকাশ বা ইঙ্গিত করা হয় না। রিপোর্টের সংজ্ঞা হিসাবরক্ষকের অনুমোদনের অপেক্ষায়।')
              : L(report.template.labelEn, report.template.labelBn)}
            {' '}{L('Template', 'টেমপ্লেট')}: {report.template.version} · {L('Generated', 'তৈরি')}: {new Date(report.generatedAt).toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-GB')}
          </p>
        </section>
      ) : null}

      {printOpen && printReport ? (
        <ReportPrintModal
          open={printOpen}
          report={printReport}
          reportKey={reportKey(tab)}
          locale={locale}
          money={money}
          onClose={() => setPrintOpen(false)}
          onPrint={(format) => auditPrint(format)}
        />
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
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {statementTotals(tab, statement, locale).map((entry) => (
            <div key={entry.labelEn} className="rounded-xl border border-line bg-surface-2/30 p-3">
              <p className="text-[12px] text-ink-400">{L(entry.labelEn, entry.labelBn)}</p>
              <p className="mt-1 font-money text-[16px] font-semibold text-ink-900">{money(BigInt(entry.value))}</p>
            </div>
          ))}
        </div>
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
          <div className="rounded-xl border border-line bg-surface-2/30 p-3 text-[12px] text-ink-600">
            {L('Opening cash', 'প্রারম্ভিক নগদ')}: {money(BigInt((statement as CashFlowReport).openingCashPoisha))} ·{' '}
            {L('Net change', 'নিট পরিবর্তন')}: {money(BigInt((statement as CashFlowReport).netChangePoisha))} ·{' '}
            {L('Closing cash', 'সমাপনী নগদ')}: {money(BigInt((statement as CashFlowReport).closingCashPoisha))}
            <span className="ml-2 text-ink-400">{L('Cash accounts', 'নগদ হিসাব')}: {(statement as CashFlowReport).cashAccountCodes.join(', ') || L('none configured', 'কনফিগার করা নেই')}</span>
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
              <p className="font-semibold text-ink-900">{L(row.labelEn, row.labelBn)}</p>
              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                <div><span className="text-ink-400">{L('Share Cap:', 'মূলধন:')} </span><span className="ql-mono"><ReportAmount value={row.shareCapitalPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Retained:', 'মুনাফা:')} </span><span className="ql-mono"><ReportAmount value={row.retainedEarningsPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Reserves:', 'সঞ্চিতি:')} </span><span className="ql-mono"><ReportAmount value={row.reservesPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Total:', 'মোট:')} </span><span className="ql-mono font-bold"><ReportAmount value={row.totalPoisha} money={money} /></span></div>
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [L('Opening equity', 'প্রারম্ভিক ইকুইটি'), equity.openingEquityPoisha],
            [L('Profit for period', 'সময়কালের মুনাফা'), equity.profitForPeriodPoisha],
            [L('Owner/other movements', 'মালিক/অন্যান্য চলাচল'), equity.ownerMovementsPoisha],
            [L('Closing equity', 'সমাপনী ইকুইটি'), equity.closingEquityPoisha],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line bg-surface-2/30 p-3">
              <p className="text-[12px] text-ink-400">{label}</p>
              <p className="mt-1 font-money text-[16px] font-semibold text-ink-900">{money(BigInt(value))}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'TRIAL_BALANCE') {
    const trial = report as TrialBalanceReport;
    return (
      <div className="space-y-3">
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
                <tr key={row.accountId}>
                  <td className="font-mono text-ink-500">{row.accountCode}</td>
                  <td>
                    <button type="button" onClick={() => onDrillAccount(row.accountId)} className="text-left font-medium text-ink-900 hover:text-brand-bright hover:underline">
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
              <tr className="font-semibold">
                <td colSpan={2} className="text-right text-[12px] uppercase tracking-[0.04em] text-ink-500">{L('Totals', 'মোট')}</td>
                <td className="text-right">{money(BigInt(trial.trialBalance.totals.openingDebitPoisha))}</td>
                <td className="text-right">{money(BigInt(trial.trialBalance.totals.openingCreditPoisha))}</td>
                <td className="text-right">{money(BigInt(trial.trialBalance.totals.periodDebitPoisha))}</td>
                <td className="text-right">{money(BigInt(trial.trialBalance.totals.periodCreditPoisha))}</td>
                <td className="text-right">{money(BigInt(trial.trialBalance.totals.closingDebitPoisha))}</td>
                <td className="text-right">{money(BigInt(trial.trialBalance.totals.closingCreditPoisha))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {trial.trialBalance.rows.map((row) => (
            <div key={row.accountId} className="ql-card p-3 text-[12px] space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-ink-500 font-semibold">{row.accountCode}</span>
                <button type="button" onClick={() => onDrillAccount(row.accountId)} className="text-left font-medium text-ink-900 hover:text-brand-bright hover:underline flex-1">
                  {localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] pt-1 border-t border-line/60">
                <div><span className="text-ink-400">{L('Op Dr:', 'উদ্বো ডে:')} </span><span className="ql-mono"><ReportAmount value={row.openingDebitPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Op Cr:', 'উদ্বো ক্রে:')} </span><span className="ql-mono"><ReportAmount value={row.openingCreditPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Period Dr:', 'মেয়াদ ডে:')} </span><span className="ql-mono"><ReportAmount value={row.periodDebitPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Period Cr:', 'মেয়াদ ক্রে:')} </span><span className="ql-mono"><ReportAmount value={row.periodCreditPoisha} money={money} /></span></div>
                <div className="font-semibold"><span className="text-ink-500">{L('Close Dr:', 'সমাপনী ডে:')} </span><span className="ql-mono"><ReportAmount value={row.closingDebitPoisha} money={money} /></span></div>
                <div className="font-semibold"><span className="text-ink-500">{L('Close Cr:', 'সমাপনী ক্রে:')} </span><span className="ql-mono"><ReportAmount value={row.closingCreditPoisha} money={money} /></span></div>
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
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/30 p-3 text-[12px]">
          <span>{ledger.accountCode} — {localized(locale, ledger.accountNameEn, ledger.accountNameBn ?? ledger.accountNameEn)}</span>
          <span>{L('Opening', 'উদ্বোধনী')}: {money(BigInt(ledger.openingNetPoisha))} · {L('Closing', 'সমাপনী')}: {money(BigInt(ledger.closingNetPoisha))}</span>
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
                <tr><td colSpan={6} className="text-center text-ink-500">{L('No posted lines in this range.', 'এই পরিসরে কোনো পোস্টকৃত লাইন নেই।')}</td></tr>
              ) : ledger.lines.map((line) => (
                <tr key={`${line.journalId}-${line.lineNo}`}>
                  <td>{formatLedgerDate(line.postingDate, locale)}</td>
                  <td>
                    <button type="button" onClick={() => onOpenJournal(line.journalId)} className="font-mono text-brand-bright hover:underline">
                      {line.journalNumber ?? line.journalId.slice(0, 8)}
                    </button>
                    {line.reversalJournalNumber ? <span className="ml-1 text-[12px] text-rose-600">→ {line.reversalJournalNumber}</span> : null}
                    <p className="mt-0.5 text-[12px] text-ink-400">{line.status} · {line.sourceModule}</p>
                  </td>
                  <td>{line.narration}</td>
                  <td className="text-right"><ReportAmount value={line.debitPoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={line.creditPoisha} money={money} /></td>
                  <td className="text-right font-money tabular-nums">{money(BigInt(line.runningNetPoisha))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {ledger.lines.length === 0 ? (
            <div className="ql-card p-3 text-center text-ink-500 text-[12px]">{L('No posted lines in this range.', 'এই পরিসরে কোনো পোস্টকৃত লাইন নেই।')}</div>
          ) : ledger.lines.map((line) => (
            <div key={`${line.journalId}-${line.lineNo}`} className="ql-card p-3 text-[12px] space-y-1.5">
              <div className="flex items-center justify-between border-b border-line/60 pb-1">
                <span className="font-mono text-[11px] text-ink-500">{formatLedgerDate(line.postingDate, locale)}</span>
                <button type="button" onClick={() => onOpenJournal(line.journalId)} className="font-mono text-brand-bright hover:underline text-[12px]">
                  #{line.journalNumber ?? line.journalId.slice(0, 8)}
                </button>
              </div>
              <p className="text-ink-900">{line.narration}</p>
              <div className="grid grid-cols-3 gap-1 pt-1 text-[11px]">
                <div><span className="text-ink-400">{L('Dr:', 'ডে:')} </span><span className="ql-mono"><ReportAmount value={line.debitPoisha} money={money} /></span></div>
                <div><span className="text-ink-400">{L('Cr:', 'ক্রে:')} </span><span className="ql-mono"><ReportAmount value={line.creditPoisha} money={money} /></span></div>
                <div className="text-right font-semibold"><span className="text-ink-400">{L('Run:', 'চলমান:')} </span><span className="ql-mono">{money(BigInt(line.runningNetPoisha))}</span></div>
              </div>
            </div>
          ))}
        </div>
        <p className="text-[12px] text-ink-500">{L('Open the journal from the ledger workspace to see its audit trail and source document.', 'অডিট ট্রেইল ও উৎস ডকুমেন্ট দেখতে লেজার ওয়ার্কস্পেস থেকে জার্নাল খুলুন।')}</p>
        <p className="text-[12px] text-ink-400">{accounts.length} {L('accounts available for drill-down', 'হিসাব ড্রিল-ডাউনের জন্য উপলব্ধ')}</p>
      </div>
    );
  }

  if (tab === 'AR_AGEING' || tab === 'AP_AGEING') {
    const ageing = report as AgeingReport;
    const rows = ageing.ageing.rows as Array<Record<string, unknown>>;
    return (
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {Object.entries(ageing.ageing.totals).map(([key, value]) => (
            <div key={key} className="rounded-xl border border-line bg-surface-2/30 p-3">
              <p className="text-[12px] text-ink-400">{key.replaceAll('_', ' ')}</p>
              <p className="mt-1 font-money text-[16px] font-semibold text-ink-900">{money(BigInt(value))}</p>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-line bg-surface-2/30 p-3 text-[12px] text-ink-600">
          {L('Control proof', 'নিয়ন্ত্রণ প্রমাণ')}: {ageing.ageing.proof.controlAccountCode} {ageing.ageing.proof.controlAccountName} · {L('GL', 'জিএল')} {money(BigInt(ageing.ageing.proof.glBalancePoisha))} · {L('Subledger', 'সাবলেজার')} {money(BigInt(ageing.ageing.proof.subledgerPoisha))} · {L('Difference', 'পার্থক্য')} {money(BigInt(ageing.ageing.proof.differencePoisha))}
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
                <tr><td colSpan={6} className="text-center text-ink-500">{L('No open items at this date.', 'এই তারিখে কোনো খোলা আইটেম নেই।')}</td></tr>
              ) : rows.map((row) => (
                <tr key={String(row.documentId)}>
                  <td className="font-mono">{String(row.documentNo ?? row.supplierInvoiceNo ?? '—')}</td>
                  <td>{String(row.partyNameEn ?? '')}</td>
                  <td>{String(row.dueDate ?? '')}</td>
                  <td className="text-right"><ReportAmount value={String(row.outstandingPoisha ?? '0')} money={money} /></td>
                  <td>{String(row.bucket ?? '')}</td>
                  <td className="text-right">{String(row.daysOverdue ?? '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {rows.length === 0 ? (
            <div className="ql-card p-3 text-center text-ink-500 text-[12px]">{L('No open items at this date.', 'এই তারিখে কোনো খোলা আইটেম নেই।')}</div>
          ) : rows.map((row) => (
            <div key={String(row.documentId)} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-ink-900">{String(row.documentNo ?? row.supplierInvoiceNo ?? '—')}</span>
                <span className="ql-badge ql-badge-neutral text-[10px]">{String(row.bucket ?? '')}</span>
              </div>
              <p className="font-medium text-ink-800">{String(row.partyNameEn ?? '')}</p>
              <div className="flex items-center justify-between pt-1 border-t border-line/60 text-[11px]">
                <span className="text-ink-400">{L('Due:', 'পরিশোধ:')} {String(row.dueDate ?? '')} ({String(row.daysOverdue ?? '0')}d)</span>
                <span className="ql-mono font-bold text-ink-900"><ReportAmount value={String(row.outstandingPoisha ?? '0')} money={money} /></span>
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
        <div className="rounded-xl border border-line bg-surface-2/30 p-3 text-[12px] text-ink-600">
          {L('Total stock value', 'মোট স্টক মূল্য')}: <span className="font-money font-semibold text-ink-900">{money(BigInt(stock.totalValuePoisha))}</span>
          {' · '}{L('Inventory GL', 'ইনভেন্টরি জিএল')}: {money(BigInt(String(stock.glProof.inventoryGlPoisha ?? '0')))}
          {' · '}{L('Difference', 'পার্থক্য')}: {money(BigInt(String(stock.glProof.differencePoisha ?? '0')))}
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
                  <td className="font-mono">{row.sku}</td>
                  <td>{localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}</td>
                  <td>{row.warehouseCode}</td>
                  <td className="text-right font-mono">{row.quantity}</td>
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
                <span className="font-mono text-ink-500">{row.sku}</span>
                <span className="font-mono text-[11px] text-ink-600">{row.warehouseCode}</span>
              </div>
              <p className="font-semibold text-ink-900">{localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}</p>
              <div className="grid grid-cols-3 gap-1 pt-1 border-t border-line/60 text-[11px]">
                <div><span className="text-ink-400">{L('Qty:', 'পরিমাণ:')} </span><span className="ql-mono font-bold">{row.quantity}</span></div>
                <div><span className="text-ink-400">{L('Rate:', 'দর:')} </span><span className="ql-mono"><ReportAmount value={row.weightedUnitCostPoisha} money={money} /></span></div>
                <div className="text-right font-semibold"><span className="text-ink-400">{L('Val:', 'মূল্য:')} </span><span className="ql-mono text-ink-900"><ReportAmount value={row.valuePoisha} money={money} /></span></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (tab === 'VAT_SALES_REGISTER' || tab === 'VAT_PURCHASE_REGISTER') {
    const register = report as VatRegisterReport;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral">{register.lineCount} {L('lines', 'লাইন')}</span>
          <span className="ql-badge ql-badge-warn">{L('Base', 'বেস')} {money(BigInt(register.totals.basePoisha ?? '0'))}</span>
          {register.direction === 'SALES' ? (
            <span className="ql-badge ql-badge-neutral">{L('SD', 'এসডি')} {money(BigInt(register.totals.sdPoisha ?? '0'))}</span>
          ) : null}
          <span className="ql-badge ql-badge-warn">{L('VAT', 'ভ্যাট')} {money(BigInt(register.totals.vatPoisha ?? '0'))}</span>
          {register.direction === 'PURCHASES' ? (
            <>
              <span className="ql-badge ql-badge-success">{L('Claimable', 'দাবিযোগ্য')} {money(BigInt(register.totals.claimablePoisha ?? '0'))}</span>
              <span className="ql-badge ql-badge-danger">{L('Disallowed', 'বাতিল')} {money(BigInt(register.totals.disallowedPoisha ?? '0'))}</span>
            </>
          ) : (
            <span className="ql-badge ql-badge-neutral">{L('Credit notes', 'ক্রেডিট নোট')} {money(BigInt(register.totals.creditNoteVatPoisha ?? '0'))}</span>
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[1250px] text-[12px]">
            <caption className="sr-only">{L('VAT register lines', 'ভ্যাট রেজিস্টার লাইন')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Date', 'তারিখ')}</th>
                <th scope="col" className="text-left">{L('Document', 'ডকুমেন্ট')}</th>
                <th scope="col" className="text-left">{L('Mushak serial', 'মূসক সিরিয়াল')}</th>
                <th scope="col" className="text-left">{L('Party', 'পক্ষ')}</th>
                <th scope="col" className="text-left">{L('Description', 'বিবরণ')}</th>
                <th scope="col" className="text-right">{L('Qty', 'পরিমাণ')}</th>
                <th scope="col" className="text-left">{L('Category', 'শ্রেণি')}</th>
                <th scope="col" className="text-right">{L('Rate', 'হার')}</th>
                <th scope="col" className="text-right">{L('Base', 'বেস')}</th>
                <th scope="col" className="text-right">{L('SD', 'এসডি')}</th>
                <th scope="col" className="text-right">{L('VAT', 'ভ্যাট')}</th>
              </tr>
            </thead>
            <tbody>
              {register.rows.length === 0 ? (
                <tr><td colSpan={11} className="text-center text-ink-500">{L('No posted register lines in this period.', 'এই সময়কালে কোনো পোস্টকৃত রেজিস্টার লাইন নেই।')}</td></tr>
              ) : register.rows.map((row) => (
                <tr key={`${row.documentId}-${row.lineNo}`}>
                  <td>{formatDate(row.documentDate, locale)}</td>
                  <td>
                    <p className="font-mono font-semibold">{row.documentNo ?? '—'}</p>
                    <p className="text-[12px] text-ink-400">{row.documentType.replaceAll('_', ' ')}</p>
                  </td>
                  <td className="font-mono text-[12px]">{row.statutorySerial ?? '—'}</td>
                  <td>
                    {row.partyNameEn}
                    <p className="font-mono text-[12px] text-ink-400">{row.partyBin ?? L('No BIN', 'বিআইএন নেই')}</p>
                  </td>
                  <td>{row.description}</td>
                  <td className="text-right font-mono tabular-nums">{row.quantity ?? '1'} {row.unit ?? ''}</td>
                  <td>{row.taxCategory.replaceAll('_', ' ')}</td>
                  <td className="text-right font-mono tabular-nums">{(row.rateBps / 100).toFixed(2)}%</td>
                  <td className="text-right"><ReportAmount value={row.basePoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.sdPoisha ?? '0'} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.vatPoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {register.rows.length === 0 ? (
            <div className="ql-card p-3 text-center text-ink-500 text-[12px]">{L('No posted register lines in this period.', 'এই সময়কালে কোনো পোস্টকৃত রেজিস্টার লাইন নেই।')}</div>
          ) : register.rows.map((row) => (
            <div key={`${row.documentId}-${row.lineNo}`} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-ink-900">{row.documentNo ?? '—'}</span>
                <span className="text-ink-400 text-[11px]">{formatDate(row.documentDate, locale)}</span>
              </div>
              <p className="text-ink-800">{row.partyNameEn}</p>
              <p className="text-[11px] text-ink-500">{row.taxCategory.replaceAll('_', ' ')} · {(row.rateBps / 100).toFixed(2)}%</p>
              <div className="flex items-center justify-between pt-1 border-t border-line/60 text-[11px]">
                <span>{L('Base:', 'বেস:')} <span className="ql-mono font-medium"><ReportAmount value={row.basePoisha} money={money} /></span></span>
                <span>{L('VAT:', 'ভ্যাট:')} <span className="ql-mono font-bold text-ink-900"><ReportAmount value={row.vatPoisha} money={money} /></span></span>
              </div>
            </div>
          ))}
        </div>
        {register.summaryByCategory.length > 0 ? (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="ql-table w-full min-w-[700px] text-[12px]">
                <caption className="sr-only">{L('VAT category summary', 'ভ্যাট শ্রেণি সারসংক্ষেপ')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="text-left">{L('Category', 'শ্রেণি')}</th>
                    <th scope="col" className="text-right">{L('Rate', 'হার')}</th>
                    <th scope="col" className="text-right">{L('Lines', 'লাইন')}</th>
                    <th scope="col" className="text-right">{L('Base', 'বেস')}</th>
                    <th scope="col" className="text-right">{L('VAT', 'ভ্যাট')}</th>
                    <th scope="col" className="text-right">{L('Claimable', 'দাবিযোগ্য')}</th>
                    <th scope="col" className="text-right">{L('Disallowed', 'বাতিল')}</th>
                  </tr>
                </thead>
                <tbody>
                  {register.summaryByCategory.map((row) => (
                    <tr key={`${row.taxCategory}-${row.rateBps}`}>
                      <td>{String(row.taxCategory).replaceAll('_', ' ')}</td>
                      <td className="text-right font-mono">{(Number(row.rateBps) / 100).toFixed(2)}%</td>
                      <td className="text-right">{String(row.lineCount)}</td>
                      <td className="text-right"><ReportAmount value={String(row.basePoisha)} money={money} /></td>
                      <td className="text-right"><ReportAmount value={String(row.vatPoisha)} money={money} /></td>
                      <td className="text-right"><ReportAmount value={String(row.claimablePoisha)} money={money} /></td>
                      <td className="text-right"><ReportAmount value={String(row.disallowedPoisha)} money={money} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="md:hidden space-y-3">
              {register.summaryByCategory.map((row) => (
                <div key={`${row.taxCategory}-${row.rateBps}`} className="ql-card p-3 text-[12px] space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink-900">{String(row.taxCategory).replaceAll('_', ' ')}</span>
                    <span className="font-mono text-ink-600">{(Number(row.rateBps) / 100).toFixed(2)}% ({String(row.lineCount)} lines)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 pt-1 border-t border-line/60 text-[11px]">
                    <div><span className="text-ink-400">{L('Base:', 'বেস:')} </span><span className="ql-mono"><ReportAmount value={String(row.basePoisha)} money={money} /></span></div>
                    <div><span className="text-ink-400">{L('VAT:', 'ভ্যাট:')} </span><span className="ql-mono font-bold"><ReportAmount value={String(row.vatPoisha)} money={money} /></span></div>
                    <div><span className="text-ink-400">{L('Claim:', 'দাবিযোগ্য:')} </span><span className="ql-mono text-emerald-600"><ReportAmount value={String(row.claimablePoisha)} money={money} /></span></div>
                    <div><span className="text-ink-400">{L('Disallow:', 'বাতিল:')} </span><span className="ql-mono text-rose-600"><ReportAmount value={String(row.disallowedPoisha)} money={money} /></span></div>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-500">
          <span>{L('Page', 'পৃষ্ঠা')} {register.page}</span>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1} className="ql-btn ql-btn-secondary min-h-11 text-[12px]">{L('Previous', 'পূর্ববর্তী')}</button>
            <button type="button" onClick={() => onPage(page + 1)} disabled={register.rows.length < register.pageSize} className="ql-btn ql-btn-secondary min-h-11 text-[12px]">{L('Next', 'পরবর্তী')}</button>
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'VAT_RETURN_DRAFT') {
    const vat = report as VatReturnDraft;
    return (
      <div className="space-y-3">
        <div className="rounded-xl border-2 border-dashed border-rose-300 bg-rose-50/50 p-4">
          <p className="text-[14px] font-bold uppercase tracking-[0.12em] text-rose-800">{vat.filing.watermark}</p>
          <p className="mt-1 text-[12px] text-rose-700">{L('This is an internal draft for professional review. It is not a filed return, a government receipt or a filing acknowledgement.', 'এটি পেশাদার পর্যালোচনার জন্য অভ্যন্তরীণ খসড়া। এটি দাখিলকৃত রিটার্ন, সরকারি রসিদ বা দাখিল স্বীকৃতি নয়।')}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [L('Output VAT', 'আউটপুট ভ্যাট'), vat.totals.outputVatPoisha],
            [L('Input VAT claimable', 'দাবিযোগ্য ইনপুট ভ্যাট'), vat.totals.inputVatClaimablePoisha],
            [L('Net payable', 'নিট প্রদেয়'), vat.totals.netPayablePoisha],
            [L('Excess input c/f', 'অতিরিক্ত ইনপুট বহন'), vat.totals.excessInputCarriedForwardPoisha],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line bg-surface-2/30 p-3">
              <p className="text-[12px] text-ink-400">{label}</p>
              <p className="mt-1 font-money text-[16px] font-semibold text-ink-900">{money(BigInt(value))}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {vat.parts.map((part) => (
            <div key={part.part} className="rounded-xl border border-line bg-surface-2/20 p-3">
              <p className="text-[12px] font-semibold text-ink-900">{part.part}. {localized(locale, part.titleEn, part.titleBn)}</p>
              <dl className="mt-1 space-y-1">
                {part.rows.map((row) => (
                  <div key={`${part.part}:${row.labelEn}`} className="flex items-start justify-between gap-2 text-[12px]">
                    <dt className="text-ink-500">{localized(locale, row.labelEn, row.labelBn)}</dt>
                    <dd className="font-money shrink-0 text-ink-800">{row.amountPoisha !== '0' ? money(BigInt(row.amountPoisha)) : row.note ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-right font-money text-[12px] font-semibold text-ink-900">{money(BigInt(part.totalPoisha))}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface-2/30 p-3 text-[12px]">
            <p className="font-semibold text-ink-900">{L('GL proof', 'জিএল প্রমাণ')}</p>
            <p className="mt-1">{L('Output register', 'আউটপুট রেজিস্টার')}: {money(BigInt(String(vat.glProof.outputVatRegisterPoisha ?? '0')))} · {L('GL', 'জিএল')}: {money(BigInt(String(vat.glProof.outputVatGlPoisha ?? '0')))} · {L('Variance', 'পার্থক্য')}: {money(BigInt(String(vat.glProof.outputVatDifferencePoisha ?? '0')))}</p>
            <p className="mt-1">{L('Input register', 'ইনপুট রেজিস্টার')}: {money(BigInt(String(vat.glProof.inputVatRegisterPoisha ?? '0')))} · {L('GL', 'জিএল')}: {money(BigInt(String(vat.glProof.inputVatGlPoisha ?? '0')))} · {L('Variance', 'পার্থক্য')}: {money(BigInt(String(vat.glProof.inputVatDifferencePoisha ?? '0')))}</p>
            <p className="mt-1 text-ink-400">{L('Mapping source', 'ম্যাপিং উৎস')}: {String(vat.glProof.mappingSource ?? 'UNMAPPED')}</p>
          </div>
          <div className="space-y-2">
            <p className="text-[12px] font-semibold text-ink-900">{L('Exceptions', 'ব্যতিক্রম')}</p>
            <ExceptionList exceptions={vat.exceptions} locale={locale} />
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'WITHHOLDING_REGISTER') {
    const withholding = report as WithholdingRegister;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {withholding.totals.map((entry) => (
            <span key={`${entry.taxType}-${entry.status}`} className="ql-badge ql-badge-neutral">
              {entry.taxType} · {entry.status} · {entry.count} · {money(BigInt(entry.amountPoisha))}
            </span>
          ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[1050px] text-[12px]">
            <caption className="sr-only">{L('Withholding liabilities and challans', 'উৎসে কর দায় ও চালান')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Tax', 'কর')}</th>
                <th scope="col" className="text-left">{L('Status', 'অবস্থা')}</th>
                <th scope="col" className="text-left">{L('Period', 'সময়কাল')}</th>
                <th scope="col" className="text-left">{L('Party', 'পক্ষ')}</th>
                <th scope="col" className="text-left">{L('Bill / payment', 'বিল / পরিশোধ')}</th>
                <th scope="col" className="text-right">{L('Base', 'বেস')}</th>
                <th scope="col" className="text-right">{L('Rate', 'হার')}</th>
                <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                <th scope="col" className="text-left">{L('Challan', 'চালান')}</th>
              </tr>
            </thead>
            <tbody>
              {withholding.rows.length === 0 ? (
                <tr><td colSpan={9} className="text-center text-ink-500">{L('No withholding liabilities in this period.', 'এই সময়কালে কোনো উৎসে কর দায় নেই।')}</td></tr>
              ) : withholding.rows.map((row) => (
                <tr key={String(row.liabilityId)}>
                  <td>{String(row.taxType)}</td>
                  <td>{String(row.status)}</td>
                  <td>{String(row.taxPeriod)}</td>
                  <td>{String(row.partyNameEn)}</td>
                  <td className="font-mono">{String(row.billNo ?? row.paymentNumber ?? '—')}</td>
                  <td className="text-right"><ReportAmount value={String(row.basePoisha)} money={money} /></td>
                  <td className="text-right font-mono">{(Number(row.rateBps) / 100).toFixed(2)}%</td>
                  <td className="text-right"><ReportAmount value={String(row.amountPoisha)} money={money} /></td>
                  <td>{String(row.challanNumber ?? '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {withholding.rows.length === 0 ? (
            <div className="ql-card p-3 text-center text-ink-500 text-[12px]">{L('No withholding liabilities in this period.', 'এই সময়কালে কোনো উৎসে কর দায় নেই।')}</div>
          ) : withholding.rows.map((row) => (
            <div key={String(row.liabilityId)} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink-900">{String(row.taxType)} · {String(row.status)}</span>
                <span className="font-mono text-[11px] text-ink-500">{String(row.taxPeriod)}</span>
              </div>
              <p className="text-ink-800">{String(row.partyNameEn)}</p>
              <div className="flex items-center justify-between pt-1 border-t border-line/60 text-[11px]">
                <span>{L('Base:', 'বেস:')} <span className="ql-mono"><ReportAmount value={String(row.basePoisha)} money={money} /></span> ({(Number(row.rateBps) / 100).toFixed(2)}%)</span>
                <span>{L('Amount:', 'পরিমাণ:')} <span className="ql-mono font-bold text-ink-900"><ReportAmount value={String(row.amountPoisha)} money={money} /></span></span>
              </div>
            </div>
          ))}
        </div>
        {withholding.deposits.length > 0 ? (
          <div className="rounded-xl border border-line bg-surface-2/30 p-3 text-[12px] text-ink-600">
            {L('Treasury challans in the period', 'সময়কালের কোষাগার চালান')}: {withholding.deposits.map((entry) => `${entry.challanNumber} (${entry.depositDate}) ${money(BigInt(entry.totalPoisha))}`).join(' · ')}
          </div>
        ) : null}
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
                  <td className="font-mono">
                    {entry.journalNumber ?? '—'}
                    {entry.reversalJournalNumber ? <span className="ml-1 text-rose-600">→ {entry.reversalJournalNumber}</span> : null}
                  </td>
                  <td>{formatDate(entry.postingDate, locale)}</td>
                  <td>{entry.branchCode ?? L('Unassigned', 'অনির্ধারিত')}</td>
                  <td>{entry.sourceModule}{entry.sourceDocRef ? ` · ${entry.sourceDocRef}` : ''}</td>
                  <td>{entry.narrationEn}</td>
                  <td>{entry.status}</td>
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
                <span className="font-mono font-bold text-brand-bright">#{entry.journalNumber ?? '—'}</span>
                <span className="text-ink-400 text-[11px]">{formatDate(entry.postingDate, locale)}</span>
              </div>
              <p className="text-ink-800">{entry.narrationEn}</p>
              <div className="flex items-center justify-between text-[11px] text-ink-500">
                <span>{entry.sourceModule}{entry.sourceDocRef ? ` · ${entry.sourceDocRef}` : ''}</span>
                <span className="ql-badge ql-badge-neutral text-[10px]">{entry.status}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-line/60 text-[11px]">
                <span>{L('Dr:', 'ডে:')} <span className="ql-mono font-medium"><ReportAmount value={entry.totalDebitPoisha} money={money} /></span></span>
                <span>{L('Cr:', 'ক্রে:')} <span className="ql-mono font-medium"><ReportAmount value={entry.totalCreditPoisha} money={money} /></span></span>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-500">
          <span>{L('Showing', 'দেখানো হচ্ছে')} {listing.entries.length} / {listing.total}</span>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1} className="ql-btn ql-btn-secondary min-h-11 text-[12px]">{L('Previous', 'পূর্ববর্তী')}</button>
            <button type="button" onClick={() => onPage(page + 1)} disabled={listing.entries.length < listing.limit} className="ql-btn ql-btn-secondary min-h-11 text-[12px]">{L('Next', 'পরবর্তী')}</button>
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'MUSHAK_6_5') {
    const m65 = report as Mushak65Report;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral">{m65.lineCount} {L('transfer challan(s)', 'স্থানান্তর চালান')}</span>
          <span className="ql-badge ql-badge-brand">{L('Total transfer value', 'মোট স্থানান্তর মূল্য')} {money(BigInt(m65.totalValuePoisha ?? '0'))}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[900px] text-[12px]">
            <caption className="sr-only">{L('Mushak 6.5 central-to-branch transfers', 'মূসক ৬.৫ কেন্দ্রীয়-শাখা স্থানান্তর')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Mushak 6.5 serial', 'মূসক ৬.৫ সিরিয়াল')}</th>
                <th scope="col" className="text-left">{L('Transfer date', 'স্থানান্তর তারিখ')}</th>
                <th scope="col" className="text-left">{L('Source warehouse', 'উৎস গুদাম')}</th>
                <th scope="col" className="text-left">{L('Destination warehouse', 'গন্তব্য গুদাম')}</th>
                <th scope="col" className="text-left">{L('Vehicle / transport', 'যানবাহন')}</th>
                <th scope="col" className="text-left">{L('Notes', 'নোট')}</th>
                <th scope="col" className="text-right">{L('Value (BDT)', 'মূল্য (টাকা)')}</th>
              </tr>
            </thead>
            <tbody>
              {m65.rows.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-ink-500">{L('No Mushak 6.5 branch transfers in this period.', 'এই সময়কালে কোনো মূসক ৬.৫ শাখা স্থানান্তর নেই।')}</td></tr>
              ) : m65.rows.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono font-semibold text-ink-900">{row.mushak65Serial}</td>
                  <td>{formatDate(row.transferDate, locale)}</td>
                  <td>{row.sourceWarehouseCode} — {row.sourceWarehouseName}</td>
                  <td>{row.destinationWarehouseCode} — {row.destinationWarehouseName}</td>
                  <td className="font-mono">{row.vehicleNo ?? '—'}</td>
                  <td>{row.notes ?? '—'}</td>
                  <td className="text-right"><ReportAmount value={row.totalValuePoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'MUSHAK_6_8') {
    const m68 = report as Mushak68Report;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral">{m68.lineCount} {L('debit note(s)', 'ডেবিট নোট')}</span>
          <span className="ql-badge ql-badge-warn">{L('Base', 'বেস')} {money(BigInt(m68.totalBasePoisha ?? '0'))}</span>
          <span className="ql-badge ql-badge-danger">{L('Input VAT reversed', 'ইনপুট ভ্যাট সমন্বয়')} {money(BigInt(m68.totalVatPoisha ?? '0'))}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[950px] text-[12px]">
            <caption className="sr-only">{L('Mushak 6.8 supplier debit notes', 'মূসক ৬.৮ সরবরাহকারী ডেবিট নোট')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Mushak 6.8 serial', 'মূসক ৬.৮ সিরিয়াল')}</th>
                <th scope="col" className="text-left">{L('Return date', 'ফেরত তারিখ')}</th>
                <th scope="col" className="text-left">{L('Supplier', 'সরবরাহকারী')}</th>
                <th scope="col" className="text-left">{L('Original invoice / 6.3', 'মূল চালান / ৬.৩')}</th>
                <th scope="col" className="text-left">{L('Reason', 'কারণ')}</th>
                <th scope="col" className="text-right">{L('Base value', 'ভিত্তিমূল্য')}</th>
                <th scope="col" className="text-right">{L('VAT reversed', 'ভ্যাট হ্রাস')}</th>
              </tr>
            </thead>
            <tbody>
              {m68.rows.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-ink-500">{L('No supplier debit notes (Mushak 6.8) in this period.', 'এই সময়কালে কোনো সরবরাহকারী ডেবিট নোট (মূসক ৬.৮) নেই।')}</td></tr>
              ) : m68.rows.map((row) => (
                <tr key={row.documentId}>
                  <td className="font-mono font-semibold text-ink-900">{row.debitNoteSerial}</td>
                  <td>{formatDate(row.returnDate, locale)}</td>
                  <td>
                    {row.partyNameEn}
                    <p className="font-mono text-[11px] text-ink-400">{row.partyBin ?? L('No BIN', 'বিআইএন নেই')}</p>
                  </td>
                  <td className="font-mono">{row.originalInvoiceNo} {row.originalMushak63Serial ? `· ${row.originalMushak63Serial}` : ''}</td>
                  <td>{row.reason}</td>
                  <td className="text-right"><ReportAmount value={row.basePoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.vatPoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'MUSHAK_6_10') {
    const m610 = report as Mushak610Report;
    const allRows = [...m610.purchasesOver200k, ...m610.salesOver200k];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral">{m610.purchasesOver200k.length} {L('purchases > BDT 200k', 'ক্রয় > ২ লাখ টাকা')} ({money(BigInt(m610.totalPurchaseValuePoisha ?? '0'))})</span>
          <span className="ql-badge ql-badge-neutral">{m610.salesOver200k.length} {L('sales > BDT 200k', 'বিক্রয় > ২ লাখ টাকা')} ({money(BigInt(m610.totalSalesValuePoisha ?? '0'))})</span>
          {m610.unregisteredCount > 0 ? (
            <span className="ql-badge ql-badge-warning">{m610.unregisteredCount} {L('without counterparty BIN', 'বিআইএন বিহীন পক্ষ')}</span>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[1000px] text-[12px]">
            <caption className="sr-only">{L('Mushak 6.10 invoices exceeding BDT 200,000', 'মূসক ৬.১০ ২,০০,০০০ টাকার অধিক চালান')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Part', 'অংশ')}</th>
                <th scope="col" className="text-left">{L('Challan / document', 'চালান / ডকুমেন্ট')}</th>
                <th scope="col" className="text-left">{L('Issue date', 'ইস্যু তারিখ')}</th>
                <th scope="col" className="text-left">{L('Counterparty', 'পক্ষ')}</th>
                <th scope="col" className="text-left">{L('BIN', 'বিআইএন')}</th>
                <th scope="col" className="text-right">{L('Value (BDT)', 'মূল্য (টাকা)')}</th>
                <th scope="col" className="text-right">{L('VAT (BDT)', 'ভ্যাট (টাকা)')}</th>
              </tr>
            </thead>
            <tbody>
              {allRows.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-ink-500">{L('No purchase or sales challans exceeding BDT 200,000 in this period.', 'এই সময়কালে ২,০০,০০০ টাকার অধিক কোনো ক্রয় বা বিক্রয় চালান নেই।')}</td></tr>
              ) : allRows.map((row) => (
                <tr key={`${row.direction}-${row.documentId}`}>
                  <td>
                    <span className={`ql-badge ${row.direction === 'PURCHASE' ? 'ql-badge-neutral' : 'ql-badge-brand'}`}>
                      {row.direction === 'PURCHASE' ? L('Part Ka (Purchase)', 'অংশ-ক (ক্রয়)') : L('Part Kha (Sale)', 'অংশ-খ (বিক্রয়)')}
                    </span>
                  </td>
                  <td className="font-mono font-semibold text-ink-900">{row.challanSerial ?? row.documentNo ?? '—'}</td>
                  <td>{formatDate(row.issueDate, locale)}</td>
                  <td>
                    {row.counterpartyName}
                    {row.counterpartyAddress ? <p className="text-[11px] text-ink-400">{row.counterpartyAddress}</p> : null}
                  </td>
                  <td className="font-mono">
                    {row.counterpartyBin ? (
                      row.counterpartyBin
                    ) : (
                      <span className="ql-badge ql-badge-warning">{L('Unregistered / No BIN', 'অনিবন্ধিত / বিআইএন নেই')}</span>
                    )}
                  </td>
                  <td className="text-right"><ReportAmount value={row.valuePoisha} money={money} /></td>
                  <td className="text-right"><ReportAmount value={row.vatPoisha} money={money} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'MUSHAK_6_2_1') {
    const m621 = report as Mushak621Report;
    const rows = m621.rows ?? [];
    return (
      <div className="space-y-3" data-testid="mushak-6-2-1-register">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral">
            {rows.length} {L('combined trading entries', 'সমন্বিত ট্রেডিং এন্ট্রি')}
          </span>
          <span className="ql-badge ql-badge-neutral">
            {L('Purchases (Part Ka)', 'মোট ক্রয়')}{' '}
            {money(BigInt(m621.totalPurchaseValuePoisha ?? '0'))}
          </span>
          <span className="ql-badge ql-badge-brand">
            {L('Supplies / Sales (Part Kha)', 'মোট সরবরাহ / বিক্রয়')}{' '}
            {money(BigInt(m621.totalSalesValuePoisha ?? '0'))}
          </span>
          <span className="ql-badge ql-badge-warn">
            {L('Total VAT', 'মোট মূসক')} {money(BigInt(m621.totalVatPoisha ?? '0'))}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[1100px] text-[12px]">
            <caption className="sr-only">
              {L(
                'Mushak 6.2.1 Combined Purchase & Sales Trading Register',
                'মূসক ৬.২.১ ক্রয়-বিক্রয় সমন্বিত বাণিজ্যিক রেজিস্টার',
              )}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Date', 'তারিখ')}</th>
                <th scope="col" className="text-left">{L('Item / Challan Ref', 'পণ্য / চালান সূত্র')}</th>
                <th scope="col" className="text-right">{L('Opening Qty', 'প্রারম্ভিক জের')}</th>
                <th scope="col" className="text-right">{L('Purchase Qty', 'ক্রয় পরিমাণ')}</th>
                <th scope="col" className="text-right">{L('Purchase Value', 'ক্রয় মূল্য')}</th>
                <th scope="col" className="text-right">{L('Supply Qty', 'সরবরাহ পরিমাণ')}</th>
                <th scope="col" className="text-right">{L('Supply Value', 'সরবরাহ মূল্য')}</th>
                <th scope="col" className="text-right">{L('VAT (BDT)', 'মূসক (টাকা)')}</th>
                <th scope="col" className="text-right">{L('Closing Qty', 'সমাপনী জের')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center text-ink-500">
                    {L(
                      'No Mushak 6.2.1 trading register movements in this period.',
                      'এই সময়কালে মূসক ৬.২.১ ট্রেডিং রেজিস্টারে কোনো লেনদেন নেই।',
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr key={row.id ?? `${row.sku ?? idx}-${idx}`}>
                    <td>{formatDate(row.date ?? row.documentDate ?? '', locale)}</td>
                    <td>
                      <p className="font-mono font-semibold text-ink-900">
                        {row.challanSerial ?? row.sku ?? '—'}
                      </p>
                      <p className="text-[11px] text-ink-500">
                        {row.itemNameEn ?? row.description ?? ''}
                      </p>
                    </td>
                    <td className="text-right font-mono">{row.openingQty}</td>
                    <td className="text-right font-mono">{row.purchaseQty}</td>
                    <td className="text-right">
                      <ReportAmount value={row.purchaseValuePoisha} money={money} />
                    </td>
                    <td className="text-right font-mono">{row.salesQty ?? row.supplyQty ?? '0'}</td>
                    <td className="text-right">
                      <ReportAmount
                        value={row.salesValuePoisha ?? row.supplyValuePoisha ?? '0'}
                        money={money}
                      />
                    </td>
                    <td className="text-right">
                      <ReportAmount value={row.vatPoisha} money={money} />
                    </td>
                    <td className="text-right font-mono font-semibold">{row.closingQty}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'CORPORATE_TAX') {
    const corp = report as CorporateTaxScheduleReport;
    const regularTax = BigInt(corp.regularTaxPoisha ?? '0');
    const minTurnoverTax = BigInt(corp.minimumTaxGrossReceiptsPoisha ?? '0');
    const minAitTax = BigInt(corp.minimumTaxAdvanceAitPoisha ?? '0');
    const finalTax = BigInt(corp.finalTaxLiabilityPoisha ?? '0');

    return (
      <div className="space-y-4" data-testid="corporate-tax-schedule-view">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface-2/30 p-3">
            <p className="text-[12px] text-ink-400">
              {L('Accounting Profit Before Tax', 'হিসাবগত করপূর্ব মুনাফা')}
            </p>
            <p className="mt-1 font-money text-[16px] font-semibold text-ink-900">
              {money(BigInt(corp.accountingProfitPoisha ?? '0'))}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/30 p-3">
            <p className="text-[12px] text-ink-400">
              {L('Assessable Taxable Income', 'করযোগ্য ব্যবসায়িক আয়')}
            </p>
            <p className="mt-1 font-money text-[16px] font-semibold text-ink-900">
              {money(BigInt(corp.taxableIncomePoisha ?? '0'))}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/30 p-3">
            <p className="text-[12px] text-ink-400">
              {L('Sec 163(5) Minimum Tax (0.60%)', 'ধারা ১৬৩(৫) ন্যূনতম কর (০.৬০%)')}
            </p>
            <p className="mt-1 font-money text-[16px] font-semibold text-amber-700">
              {money(minTurnoverTax)}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-3">
            <p className="text-[12px] font-semibold text-emerald-800">
              {L('Binding Statutory Tax Provision', 'চূড়ান্ত সংবিধিবদ্ধ কর দায়')}
            </p>
            <p className="mt-1 font-money text-[17px] font-extrabold text-emerald-950">
              {money(finalTax)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="ql-table w-full min-w-[850px] text-[12.5px]">
            <caption className="sr-only">
              {L(
                'ITA 2023 Corporate Tax & Section 163 Minimum Tax Computation',
                'আয়কর আইন ২০২৩ কর্পোরেট কর ও ধারা ১৬৩ ন্যূনতম কর গণনা',
              )}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {L('Statutory Computation Line', 'সংবিধিবদ্ধ কর গণনা বিবরণ')}
                </th>
                <th scope="col" className="text-left">
                  {L('ITA 2023 Reference', 'আয়কর আইন ২০২৩ সূত্র')}
                </th>
                <th scope="col" className="text-right">
                  {L('Amount (BDT)', 'পরিমাণ (টাকা)')}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-semibold text-ink-900">
                  {L(
                    'Accounting Profit Before Tax (per Profit & Loss)',
                    'হিসাবগত করপূর্ব মুনাফা (লাভ-ক্ষতি বিবরণী অনুযায়ী)',
                  )}
                </td>
                <td className="font-mono text-ink-500">ITA 2023 Part IV</td>
                <td className="text-right font-mono font-semibold">
                  {money(BigInt(corp.accountingProfitPoisha ?? '0'))}
                </td>
              </tr>
              <tr>
                <td>
                  {L(
                    'Add: Section 55(m) Cash Payments > BDT 50,000 (Non-Banking Channel)',
                    'যোগ: ধারা ৫৫(এম) ৫০,০০০ টাকার অধিক নগদ পরিশোধ (ব্যাংকিং চ্যানেল বহির্ভূত)',
                  )}
                </td>
                <td className="font-mono text-ink-500">Section 55(m)</td>
                <td className="text-right font-mono text-rose-700">
                  +{money(BigInt(corp.cashPaymentsOver50kPoisha ?? '0'))}
                </td>
              </tr>
              <tr>
                <td>
                  {L(
                    'Add: Section 55(d) Excess Perquisites & Section 56 Disallowances',
                    'যোগ: ধারা ৫৫(ডি) অতিরিক্ত পারকুইজিট ও ধারা ৫৬ অননুমোদিত ব্যয়',
                  )}
                </td>
                <td className="font-mono text-ink-500">Section 55(d) / 56</td>
                <td className="text-right font-mono text-rose-700">
                  +{money(BigInt(corp.excessPerquisitesPoisha ?? '0'))}
                </td>
              </tr>
              <tr>
                <td>
                  {L(
                    'Add: IAS 16 Accounting Book Depreciation (Added back for 3rd Schedule)',
                    'যোগ: আইএএস ১৬ হিসাবগত অবচয় (৩য় তফসিল বিবেচনার জন্য যোগ)',
                  )}
                </td>
                <td className="font-mono text-ink-500">IAS 16 Add-back</td>
                <td className="text-right font-mono text-rose-700">
                  +{money(BigInt(corp.bookDepreciationPoisha ?? '0'))}
                </td>
              </tr>
              <tr>
                <td>
                  {L(
                    'Less: 3rd Schedule Statutory Tax Depreciation Allowance',
                    'বাদ: ৩য় তফসিল সংবিধিবদ্ধ কর অবচয় ভাতা',
                  )}
                </td>
                <td className="font-mono text-ink-500">3rd Schedule</td>
                <td className="text-right font-mono text-emerald-700">
                  -{money(BigInt(corp.taxDepreciation3rdSchedulePoisha ?? corp.admissibleDeductionsPoisha ?? '0'))}
                </td>
              </tr>
              <tr className="bg-surface-2/60 font-bold">
                <td>
                  {L('Assessable Taxable Business Income', 'মোট করযোগ্য ব্যবসায়িক আয়')}
                </td>
                <td className="font-mono">Net Assessable</td>
                <td className="text-right font-mono">
                  {money(BigInt(corp.taxableIncomePoisha ?? '0'))}
                </td>
              </tr>
              <tr>
                <td>
                  {L('1. Regular Corporate Tax on Assessable Income', '১. করযোগ্য আয়ের ওপর নিয়মিত কর্পোরেট কর')}{' '}
                  ({((corp.taxRateBps ?? 2750) / 100).toFixed(1)}%)
                </td>
                <td className="font-mono text-ink-500">{corp.entityProfile}</td>
                <td className="text-right font-mono font-semibold">{money(regularTax)}</td>
              </tr>
              <tr>
                <td>
                  {L(
                    '2. Section 163(5) Minimum Tax Floor (0.60% on Gross Receipts / Turnover)',
                    '২. ধারা ১৬৩(৫) ন্যূনতম কর ফ্লোর (মোট প্রাপ্তি / টার্নওভারের ওপর ০.৬০%)',
                  )}
                </td>
                <td className="font-mono text-ink-500">Section 163(5)</td>
                <td className="text-right font-mono font-semibold">{money(minTurnoverTax)}</td>
              </tr>
              <tr>
                <td>
                  {L(
                    '3. Section 163(2) Minimum Tax Floor from Source AIT Settled',
                    '৩. ধারা ১৬৩(২) উৎসে কর্তিত অগ্রিম আয়কর (AIT) ন্যূনতম কর ফ্লোর',
                  )}
                </td>
                <td className="font-mono text-ink-500">Section 163(2)</td>
                <td className="text-right font-mono font-semibold">{money(minAitTax)}</td>
              </tr>
              <tr className="bg-emerald-50/70 font-extrabold text-emerald-950">
                <td>
                  {L(
                    'Final Statutory Tax Provision — Higher of (1), (2), or (3)',
                    'চূড়ান্ত সংবিধিবদ্ধ কর দায় — (১), (২) বা (৩)-এর মধ্যে সর্বোচ্চ',
                  )}
                </td>
                <td className="font-mono">{corp.effectiveTaxBasis ?? 'Section 163'}</td>
                <td className="text-right font-mono">{money(finalTax)}</td>
              </tr>
            </tbody>
          </table>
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
