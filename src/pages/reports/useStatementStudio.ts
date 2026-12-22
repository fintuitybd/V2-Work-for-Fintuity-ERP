import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import {
  reportsApi,
  type CorporateTaxEntityProfile,
  type GeneralLedgerReport,
  type ReportEnvelope,
  type ReportQuery,
} from '../../reports/api';
import { setupApi } from '../../setup/api';
import { reportPaths } from '../../shell/workstationPaths';
import { apiErrorMessage } from '../setup/setupUi';
import {
  AS_OF_TABS,
  COMPANY_ONLY_TABS,
  COMPARATIVE_TABS,
  REPORT_SUITES,
  reportKey,
  SERVICE_SME_REPORT_TABS,
  tabFromQuery,
  TABS,
  WORKBENCH_TABS,
  type Preset,
  type ReportResult,
  type TabKey,
} from './reportOptions';

export function useStatementStudio() {
  const auth = useAuth();
  const { locale, numeralScript, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const companyId = auth.activeCompany?.id ?? '';

  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const requestedTab =
    TABS.find((entry) => reportPaths[entry.key] === pathname)?.key ??
    tabFromQuery(searchParams.get('report') ?? searchParams.get('tab'));
  const catalogQuery = useQuery({
    queryKey: ['reports', companyId, 'catalog'],
    enabled: Boolean(companyId) && !auth.demoMode,
    queryFn: async () => {
      const [catalog, accounts] = await Promise.all([reportsApi.catalog(companyId), setupApi.accounts(companyId)]);
      return { catalog: catalog.catalog, accounts: accounts.accounts };
    },
  });
  const catalog = catalogQuery.data?.catalog;
  const accounts = catalogQuery.data?.accounts ?? [];
  const loadingCatalog = catalogQuery.isPending;
  const error = catalogQuery.isError ? apiErrorMessage(catalogQuery.error, locale) : null;
  const [preset, setPreset] = useState<Preset>('MONTH');
  const [branchId, setBranchId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [asOf, setAsOf] = useState('');
  const [comparativePeriodId, setComparativePeriodId] = useState('');
  const [glAccountId, setGlAccountId] = useState('');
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

  const tab =
    requestedTab && availableTabs.some((entry) => entry.key === requestedTab) ? requestedTab : 'PROFIT_AND_LOSS';
  const setTab = (key: TabKey) => {
    navigate(reportPaths[key]);
  };
  useEffect(() => {
    setPage(1);
    setDrillDownTarget(null);
    setEvidenceJournalId(null);
  }, [tab]);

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
    ? orderedPeriods.filter(
        (period) => period.fiscalYearId === selectedPeriod.fiscalYearId && period.endDate <= selectedPeriod.endDate,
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
  const to =
    preset === 'CUSTOM'
      ? customTo
      : ((preset === 'YEAR' ? selectedFiscalYear?.endDate : undefined) ?? selectedPeriod?.endDate ?? '');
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
    if (!catalogQuery.data) return;
    const { catalog, accounts } = catalogQuery.data;
    const periods = [...catalog.periods].sort((left, right) => left.startDate.localeCompare(right.startDate));
    const latest = periods.at(-1);
    setBranchId('');
    setPeriodId(latest?.id ?? '');
    setCustomFrom(latest?.startDate ?? '');
    setCustomTo(latest?.endDate ?? '');
    setAsOf(latest?.endDate ?? '');
    setComparativePeriodId(periods.at(-2)?.id ?? '');
    setGlAccountId(accounts.find((account) => account.isActive)?.id ?? '');
    setPage(1);
  }, [catalogQuery.data]);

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
    ? JSON.stringify([companyId, tab, periodId, preset, reportQuery, accountFilter, entityProfile])
    : '';
  const statementQuery = useQuery({
    queryKey: ['reports', companyId, 'statement', reportRequestKey],
    enabled: Boolean(reportRequestKey),
    queryFn: async (): Promise<ReportResult> => {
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
    },
  });
  const reportResult = statementQuery.data;
  const report = reportResult?.report ?? null;
  const loadingReport = Boolean(reportRequestKey) && statementQuery.isFetching;
  const reportError = statementQuery.isError ? apiErrorMessage(statementQuery.error, locale) : null;
  const reportFeedback = feedback?.key === reportRequestKey ? feedback : null;
  const reloadReport = () => {
    void statementQuery.refetch();
  };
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
      download(
        new Blob([response.text], { type: 'text/csv;charset=utf-8' }),
        response.filename ?? `${tab.toLowerCase()}.csv`,
      );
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
        branchId: report.scope.branchScope === 'UNASSIGNED' ? 'UNASSIGNED' : (report.scope.branchId ?? undefined),
        accountId: tab === 'GENERAL_LEDGER' ? (report as GeneralLedgerReport).accountId : undefined,
        rowCount: 0,
      });
      const response = await reportsApi.exportCsv(companyId, reportKey(tab), reportExportQuery(report));
      const base = (response.filename ?? `${tab.toLowerCase()}.csv`).replace(/\.csv$/i, '');
      const { downloadSpreadsheetFromCsv } = await import('../../core/import-export/xlsxEngine');
      downloadSpreadsheetFromCsv(`${base}.xlsx`, response.text);
      setFeedback({
        key: reportRequestKey,
        tone: 'info',
        message: L('XLSX exported and recorded in the audit log.', 'এক্সএলএসএক্স রপ্তানি অডিট লগে নথিভুক্ত হয়েছে।'),
      });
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
        branchId: report.scope.branchScope === 'UNASSIGNED' ? 'UNASSIGNED' : (report.scope.branchId ?? undefined),
        accountId: tab === 'GENERAL_LEDGER' ? (report as GeneralLedgerReport).accountId : undefined,
      });
      return true;
    } catch (caught) {
      setFeedback({ key: reportRequestKey, tone: 'error', message: apiErrorMessage(caught) });
      return false;
    }
  };

  return {
    auth,
    locale,
    numeralScript,
    money,
    L,
    companyId,
    catalogQuery,
    catalog,
    accounts,
    loadingCatalog,
    error,
    preset,
    branchId,
    setBranchId,
    periodId,
    asOf,
    setAsOf,
    comparativePeriodId,
    setComparativePeriodId,
    glAccountId,
    setGlAccountId,
    printReport,
    setPrintReport,
    evidenceJournalId,
    setEvidenceJournalId,
    drillDownTarget,
    setDrillDownTarget,
    page,
    setPage,
    taxEntityProfile,
    setTaxEntityProfile,
    availableTabs,
    availableSuites,
    tab,
    setTab,
    selectedPeriod,
    selectedFiscalYear,
    from,
    to,
    activeSuite,
    suiteTabs,
    selectPeriod,
    selectPreset,
    selectCustomRange,
    branchScopeUnsupported,
    canLoadReport,
    report,
    loadingReport,
    reportError,
    reportFeedback,
    reloadReport,
    hasExportPermission,
    canExport,
    printOpen,
    corporateTax,
    auditPackFiscalYear,
    failedChecks,
    exportCsv,
    exportXlsx,
    openPrint,
    auditPrint,
  };
}
