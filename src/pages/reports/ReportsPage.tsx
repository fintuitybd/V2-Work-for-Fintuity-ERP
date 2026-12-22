import { lazy, Suspense } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { addDays } from '../../core/money';
import { PageHeader } from '../../shell/PageHeader';
import { ErrorBanner, Notice } from '../setup/setupUi';
import { JournalEvidenceModal } from './JournalEvidenceModal';
import { StatementDrillDownDrawer } from './StatementDrillDownDrawer';
import { StatementFilters } from './StatementFilters';
import { StatementReportPanel } from './StatementReportPanel';
import { reportKey } from './reportOptions';

const ReportPrintModal = lazy(async () => {
  const { ReportPrintModal } = await import('./ReportPrintModal');
  return { default: ReportPrintModal };
});

import { DemoReportPreview } from './DemoReportPreview';
import { useStatementStudio } from './useStatementStudio';

export default function ReportsPage() {
  const auth = useAuth();
  return auth.demoMode ? <DemoReportPreview /> : <StatementStudio />;
}

function StatementStudio() {
  const {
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
  } = useStatementStudio();
  if (!auth.activeCompany) {
    return (
      <Notice
        message={L(
          'Select an active company to use reports.',
          'রিপোর্ট ব্যবহার করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।',
        )}
        tone="warning"
      />
    );
  }

  if (loadingCatalog || (catalog && catalog.company.id !== companyId && !error)) {
    return (
      <div className="space-y-4">
        <header className="ql-card p-5 sm:p-6">
          <h1 className="mt-1.5 text-xl font-semibold leading-tight tracking-[-0.03em] text-ql-ink">
            {L('Reports, VAT registers and financial statements', 'রিপোর্ট, ভ্যাট রেজিস্টার ও আর্থিক বিবরণী')}
          </h1>
          <p className="mt-2 max-w-4xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Prepared from posted journals and posted documents. Management accounts — unaudited; statutory return workbenches compile ready-to-review filing schedules.',
              'পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে প্রস্তুত। ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়; সংবিধিবদ্ধ রিটার্ন ওয়ার্কবেঞ্চে পর্যালোচনার উপযোগী তালিকা সংকলিত হয়।',
            )}
          </p>
          <span className="ql-badge ql-badge-warn mt-3 inline-flex">
            {L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}
          </span>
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
    return (
      <ErrorBanner
        message={error ?? L('The report catalog could not be loaded.', 'রিপোর্ট ক্যাটালগ লোড করা যায়নি।')}
        onRetry={() => void catalogQuery.refetch()}
      />
    );
  }

  const scopedFrom = report?.scope.from ?? from;
  const evidencePeriod = drillDownTarget?.evidencePeriod;
  const drillTo =
    evidencePeriod === 'opening' && scopedFrom
      ? addDays(scopedFrom, -1)
      : (report?.scope.asOf ?? report?.scope.to ?? to);
  const drillFrom = report?.scope.asOf || evidencePeriod ? '0001-01-01' : scopedFrom;

  return (
    <div className="space-y-4">
      <PageHeader
        title={L('Statement Studio', 'আর্থিক বিবরণী')}
        description={L(
          'Prepared from posted journals and posted documents for the selected company, branch and period. Management accounts — unaudited; statutory return workbenches compile ready-to-review schedules.',
          'নির্বাচিত কোম্পানি, শাখা ও সময়কালের পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে প্রস্তুত। ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়; সংবিধিবদ্ধ রিটার্ন ওয়ার্কবেঞ্চে পর্যালোচনার উপযোগী তালিকা সংকলিত হয়।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-warning">
              {L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')}
            </span>
            <span className="ql-badge ql-badge-brand">{catalog.company.legalName}</span>
            {selectedPeriod ? <span className="ql-badge ql-badge-neutral ql-num">{selectedPeriod.code}</span> : null}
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
                active
                  ? 'border-ql-brand bg-ql-brand-soft/35 text-ql-brand'
                  : 'text-ql-ink hover:border-ql-border-strong'
              }`}
            >
              <Icon aria-hidden="true" size={16} className="shrink-0" />
              {L(suite.en, suite.bn)}
            </button>
          );
        })}
      </nav>

      <div
        className="ql-card flex flex-wrap items-center gap-1.5 bg-ql-surface-muted/45 p-2.5"
        role="group"
        aria-label={L('Reports in this suite', 'এই বিভাগের রিপোর্টসমূহ')}
      >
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

      <StatementFilters
        L={L}
        accounts={accounts}
        asOf={asOf}
        branchId={branchId}
        branchScopeUnsupported={branchScopeUnsupported}
        canLoadReport={canLoadReport}
        catalog={catalog}
        comparativePeriodId={comparativePeriodId}
        from={from}
        glAccountId={glAccountId}
        loadingReport={loadingReport}
        locale={locale}
        periodId={periodId}
        preset={preset}
        reloadReport={reloadReport}
        selectCustomRange={selectCustomRange}
        selectPeriod={selectPeriod}
        selectPreset={selectPreset}
        setAsOf={setAsOf}
        setBranchId={setBranchId}
        setComparativePeriodId={setComparativePeriodId}
        setGlAccountId={setGlAccountId}
        setPage={setPage}
        setTaxEntityProfile={setTaxEntityProfile}
        tab={tab}
        taxEntityProfile={taxEntityProfile}
        to={to}
      />

      {reportError ? <ErrorBanner message={reportError} onRetry={reloadReport} /> : null}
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

      <StatementReportPanel
        L={L}
        accounts={accounts}
        activeSuite={activeSuite}
        asOf={asOf}
        auditPackFiscalYear={auditPackFiscalYear}
        branchId={branchId}
        canExport={canExport}
        catalog={catalog}
        companyId={companyId}
        corporateTax={corporateTax}
        exportCsv={exportCsv}
        exportXlsx={exportXlsx}
        failedChecks={failedChecks}
        from={from}
        hasExportPermission={hasExportPermission}
        locale={locale}
        money={money}
        openPrint={openPrint}
        page={page}
        periodId={periodId}
        preset={preset}
        report={report}
        selectedFiscalYear={selectedFiscalYear}
        selectedPeriod={selectedPeriod}
        setDrillDownTarget={setDrillDownTarget}
        setEvidenceJournalId={setEvidenceJournalId}
        setGlAccountId={setGlAccountId}
        setPage={setPage}
        setTab={setTab}
        tab={tab}
        to={to}
      />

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

      {drillDownTarget && report ? (
        <StatementDrillDownDrawer
          companyId={companyId}
          target={drillDownTarget}
          branchId={report.scope.branchScope === 'UNASSIGNED' ? 'UNASSIGNED' : (report.scope.branchId ?? undefined)}
          period={{ from: drillFrom, to: drillTo }}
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
