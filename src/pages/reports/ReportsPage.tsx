import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { downloadSpreadsheetFromCsv } from '../../core/import-export/xlsxEngine';
import {
  Activity,
  BarChart3,
  Banknote,
  BookOpen,
  CalendarRange,
  CheckCircle2,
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
import { Dialog } from '../../components/ui/Dialog';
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

type PillarKey = 'STATEMENTS' | 'RETURNS' | 'MUSHAK' | 'ANALYTICS';

type Preset = 'MONTH' | 'QUARTER' | 'YTD' | 'YEAR' | 'CUSTOM';

const PILLARS: Array<{ key: PillarKey; en: string; bn: string; subtitleEn: string; subtitleBn: string; icon: typeof FileText }> = [
  {
    key: 'STATEMENTS',
    en: 'Financial Statements',
    bn: 'আর্থিক বিবরণী',
    subtitleEn: 'IAS 1 / IFRS Statements, Ledgers & Ageing',
    subtitleBn: 'আইএএস ১ বিবরণী, খতিয়ান ও এজিং',
    icon: Landmark,
  },
  {
    key: 'RETURNS',
    en: 'Monthly & Quarterly Returns',
    bn: 'মাসিক ও ত্রৈমাসিক রিটার্ন',
    subtitleEn: 'Mushak 9.1, TDS s.177, Quarterly & CIT s.163',
    subtitleBn: 'মূসক ৯.১, ধারা ১৭৭, ত্রৈমাসিক ও কর্পোরেট কর',
    icon: ShieldCheck,
  },
  {
    key: 'MUSHAK',
    en: 'Mushak Statutory Registers',
    bn: 'মূসক সংবিধিবদ্ধ রেজিস্টার',
    subtitleEn: 'Mushak 6.1, 6.2, 6.2.1, 6.5, 6.8, 6.10 & VDS/TDS',
    subtitleBn: 'মূসক ৬.১, ৬.২, ৬.২.১, ৬.৫, ৬.৮, ৬.১০ ও রেজিস্টার',
    icon: ScrollText,
  },
  {
    key: 'ANALYTICS',
    en: 'CFO & CFA Technical Analytics',
    bn: 'সিএফও ও সিএফএ বিশ্লেষণ',
    subtitleEn: 'Common-Size, Ratios, DuPont ROE & Journal Audit',
    subtitleBn: 'কমন-সাইজ, অনুপাত, ডুপন্ট আরওই ও জার্নাল অডিট',
    icon: BarChart3,
  },
];

const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; pillar: PillarKey }> = [
  // Pillar 1: Financial Statements
  { key: 'PROFIT_AND_LOSS', en: 'Profit or loss', bn: 'মুনাফা বা ক্ষতি', icon: TrendingUp, pillar: 'STATEMENTS' },
  { key: 'BALANCE_SHEET', en: 'Financial position', bn: 'আর্থিক অবস্থান', icon: Landmark, pillar: 'STATEMENTS' },
  { key: 'CASH_FLOW', en: 'Cash flows', bn: 'নগদ প্রবাহ', icon: Banknote, pillar: 'STATEMENTS' },
  { key: 'CHANGES_IN_EQUITY', en: 'Changes in equity', bn: 'ইকুইটির পরিবর্তন', icon: Scale, pillar: 'STATEMENTS' },
  { key: 'TRIAL_BALANCE', en: 'Trial balance', bn: 'রেওয়ামিল', icon: Table2, pillar: 'STATEMENTS' },
  { key: 'GENERAL_LEDGER', en: 'GL detail', bn: 'জিএল বিবরণ', icon: BookOpen, pillar: 'STATEMENTS' },
  { key: 'AR_AGEING', en: 'Receivables ageing', bn: 'প্রাপ্য এজিং', icon: CalendarRange, pillar: 'STATEMENTS' },
  { key: 'AP_AGEING', en: 'Payables ageing', bn: 'প্রদেয় এজিং', icon: CalendarRange, pillar: 'STATEMENTS' },
  { key: 'STOCK_VALUATION', en: 'Stock valuation', bn: 'স্টক মূল্যায়ন', icon: FileSpreadsheet, pillar: 'STATEMENTS' },
  // Pillar 2: Monthly & Quarterly Returns
  { key: 'VAT_RETURN_DRAFT', en: 'Mushak 9.1 VAT Return', bn: 'মূসক ৯.১ ভ্যাট রিটার্ন', icon: ShieldCheck, pillar: 'RETURNS' },
  { key: 'SECTION_177_RETURN', en: 'Monthly TDS (ITA s.177)', bn: 'মাসিক টিডিএস (ধারা ১৭৭)', icon: ShieldCheck, pillar: 'RETURNS' },
  { key: 'QUARTERLY_TAX_RETURN', en: 'Quarterly Return (Q1–Q4)', bn: 'ত্রৈমাসিক রিটার্ন (Q1–Q4)', icon: CalendarRange, pillar: 'RETURNS' },
  { key: 'CORPORATE_TAX', en: 'Corporate Tax (s.163)', bn: 'কর্পোরেট কর (ধারা ১৬৩)', icon: Scale, pillar: 'RETURNS' },
  // Pillar 3: Mushak Statutory Registers
  { key: 'VAT_PURCHASE_REGISTER', en: 'VAT purchase (6.1)', bn: 'ভ্যাট ক্রয় (৬.১)', icon: FileText, pillar: 'MUSHAK' },
  { key: 'VAT_SALES_REGISTER', en: 'VAT sales (6.2)', bn: 'ভ্যাট বিক্রয় (৬.২)', icon: FileText, pillar: 'MUSHAK' },
  { key: 'MUSHAK_6_2_1', en: 'Mushak 6.2.1 (Trading)', bn: 'মূসক ৬.২.১ (ট্রেডিং)', icon: FileText, pillar: 'MUSHAK' },
  { key: 'MUSHAK_6_5', en: 'Mushak 6.5 transfer', bn: 'মূসক ৬.৫ স্থানান্তর', icon: FileSpreadsheet, pillar: 'MUSHAK' },
  { key: 'MUSHAK_6_8', en: 'Mushak 6.8 debit notes', bn: 'মূসক ৬.৮ ডেবিট নোট', icon: FileText, pillar: 'MUSHAK' },
  { key: 'MUSHAK_6_10', en: 'Mushak 6.10 (>200k)', bn: 'মূসক ৬.১০ (>২ লাখ)', icon: ScrollText, pillar: 'MUSHAK' },
  { key: 'WITHHOLDING_REGISTER', en: 'VDS/TDS register', bn: 'ভিডিএস/টিডিএস রেজিস্টার', icon: ScrollText, pillar: 'MUSHAK' },
  // Pillar 4: Financial Analysis & Audit
  { key: 'CFO_ANALYTICS', en: 'Financial Ratios & Analysis', bn: 'আর্থিক অনুপাত ও বিশ্লেষণ', icon: Activity, pillar: 'ANALYTICS' },
  { key: 'JOURNAL_LISTING', en: 'Journal listing', bn: 'জার্নাল তালিকা', icon: BookOpen, pillar: 'ANALYTICS' },
];

const AS_OF_TABS = new Set<TabKey>(['BALANCE_SHEET', 'AR_AGEING', 'AP_AGEING', 'STOCK_VALUATION']);
const WORKBENCH_TABS = new Set<TabKey>(['SECTION_177_RETURN', 'QUARTERLY_TAX_RETURN', 'CFO_ANALYTICS']);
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

export default function ReportsPage() {
  const auth = useAuth();
  const { locale, money, experienceMode } = usePreferences();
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
  const activePillar = useMemo(
    () => TABS.find((entry) => entry.key === tab)?.pillar ?? 'STATEMENTS',
    [tab],
  );
  const pillarTabs = useMemo(
    () => TABS.filter((entry) => entry.pillar === activePillar),
    [activePillar],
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
    if (WORKBENCH_TABS.has(tab)) return;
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
          {PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div key={pillar.key} className="ql-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand">
                    <Icon size={15} />
                  </span>
                  <span className="rounded-full bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-medium text-ql-ink-muted">
                    {TABS.filter((entry) => entry.pillar === pillar.key).length} {L('views', 'টি ভিউ')}
                  </span>
                </div>
                <p className="mt-3 text-[14px] font-semibold tracking-[-0.02em] text-ql-ink">
                  {L(pillar.en, pillar.bn)}
                </p>
                <p className="mt-1 text-[12.5px] leading-snug text-ql-ink-muted">
                  {L(pillar.subtitleEn, pillar.subtitleBn)}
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

  if (loadingCatalog) {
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

  if (error || !catalog) {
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

      {/* Report Pillars — 6.1 Terra architectural category cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="tablist" aria-label={L('Report pillars', 'রিপোর্ট বিভাগসমূহ')}>
        {PILLARS.map((pillar) => {
          const Icon = pillar.icon;
          const active = activePillar === pillar.key;
          const firstTab = TABS.find((entry) => entry.pillar === pillar.key)?.key ?? 'PROFIT_AND_LOSS';
          return (
            <button
              key={pillar.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-active={active}
              onClick={() => {
                if (activePillar !== pillar.key) {
                  setReport(null);
                  setTab(firstTab);
                  setPage(1);
                }
              }}
              className={`ql-card p-4 text-left transition-all ${
                active
                  ? 'border-ql-brand bg-ql-brand-soft/35 ring-1 ring-ql-brand/20'
                  : 'hover:border-ql-border-strong'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-ql-control ${
                  active ? 'bg-ql-brand text-ql-brand-ink' : 'bg-ql-surface-muted text-ql-ink-muted'
                }`}>
                  <Icon size={15} />
                </span>
                {active ? (
                  <span className="ql-badge ql-badge-accent text-[12px]">
                    <CheckCircle2 size={12} /> {L('Active', 'সক্রিয়')}
                  </span>
                ) : (
                  <span className="rounded-full bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-medium text-ql-ink-muted">
                    {TABS.filter((entry) => entry.pillar === pillar.key).length} {L('views', 'টি ভিউ')}
                  </span>
                )}
              </div>
              <div className="mt-3">
                <p className="text-[14.5px] font-semibold tracking-[-0.02em] text-ql-ink">
                  {L(pillar.en, pillar.bn)}
                </p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-ql-ink-muted">
                  {L(pillar.subtitleEn, pillar.subtitleBn)}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Category Filter Pills within active Pillar */}
      <div className="ql-card flex flex-wrap items-center gap-1.5 bg-ql-surface-muted/45 p-2.5" aria-label={L('Reports in active pillar', 'সক্রিয় বিভাগের রিপোর্টসমূহ')}>
        {pillarTabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => {
                setReport(null);
                setTab(entry.key);
                setPage(1);
              }}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                active
                  ? 'bg-ql-brand text-ql-brand-ink shadow-sm'
                  : 'text-ql-ink-muted hover:bg-ql-surface hover:text-ql-ink'
              }`}
              aria-pressed={active}
            >
              <Icon size={14} /> {localized(locale, entry.en, entry.bn)}
            </button>
          );
        })}
      </div>

      <section className="ql-card p-4 sm:p-6">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('Branch scope', 'শাখার পরিসর')}
            <select value={branchId} onChange={(event) => { setBranchId(event.target.value); setPage(1); }} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              <option value="">{L('All branches', 'সব শাখা')}</option>
              <option value="UNASSIGNED">{L('Unassigned journals/documents', 'অনির্ধারিত জার্নাল/ডকুমেন্ট')}</option>
              {catalog.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.code} — {branch.nameEn}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('Accounting period', 'হিসাবকাল')}
            <select value={periodId} onChange={(event) => { setPeriodId(event.target.value); setPage(1); }} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              {catalog.periods.map((period) => (
                <option key={period.id} value={period.id}>{period.code} — {humanizeEnumLabel(period.status, locale)}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('Range preset', 'পরিসরের ধরন')}
            <select value={preset} onChange={(event) => { setPreset(event.target.value as Preset); setPage(1); }} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              {(['MONTH', 'QUARTER', 'YTD', 'YEAR', 'CUSTOM'] as Preset[]).map((entry) => (
                <option key={entry} value={entry}>{presetLabel(entry, locale)}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('Comparative', 'তুলনামূলক')}
            <select value={comparativePeriodId} onChange={(event) => setComparativePeriodId(event.target.value)} className="ql-select mt-1 min-h-11 w-full text-[13px]">
              <option value="">{L('No comparative', 'তুলনামূলক নয়')}</option>
              {catalog.periods.map((period) => (
                <option key={period.id} value={period.id}>{period.code}</option>
              ))}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('From', 'থেকে')}
            <input type="date" value={from} onChange={(event) => { setPreset('CUSTOM'); setFrom(event.target.value); setPage(1); }} className={`${INPUT_CLASS} mt-1`} />
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('To', 'পর্যন্ত')}
            <input type="date" value={to} onChange={(event) => { setPreset('CUSTOM'); setTo(event.target.value); setPage(1); }} className={`${INPUT_CLASS} mt-1`} />
          </label>
        </div>

        {AS_OF_TABS.has(tab) ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('As-of date', 'তারিখ অনুযায়ী')}
              <input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} className={`${INPUT_CLASS} mt-1`} />
            </label>
          </div>
        ) : null}

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadReport()} disabled={loadingReport} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <RefreshCw size={14} className={loadingReport ? 'animate-spin' : ''} /> {L('Apply scope', 'পরিসর প্রয়োগ')}
          </button>
          <span className="text-[12px] text-ql-ink-muted">
            {L('The report uses the selected period, comparative and branch scope. No fixed date is applied.', 'রিপোর্ট নির্বাচিত সময়কাল, তুলনামূলক ও শাখার পরিসর ব্যবহার করে। কোনো নির্দিষ্ট তারিখ প্রয়োগ হয় না।')}
          </span>
        </div>

        {tab === 'GENERAL_LEDGER' ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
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

      {!WORKBENCH_TABS.has(tab) && reportError ? <ErrorBanner message={reportError} /> : null}
      {!WORKBENCH_TABS.has(tab) && statusMessage ? <Notice message={statusMessage} tone="info" /> : null}
      {!WORKBENCH_TABS.has(tab) && loadingReport ? (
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
        <WithholdingReturnPage />
      ) : tab === 'QUARTERLY_TAX_RETURN' ? (
        <QuarterlyTaxReturnWorkbench
          companyId={companyId}
          companyName={catalog.company.legalName}
          branchId={branchId}
          fiscalYears={catalog.fiscalYears}
          locale={locale}
          money={money}
          experienceMode={experienceMode}
        />
      ) : tab === 'CFO_ANALYTICS' ? (
        <CfoAnalyticsOverview
          companyId={companyId}
          companyName={catalog.company.legalName}
          branchId={branchId}
          periodId={periodId}
          from={from}
          to={to}
          asOf={asOf}
          periodLabel={selectedPeriod?.code ?? `${from} – ${to}`}
          periodStart={selectedPeriod?.startDate ?? from}
          periodEnd={selectedPeriod?.endDate ?? to}
          locale={locale}
          money={money}
          experienceMode={experienceMode}
        />
      ) : report ? (
        <section className="ql-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ql-border pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <TemplateBadge template={report.template} locale={locale} />
                <span className={`ql-badge ${report.canExport ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                  {report.canExport ? <ShieldCheck size={12} /> : <TriangleAlert size={12} />}
                  {report.canExport ? L('Export checks passed', 'রপ্তানি পরীক্ষা উত্তীর্ণ') : L('Export blocked', 'রপ্তানি বন্ধ')}
                </span>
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
            <CheckList checks={report.checks} locale={locale} />
          </div>

          {tab === 'CORPORATE_TAX' ? (
            <div
              className="mt-4 space-y-3 rounded-xl border border-ql-border bg-ql-surface-muted/40 p-4"
              data-testid="corporate-tax-workbench-controls"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-ql-ink">
                    {L(
                      'ITA 2023 Corporate Tax & Section 163 Minimum Tax Schedule',
                      'আয়কর আইন ২০২৩ কর্পোরেট কর ও ধারা ১৬৩ ন্যূনতম কর তফসিল',
                    )}
                  </h3>
                  <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                    {L('Income Tax Act 2023 · Section 163', 'আয়কর আইন ২০২৩ · ধারা ১৬৩')}
                  </p>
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
                <label className="block text-[12px] font-semibold text-ql-ink-muted lg:col-span-2">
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
                        'Non-Listed Private Ltd (27.5%)',
                        'অ-তালিকাভুক্ত প্রাইভেট লিঃ (২৭.৫%)',
                      )}
                    </option>
                    <option value="LISTED_20">
                      {L(
                        'Publicly Traded Listed Co (20.0%)',
                        'পুঁজিবাজারে তালিকাভুক্ত কোম্পানি (২০.০%)',
                      )}
                    </option>
                    <option value="RMG_12">
                      {L(
                        'RMG & Export Oriented Sector (12.0%)',
                        'তৈরি পোশাক ও রপ্তানিমুখী শিল্প (১২.০%)',
                      )}
                    </option>
                  </select>
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Sec 55(m) Cash > 50k (BDT)', 'ধারা ৫৫(এম) নগদ > ৫০ হাজার')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={cashOver50kBdt}
                    onChange={(event) => setCashOver50kBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 ql-num`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Sec 55(d) Excess Perquisites', 'ধারা ৫৫(ডি) অতিরিক্ত পারকুইজিট')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={excessPerquisitesBdt}
                    onChange={(event) => setExcessPerquisitesBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 ql-num`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('IAS 16 Book Depreciation', 'আইএএস ১৬ হিসাবগত অবচয়')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={ias16BookDepBdt}
                    onChange={(event) => setIas16BookDepBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 ql-num`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('3rd Schedule Tax Dep.', '৩য় তফসিল কর অবচয়')}
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={thirdSchedTaxDepBdt}
                    onChange={(event) => setThirdSchedTaxDepBdt(event.target.value)}
                    className={`${INPUT_CLASS} mt-1 ql-num`}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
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
                    className={`${INPUT_CLASS} mt-1 ql-num`}
                  />
                </label>
                <div className="flex items-center rounded-lg border border-ql-border bg-ql-surface px-3 py-2 text-[12px] text-ql-ink-muted lg:col-span-2">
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

          <p className="mt-5 border-t border-ql-border pt-3 text-[12px] leading-relaxed text-ql-ink-muted">
            {report.template.labelEn === 'Management accounts — unaudited'
              ? L('Management accounts — unaudited. Prepared for internal financial oversight and professional tax review.', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়। অভ্যন্তরীণ আর্থিক তদারকি ও পেশাদার কর পর্যালোচনার জন্য প্রস্তুত।')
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

  if (tab === 'VAT_SALES_REGISTER' || tab === 'VAT_PURCHASE_REGISTER') {
    const register = report as VatRegisterReport;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral">{register.lineCount} {L('lines', 'লাইন')}</span>
          <span className="ql-badge ql-badge-warn">{L('Base', 'বেস')} <span className="ql-num">{money(BigInt(register.totals.basePoisha ?? '0'))}</span></span>
          {register.direction === 'SALES' ? (
            <span className="ql-badge ql-badge-neutral">{L('SD', 'এসডি')} <span className="ql-num">{money(BigInt(register.totals.sdPoisha ?? '0'))}</span></span>
          ) : null}
          <span className="ql-badge ql-badge-warn">{L('VAT', 'ভ্যাট')} <span className="ql-num">{money(BigInt(register.totals.vatPoisha ?? '0'))}</span></span>
          {register.direction === 'PURCHASES' ? (
            <>
              <span className="ql-badge ql-badge-success">{L('Claimable', 'দাবিযোগ্য')} <span className="ql-num">{money(BigInt(register.totals.claimablePoisha ?? '0'))}</span></span>
              <span className="ql-badge ql-badge-danger">{L('Disallowed', 'বাতিল')} <span className="ql-num">{money(BigInt(register.totals.disallowedPoisha ?? '0'))}</span></span>
            </>
          ) : (
            <span className="ql-badge ql-badge-neutral">{L('Credit notes', 'ক্রেডিট নোট')} <span className="ql-num">{money(BigInt(register.totals.creditNoteVatPoisha ?? '0'))}</span></span>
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
                <tr><td colSpan={11} className="text-center text-ql-ink-muted">{L('No posted register lines in this period.', 'এই সময়কালে কোনো পোস্টকৃত রেজিস্টার লাইন নেই।')}</td></tr>
              ) : register.rows.map((row) => (
                <tr key={`${row.documentId}-${row.lineNo}`}>
                  <td className="ql-num">{formatDate(row.documentDate, locale)}</td>
                  <td>
                    <p className="ql-num font-semibold">{row.documentNo ?? '—'}</p>
                    <p className="text-[12px] text-ql-ink-muted">{humanizeEnumLabel(row.documentType, locale)}</p>
                  </td>
                  <td className="ql-num text-[12px]">{row.statutorySerial ?? '—'}</td>
                  <td>
                    {row.partyNameEn}
                    <p className="ql-num text-[12px] text-ql-ink-muted">{row.partyBin ?? L('No BIN', 'বিআইএন নেই')}</p>
                  </td>
                  <td>{row.description}</td>
                  <td className="text-right ql-num">{row.quantity ?? '1'} {row.unit ?? ''}</td>
                  <td>{humanizeEnumLabel(row.taxCategory, locale)}</td>
                  <td className="text-right ql-num">{(row.rateBps / 100).toFixed(2)}%</td>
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
            <div className="ql-card p-3 text-center text-ql-ink-muted text-[12px]">{L('No posted register lines in this period.', 'এই সময়কালে কোনো পোস্টকৃত রেজিস্টার লাইন নেই।')}</div>
          ) : register.rows.map((row) => (
            <div key={`${row.documentId}-${row.lineNo}`} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="ql-num font-semibold text-ql-ink">{row.documentNo ?? '—'}</span>
                <span className="ql-num text-ql-ink-muted text-[12px]">{formatDate(row.documentDate, locale)}</span>
              </div>
              <p className="text-ql-ink">{row.partyNameEn}</p>
              <p className="text-[12px] text-ql-ink-muted">{humanizeEnumLabel(row.taxCategory, locale)} · <span className="ql-num">{(row.rateBps / 100).toFixed(2)}%</span></p>
              <div className="flex items-center justify-between pt-1 border-t border-ql-border text-[12px]">
                <span>{L('Base:', 'বেস:')} <span className="ql-num font-medium"><ReportAmount value={row.basePoisha} money={money} /></span></span>
                <span>{L('VAT:', 'ভ্যাট:')} <span className="ql-num font-bold text-ql-ink"><ReportAmount value={row.vatPoisha} money={money} /></span></span>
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
                      <td>{humanizeEnumLabel(String(row.taxCategory), locale)}</td>
                      <td className="text-right ql-num">{(Number(row.rateBps) / 100).toFixed(2)}%</td>
                      <td className="text-right ql-num">{String(row.lineCount)}</td>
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
                    <span className="font-semibold text-ql-ink">{humanizeEnumLabel(String(row.taxCategory), locale)}</span>
                    <span className="ql-num text-ql-ink-muted">{(Number(row.rateBps) / 100).toFixed(2)}% ({String(row.lineCount)} {L('lines', 'লাইন')})</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 pt-1 border-t border-ql-border text-[12px]">
                    <div><span className="text-ql-ink-muted">{L('Base:', 'বেস:')} </span><span className="ql-num"><ReportAmount value={String(row.basePoisha)} money={money} /></span></div>
                    <div><span className="text-ql-ink-muted">{L('VAT:', 'ভ্যাট:')} </span><span className="ql-num font-bold"><ReportAmount value={String(row.vatPoisha)} money={money} /></span></div>
                    <div><span className="text-ql-ink-muted">{L('Claim:', 'দাবিযোগ্য:')} </span><span className="ql-num text-ql-success"><ReportAmount value={String(row.claimablePoisha)} money={money} /></span></div>
                    <div><span className="text-ql-ink-muted">{L('Disallow:', 'বাতিল:')} </span><span className="ql-num text-ql-danger"><ReportAmount value={String(row.disallowedPoisha)} money={money} /></span></div>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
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
        <div className="ql-card flex flex-wrap items-center justify-between gap-2 p-4">
          <div>
            <h3 className="text-[15px] font-semibold text-ql-ink">
              {L('Mushak 9.1 Filing Schedule', 'মূসক ৯.১ রিটার্ন তফসিল')}
            </h3>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L(
                'Internal Mushak 9.1 filing schedule compiled for tax review and export prior to NBR portal submission.',
                'এনবিআর পোর্টালে জমার পূর্বে কর পর্যালোচনা ও রপ্তানির জন্য সংকলিত অভ্যন্তরীণ মূসক ৯.১ তফসিল।',
              )}
            </p>
          </div>
          <span className="ql-badge ql-badge-warn">
            {vat.filing.status === 'DRAFT' ? L('Internal Filing Draft', 'অভ্যন্তরীণ খসড়া') : humanizeEnumLabel(vat.filing.status ?? vat.filing.watermark, locale)}
          </span>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [L('Output VAT', 'আউটপুট ভ্যাট'), vat.totals.outputVatPoisha],
            [L('Input VAT claimable', 'দাবিযোগ্য ইনপুট ভ্যাট'), vat.totals.inputVatClaimablePoisha],
            [L('Net payable', 'নিট প্রদেয়'), vat.totals.netPayablePoisha],
            [L('Excess input c/f', 'অতিরিক্ত ইনপুট বহন'), vat.totals.excessInputCarriedForwardPoisha],
          ].map(([label, value]) => (
            <div key={label} className="ql-card p-4">
              <dt className="text-[12px] font-medium text-ql-ink-muted">{label}</dt>
              <dd className="ql-num mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-ql-ink">{money(BigInt(value))}</dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {vat.parts.map((part) => (
            <div key={part.part} className="ql-card flex flex-col justify-between p-4">
              <div>
                <p className="border-b border-ql-border pb-2 text-[13px] font-semibold text-ql-ink">
                  {part.part}. {localized(locale, part.titleEn, part.titleBn)}
                </p>
                <dl className="mt-2.5 space-y-1.5">
                  {part.rows.map((row) => (
                    <div key={`${part.part}:${row.labelEn}`} className="flex items-start justify-between gap-2 text-[12px]">
                      <dt className="text-ql-ink-muted">{localized(locale, row.labelEn, row.labelBn)}</dt>
                      <dd className="ql-num shrink-0 text-ql-ink">{row.amountPoisha !== '0' ? money(BigInt(row.amountPoisha)) : row.note ?? '—'}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-ql-border pt-2">
                <span className="text-[12px] font-medium text-ql-ink-muted">{L('Part Total', 'অংশের মোট')}</span>
                <p className="ql-num text-[13px] font-semibold text-ql-ink">{money(BigInt(part.totalPoisha))}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
            <p className="font-semibold text-ql-ink">{L('GL proof', 'জিএল প্রমাণ')}</p>
            <p className="mt-1">{L('Output register', 'আউটপুট রেজিস্টার')}: <span className="ql-num">{money(BigInt(String(vat.glProof.outputVatRegisterPoisha ?? '0')))}</span> · {L('GL', 'জিএল')}: <span className="ql-num">{money(BigInt(String(vat.glProof.outputVatGlPoisha ?? '0')))}</span> · {L('Variance', 'পার্থক্য')}: <span className="ql-num">{money(BigInt(String(vat.glProof.outputVatDifferencePoisha ?? '0')))}</span></p>
            <p className="mt-1">{L('Input register', 'ইনপুট রেজিস্টার')}: <span className="ql-num">{money(BigInt(String(vat.glProof.inputVatRegisterPoisha ?? '0')))}</span> · {L('GL', 'জিএল')}: <span className="ql-num">{money(BigInt(String(vat.glProof.inputVatGlPoisha ?? '0')))}</span> · {L('Variance', 'পার্থক্য')}: <span className="ql-num">{money(BigInt(String(vat.glProof.inputVatDifferencePoisha ?? '0')))}</span></p>
            <p className="mt-1 text-ql-ink-muted">{L('Mapping source', 'ম্যাপিং উৎস')}: {humanizeEnumLabel(String(vat.glProof.mappingSource ?? 'UNMAPPED'), locale)}</p>
          </div>
          <div className="space-y-2">
            <p className="text-[12px] font-semibold text-ql-ink">{L('Exceptions', 'ব্যতিক্রম')}</p>
            <ExceptionList exceptions={vat.exceptions} locale={locale} />
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'WITHHOLDING_REGISTER') {
    const withholding = report as WithholdingRegister;
    const formatTaxBadge = (raw: string) =>
      raw === 'VDS' || raw === 'TDS' ? raw : humanizeEnumLabel(raw, locale);
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {withholding.totals.map((entry) => (
            <span key={`${entry.taxType}-${entry.status}`} className="ql-badge ql-badge-neutral">
              {formatTaxBadge(entry.taxType)} · {humanizeEnumLabel(entry.status, locale)} · <span className="ql-num">{entry.count}</span> · <span className="ql-num">{money(BigInt(entry.amountPoisha))}</span>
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
                <tr><td colSpan={9} className="text-center text-ql-ink-muted">{L('No withholding liabilities in this period.', 'এই সময়কালে কোনো উৎসে কর দায় নেই।')}</td></tr>
              ) : withholding.rows.map((row) => (
                <tr key={String(row.liabilityId)}>
                  <td>{formatTaxBadge(String(row.taxType))}</td>
                  <td>{humanizeEnumLabel(String(row.status), locale)}</td>
                  <td className="ql-num">{String(row.taxPeriod)}</td>
                  <td>{String(row.partyNameEn)}</td>
                  <td className="ql-num">{String(row.billNo ?? row.paymentNumber ?? '—')}</td>
                  <td className="text-right"><ReportAmount value={String(row.basePoisha)} money={money} /></td>
                  <td className="text-right ql-num">{(Number(row.rateBps) / 100).toFixed(2)}%</td>
                  <td className="text-right"><ReportAmount value={String(row.amountPoisha)} money={money} /></td>
                  <td className="ql-num">{String(row.challanNumber ?? '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {withholding.rows.length === 0 ? (
            <div className="ql-card p-3 text-center text-ql-ink-muted text-[12px]">{L('No withholding liabilities in this period.', 'এই সময়কালে কোনো উৎসে কর দায় নেই।')}</div>
          ) : withholding.rows.map((row) => (
            <div key={String(row.liabilityId)} className="ql-card p-3 text-[12px] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ql-ink">{formatTaxBadge(String(row.taxType))} · {humanizeEnumLabel(String(row.status), locale)}</span>
                <span className="ql-num text-[12px] text-ql-ink-muted">{String(row.taxPeriod)}</span>
              </div>
              <p className="text-ql-ink">{String(row.partyNameEn)}</p>
              <div className="flex items-center justify-between pt-1 border-t border-ql-border text-[12px]">
                <span>{L('Base:', 'বেস:')} <span className="ql-num"><ReportAmount value={String(row.basePoisha)} money={money} /></span> (<span className="ql-num">{(Number(row.rateBps) / 100).toFixed(2)}%</span>)</span>
                <span>{L('Amount:', 'পরিমাণ:')} <span className="ql-num font-bold text-ql-ink"><ReportAmount value={String(row.amountPoisha)} money={money} /></span></span>
              </div>
            </div>
          ))}
        </div>
        {withholding.deposits.length > 0 ? (
          <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink-muted">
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

  if (tab === 'MUSHAK_6_5') {
    const m65 = report as Mushak65Report;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <span className="ql-badge ql-badge-neutral"><span className="ql-num">{m65.lineCount}</span> {L('transfer challan(s)', 'স্থানান্তর চালান')}</span>
          <span className="ql-badge ql-badge-brand">{L('Total transfer value', 'মোট স্থানান্তর মূল্য')} <span className="ql-num">{money(BigInt(m65.totalValuePoisha ?? '0'))}</span></span>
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
                <tr><td colSpan={7} className="text-center text-ql-ink-muted">{L('No Mushak 6.5 branch transfers in this period.', 'এই সময়কালে কোনো মূসক ৬.৫ শাখা স্থানান্তর নেই।')}</td></tr>
              ) : m65.rows.map((row) => (
                <tr key={row.id}>
                  <td className="ql-num font-semibold text-ql-ink">{row.mushak65Serial}</td>
                  <td className="ql-num">{formatDate(row.transferDate, locale)}</td>
                  <td><span className="ql-num">{row.sourceWarehouseCode}</span> — {row.sourceWarehouseName}</td>
                  <td><span className="ql-num">{row.destinationWarehouseCode}</span> — {row.destinationWarehouseName}</td>
                  <td className="ql-num">{row.vehicleNo ?? '—'}</td>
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
          <span className="ql-badge ql-badge-neutral"><span className="ql-num">{m68.lineCount}</span> {L('debit note(s)', 'ডেবিট নোট')}</span>
          <span className="ql-badge ql-badge-warn">{L('Base', 'বেস')} <span className="ql-num">{money(BigInt(m68.totalBasePoisha ?? '0'))}</span></span>
          <span className="ql-badge ql-badge-danger">{L('Input VAT reversed', 'ইনপুট ভ্যাট সমন্বয়')} <span className="ql-num">{money(BigInt(m68.totalVatPoisha ?? '0'))}</span></span>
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
                <tr><td colSpan={7} className="text-center text-ql-ink-muted">{L('No supplier debit notes (Mushak 6.8) in this period.', 'এই সময়কালে কোনো সরবরাহকারী ডেবিট নোট (মূসক ৬.৮) নেই।')}</td></tr>
              ) : m68.rows.map((row) => (
                <tr key={row.documentId}>
                  <td className="ql-num font-semibold text-ql-ink">{row.debitNoteSerial}</td>
                  <td className="ql-num">{formatDate(row.returnDate, locale)}</td>
                  <td>
                    {row.partyNameEn}
                    <p className="ql-num text-[12px] text-ql-ink-muted">{row.partyBin ?? L('No BIN', 'বিআইএন নেই')}</p>
                  </td>
                  <td className="ql-num">{row.originalInvoiceNo} {row.originalMushak63Serial ? `· ${row.originalMushak63Serial}` : ''}</td>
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
          <span className="ql-badge ql-badge-neutral"><span className="ql-num">{m610.purchasesOver200k.length}</span> {L('purchases > BDT 200k', 'ক্রয় > ২ লাখ টাকা')} (<span className="ql-num">{money(BigInt(m610.totalPurchaseValuePoisha ?? '0'))}</span>)</span>
          <span className="ql-badge ql-badge-neutral"><span className="ql-num">{m610.salesOver200k.length}</span> {L('sales > BDT 200k', 'বিক্রয় > ২ লাখ টাকা')} (<span className="ql-num">{money(BigInt(m610.totalSalesValuePoisha ?? '0'))}</span>)</span>
          {m610.unregisteredCount > 0 ? (
            <span className="ql-badge ql-badge-warning"><span className="ql-num">{m610.unregisteredCount}</span> {L('without counterparty BIN', 'বিআইএন বিহীন পক্ষ')}</span>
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
                <tr><td colSpan={7} className="text-center text-ql-ink-muted">{L('No purchase or sales challans exceeding BDT 200,000 in this period.', 'এই সময়কালে ২,০০,০০০ টাকার অধিক কোনো ক্রয় বা বিক্রয় চালান নেই।')}</td></tr>
              ) : allRows.map((row) => (
                <tr key={`${row.direction}-${row.documentId}`}>
                  <td>
                    <span className={`ql-badge ${row.direction === 'PURCHASE' ? 'ql-badge-neutral' : 'ql-badge-brand'}`}>
                      {row.direction === 'PURCHASE' ? L('Part Ka (Purchase)', 'অংশ-ক (ক্রয়)') : L('Part Kha (Sale)', 'অংশ-খ (বিক্রয়)')}
                    </span>
                  </td>
                  <td className="ql-num font-semibold text-ql-ink">{row.challanSerial ?? row.documentNo ?? '—'}</td>
                  <td className="ql-num">{formatDate(row.issueDate, locale)}</td>
                  <td>
                    {row.counterpartyName}
                    {row.counterpartyAddress ? <p className="text-[12px] text-ql-ink-muted">{row.counterpartyAddress}</p> : null}
                  </td>
                  <td className="ql-num">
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
            <span className="ql-num">{rows.length}</span> {L('combined trading entries', 'সমন্বিত ট্রেডিং এন্ট্রি')}
          </span>
          <span className="ql-badge ql-badge-neutral">
            {L('Purchases (Part Ka)', 'মোট ক্রয়')}{' '}
            <span className="ql-num">{money(BigInt(m621.totalPurchaseValuePoisha ?? '0'))}</span>
          </span>
          <span className="ql-badge ql-badge-brand">
            {L('Supplies / Sales (Part Kha)', 'মোট সরবরাহ / বিক্রয়')}{' '}
            <span className="ql-num">{money(BigInt(m621.totalSalesValuePoisha ?? '0'))}</span>
          </span>
          <span className="ql-badge ql-badge-warn">
            {L('Total VAT', 'মোট মূসক')} <span className="ql-num">{money(BigInt(m621.totalVatPoisha ?? '0'))}</span>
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
                  <td colSpan={9} className="text-center text-ql-ink-muted">
                    {L(
                      'No Mushak 6.2.1 trading register movements in this period.',
                      'এই সময়কালে মূসক ৬.২.১ ট্রেডিং রেজিস্টারে কোনো লেনদেন নেই।',
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => (
                  <tr key={row.id ?? `${row.sku ?? idx}-${idx}`}>
                    <td className="ql-num">{formatDate(row.date ?? row.documentDate ?? '', locale)}</td>
                    <td>
                      <p className="ql-num font-semibold text-ql-ink">
                        {row.challanSerial ?? row.sku ?? '—'}
                      </p>
                      <p className="text-[12px] text-ql-ink-muted">
                        {row.itemNameEn ?? row.description ?? ''}
                      </p>
                    </td>
                    <td className="text-right ql-num">{row.openingQty}</td>
                    <td className="text-right ql-num">{row.purchaseQty}</td>
                    <td className="text-right">
                      <ReportAmount value={row.purchaseValuePoisha} money={money} />
                    </td>
                    <td className="text-right ql-num">{row.salesQty ?? row.supplyQty ?? '0'}</td>
                    <td className="text-right">
                      <ReportAmount
                        value={row.salesValuePoisha ?? row.supplyValuePoisha ?? '0'}
                        money={money}
                      />
                    </td>
                    <td className="text-right">
                      <ReportAmount value={row.vatPoisha} money={money} />
                    </td>
                    <td className="text-right ql-num font-semibold">{row.closingQty}</td>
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
        <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x xl:grid-cols-4 xl:divide-y-0 overflow-hidden">
          <div className="p-3.5">
            <dt className="text-[12px] text-ql-ink-muted">
              {L('Accounting Profit Before Tax', 'হিসাবগত করপূর্ব মুনাফা')}
            </dt>
            <dd className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">
              {money(BigInt(corp.accountingProfitPoisha ?? '0'))}
            </dd>
          </div>
          <div className="p-3.5">
            <dt className="text-[12px] text-ql-ink-muted">
              {L('Assessable Taxable Income', 'করযোগ্য ব্যবসায়িক আয়')}
            </dt>
            <dd className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">
              {money(BigInt(corp.taxableIncomePoisha ?? '0'))}
            </dd>
          </div>
          <div className="p-3.5">
            <dt className="text-[12px] text-ql-ink-muted">
              {L('Sec 163(5) Minimum Tax (0.60%)', 'ধারা ১৬৩(৫) ন্যূনতম কর (০.৬০%)')}
            </dt>
            <dd className="ql-num mt-1 text-[16px] font-semibold text-ql-warning">
              {money(minTurnoverTax)}
            </dd>
          </div>
          <div className="bg-ql-success-soft/45 p-3.5">
            <dt className="text-[12px] font-semibold text-ql-success">
              {L('Binding Statutory Tax Provision', 'চূড়ান্ত সংবিধিবদ্ধ কর দায়')}
            </dt>
            <dd className="ql-num mt-1 text-[17px] font-semibold text-ql-ink">
              {money(finalTax)}
            </dd>
          </div>
        </dl>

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
                <td className="font-semibold text-ql-ink">
                  {L(
                    'Accounting Profit Before Tax (per Profit & Loss)',
                    'হিসাবগত করপূর্ব মুনাফা (লাভ-ক্ষতি বিবরণী অনুযায়ী)',
                  )}
                </td>
                <td className="ql-num text-ql-ink-muted">ITA 2023 Part IV</td>
                <td className="text-right ql-num font-semibold">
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
                <td className="ql-num text-ql-ink-muted">Section 55(m)</td>
                <td className="text-right ql-num text-ql-danger">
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
                <td className="ql-num text-ql-ink-muted">Section 55(d) / 56</td>
                <td className="text-right ql-num text-ql-danger">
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
                <td className="ql-num text-ql-ink-muted">IAS 16 Add-back</td>
                <td className="text-right ql-num text-ql-danger">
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
                <td className="ql-num text-ql-ink-muted">3rd Schedule</td>
                <td className="text-right ql-num text-ql-success">
                  -{money(BigInt(corp.taxDepreciation3rdSchedulePoisha ?? corp.admissibleDeductionsPoisha ?? '0'))}
                </td>
              </tr>
              <tr className="bg-ql-surface-muted/60 font-semibold">
                <td>
                  {L('Assessable Taxable Business Income', 'মোট করযোগ্য ব্যবসায়িক আয়')}
                </td>
                <td className="ql-num">Net Assessable</td>
                <td className="text-right ql-num">
                  {money(BigInt(corp.taxableIncomePoisha ?? '0'))}
                </td>
              </tr>
              <tr>
                <td>
                  {L('1. Regular Corporate Tax on Assessable Income', '১. করযোগ্য আয়ের ওপর নিয়মিত কর্পোরেট কর')}{' '}
                  (<span className="ql-num">{((corp.taxRateBps ?? 2750) / 100).toFixed(1)}%</span>)
                </td>
                <td className="ql-num text-ql-ink-muted">{corp.entityProfile}</td>
                <td className="text-right ql-num font-semibold">{money(regularTax)}</td>
              </tr>
              <tr>
                <td>
                  {L(
                    '2. Section 163(5) Minimum Tax Floor (0.60% on Gross Receipts / Turnover)',
                    '২. ধারা ১৬৩(৫) ন্যূনতম কর ফ্লোর (মোট প্রাপ্তি / টার্নওভারের ওপর ০.৬০%)',
                  )}
                </td>
                <td className="ql-num text-ql-ink-muted">Section 163(5)</td>
                <td className="text-right ql-num font-semibold">{money(minTurnoverTax)}</td>
              </tr>
              <tr>
                <td>
                  {L(
                    '3. Section 163(2) Minimum Tax Floor from Source AIT Settled',
                    '৩. ধারা ১৬৩(২) উৎসে কর্তিত অগ্রিম আয়কর (AIT) ন্যূনতম কর ফ্লোর',
                  )}
                </td>
                <td className="ql-num text-ql-ink-muted">Section 163(2)</td>
                <td className="text-right ql-num font-semibold">{money(minAitTax)}</td>
              </tr>
              <tr className="border-t border-ql-border border-b-[3px] border-double bg-ql-success-soft font-semibold text-ql-ink">
                <td>
                  {L(
                    'Final Statutory Tax Provision — Higher of (1), (2), or (3)',
                    'চূড়ান্ত সংবিধিবদ্ধ কর দায় — (১), (২) বা (৩)-এর মধ্যে সর্বোচ্চ',
                  )}
                </td>
                <td className="ql-num">{humanizeEnumLabel(corp.effectiveTaxBasis ?? 'Section 163', locale)}</td>
                <td className="text-right ql-num">{money(finalTax)}</td>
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
  experienceMode,
}: {
  companyId: string;
  companyName: string;
  branchId: string;
  fiscalYears: ReportCatalog['fiscalYears'];
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  experienceMode: 'guided' | 'accountant' | 'cfo';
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
        reportsApi.run<VatReturnDraft>(companyId, 'VAT_RETURN_DRAFT', query),
        treasuryApi.liabilities(companyId, { limit: 500 }),
        masterApi.parties(companyId, { type: 'SUPPLIER', pageSize: 200 }),
      ]);
      if (whRes.status === 'fulfilled') {
        setWithholding(whRes.value.report);
      } else {
        setWithholding(null);
        setError(apiErrorMessage(whRes.reason));
      }
      setVatDraft(vatRes.status === 'fulfilled' ? vatRes.value.report : null);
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
              {experienceMode === 'guided'
                ? L(' · Compiles TDS, VDS (Mushak 6.6), challan deposits, and supplier TIN/BIN readiness for quarterly filing.', ' · ত্রৈমাসিক দাখিলের জন্য টিডিএস, ভিডিএস, চালান ও সরবরাহকারীর ই-টিন/বিআইএন প্রস্তুতি যাচাই করে।')
                : null}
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
  experienceMode,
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
  experienceMode: 'guided' | 'accountant' | 'cfo';
}) {
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pnl, setPnl] = useState<ProfitAndLossReport | null>(null);
  const [bs, setBs] = useState<BalanceSheetReport | null>(null);
  const [arAgeing, setArAgeing] = useState<AgeingReport | null>(null);
  const [apAgeing, setApAgeing] = useState<AgeingReport | null>(null);
  const [vatDraft, setVatDraft] = useState<VatReturnDraft | null>(null);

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
        reportsApi.run<VatReturnDraft>(companyId, 'VAT_RETURN_DRAFT', flowQuery),
      ]);
      if (pnlRes.status === 'fulfilled') setPnl(pnlRes.value.report);
      else setError(apiErrorMessage(pnlRes.reason));
      if (bsRes.status === 'fulfilled') setBs(bsRes.value.report);
      if (arRes.status === 'fulfilled') setArAgeing(arRes.value.report);
      if (apRes.status === 'fulfilled') setApAgeing(apRes.value.report);
      if (vatRes.status === 'fulfilled') setVatDraft(vatRes.value.report);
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

    // Bangladesh Tax & VAT Cash Efficiency Bridge
    const sec163FloorP = revP > 0n ? (revP * 60n) / 10000n : 0n;
    const claimedInputVatP = BigInt(vatDraft?.totals.inputVatClaimablePoisha ?? '0');
    let blockedInputVatP = 0n;
    if (vatDraft) {
      for (const part of vatDraft.parts) {
        for (const r of part.rows) {
          if (/disallow|blocked|inadmissible|non.?rebatable|unclaimable/i.test(r.labelEn)) {
            blockedInputVatP += BigInt(r.amountPoisha || '0');
          }
        }
      }
    }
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
      sec163FloorP,
      claimedInputVatP,
      blockedInputVatP,
      totalInputVatP,
    };
  }, [pnl, bs, arAgeing, apAgeing, vatDraft, periodStart, periodEnd]);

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
              {experienceMode === 'guided'
                ? L(' · Live ratios translated into plain business takeaways from posted general ledger and VAT filings.', ' · পোস্টকৃত সাধারণ খতিয়ান ও ভ্যাট রিটার্ন থেকে সহজ ব্যবসায়িক বিশ্লেষণ।')
                : null}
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

      {/* Bangladesh Tax & VAT Cash Efficiency Bridge */}
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div>
          <h3 className="text-[16px] font-semibold text-ql-ink">
            {L('ITA 2023 Sec 163 Floor vs Book Tax & Mushak 9.1 Input VAT Capture', 'আয়কর ২০২৩ ধারা ১৬৩ ন্যূনতম কর ফ্লোর ও মূসক ৯.১ ইনপুট ভ্যাট রিবেট দক্ষতা')}
          </h3>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Bangladesh Tax & VAT Cash Efficiency Bridge', 'বাংলাদেশ কর ও ভ্যাট নগদ দক্ষতা বিশ্লেষণ')}
          </p>
        </div>
        <dl className="grid divide-y divide-ql-border rounded-xl border border-ql-border sm:grid-cols-3 sm:divide-x sm:divide-y-0 overflow-hidden">
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Statutory vs Effective Book Tax Rate', 'সংবিধিবদ্ধ বনাম কার্যকর কর হার')}</dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
              27.5% <span className="text-ql-ink-muted">vs</span>{' '}
              {analytics.pbtP > 0n ? pctFormat(Number(analytics.taxP), Number(analytics.pbtP)) : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Book tax provision', 'হিসাবকৃত কর সঞ্চিতি')}: <span className="ql-num">{money(analytics.taxP)}</span>
            </p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('ITA s.163(5) 0.60% Turnover Floor', 'ধারা ১৬৩(৫) ০.৬০% ন্যূনতম কর ফ্লোর')}</dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">{money(analytics.sec163FloorP)}</dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {analytics.sec163FloorP > analytics.taxP && analytics.revP > 0n
                ? L('Minimum turnover tax floor exceeds book tax', 'ন্যূনতম টার্নওভার কর হিসাবকৃত করের চেয়ে বেশি')
                : L('Within regular corporate tax band', 'নিয়মিত কর্পোরেট কর সীমার মধ্যে')}
            </p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Input VAT Rebate Capture Rate', 'ইনপুট ভ্যাট রিবেট অর্জন হার')}</dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-success">
              {pctFormat(Number(analytics.claimedInputVatP), Number(analytics.totalInputVatP))}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Claimable', 'দাবিযোগ্য')}: <span className="ql-num">{money(analytics.claimedInputVatP)}</span> · {L('Blocked', 'বাতিল')}: <span className="ql-num">{money(analytics.blockedInputVatP)}</span>
            </p>
          </div>
        </dl>
      </section>
    </div>
  );
}
