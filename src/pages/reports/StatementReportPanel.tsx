import { FileSpreadsheet, FileText, Printer, ShieldCheck, TriangleAlert } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { localized } from '../../core/i18n';
import {
  type CorporateTaxScheduleDto,
  type ItaSection30AuditDto,
  type ReportCatalog,
  type ReportEnvelope,
} from '../../reports/api';
import { type SetupAccount } from '../../setup/api';
import { CfoAnalyticsOverview } from './CfoAnalyticsOverview';
import { QuarterlyTaxReturnWorkbench } from './QuarterlyTaxReturnWorkbench';
import { ReportBody } from './ReportBody';
import { type Preset, type TabKey } from './reportOptions';
import { CheckList, TemplateBadge } from './reportUi';
const WithholdingReturnPage = lazy(async () => {
  const { WithholdingReturnPage } = await import('./WithholdingReturnPage');
  return { default: WithholdingReturnPage };
});
const CorporateTaxItaPanel = lazy(() => import('./CorporateTaxItaPanel'));
const VatMushakRegistersPanel = lazy(() => import('./VatMushakRegistersPanel'));

function ReportPanelLoading({ locale }: { locale: 'en-BD' | 'bn-BD' }) {
  return (
    <div
      className="ql-skeleton h-40 w-full"
      role="status"
      aria-label={localized(locale, 'Loading report', 'রিপোর্ট লোড হচ্ছে')}
    />
  );
}

type Props = {
  L: (en: string, bn: string) => string;
  accounts: SetupAccount[];
  activeSuite: import('./reportOptions').SuiteKey;
  asOf: string;
  auditPackFiscalYear: { id: string; label: string; startDate: string; endDate: string; status: string } | undefined;
  branchId: string;
  canExport: boolean;
  catalog: ReportCatalog;
  companyId: string;
  corporateTax: { schedule: CorporateTaxScheduleDto; audit: ItaSection30AuditDto } | undefined;
  exportCsv: () => Promise<void>;
  exportXlsx: () => Promise<void>;
  failedChecks: import('../../reports/api').ReportCheck[];
  from: string;
  hasExportPermission: boolean;
  locale: import('../../core/i18n').Locale;
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  openPrint: () => void;
  page: number;
  periodId: string;
  preset: Preset;
  report: ReportEnvelope | null;
  selectedFiscalYear: { id: string; label: string; startDate: string; endDate: string; status: string } | null;
  selectedPeriod: {
    id: string;
    code: string;
    label: string;
    startDate: string;
    endDate: string;
    status: string;
    fiscalYearId: string;
  } | null;
  setDrillDownTarget: import('react').Dispatch<
    import('react').SetStateAction<{
      noteRef?: string;
      accountCode?: string;
      accountId?: string;
      title?: string;
    } | null>
  >;
  setEvidenceJournalId: import('react').Dispatch<import('react').SetStateAction<string | null>>;
  setGlAccountId: import('react').Dispatch<import('react').SetStateAction<string>>;
  setPage: import('react').Dispatch<import('react').SetStateAction<number>>;
  setTab: (tab: TabKey) => void;
  tab: TabKey;
  to: string;
};

export function StatementReportPanel({
  L,
  accounts,
  activeSuite,
  asOf,
  auditPackFiscalYear,
  branchId,
  canExport,
  catalog,
  companyId,
  corporateTax,
  exportCsv,
  exportXlsx,
  failedChecks,
  from,
  hasExportPermission,
  locale,
  money,
  openPrint,
  page,
  periodId,
  preset,
  report,
  selectedFiscalYear,
  selectedPeriod,
  setDrillDownTarget,
  setEvidenceJournalId,
  setGlAccountId,
  setPage,
  setTab,
  tab,
  to,
}: Props) {
  return (
    <>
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
                    {report.canExport
                      ? L('Export checks passed', 'রপ্তানি পরীক্ষা উত্তীর্ণ')
                      : L('Export blocked', 'রপ্তানি বন্ধ')}
                  </span>
                ) : null}
              </div>
              <h2 className="mt-2 text-[21px] font-semibold tracking-[-0.025em] text-ql-ink">
                {localized(locale, report.titleEn, report.titleBn)}
              </h2>
              <p className="mt-1 text-[12.5px] text-ql-ink-muted">
                {report.scope.companyName}
                {report.scope.branchName
                  ? ` · ${report.scope.branchName}`
                  : report.scope.branchScope === 'UNASSIGNED'
                    ? ` · ${L('Unassigned', 'অনির্ধারিত')}`
                    : ` · ${L('All branches', 'সব শাখা')}`}
                {' · '}
                {localized(locale, report.scope.labelEn, report.scope.labelBn)}
                {report.scope.comparativeLabelEn
                  ? ` · ${L('Comparative', 'তুলনামূলক')}: ${localized(locale, report.scope.comparativeLabelEn, report.scope.comparativeLabelBn ?? report.scope.comparativeLabelEn)}`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {tab !== 'CORPORATE_TAX' && hasExportPermission ? (
                <>
                  <button
                    type="button"
                    onClick={() => void exportCsv()}
                    disabled={!canExport}
                    className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
                  >
                    <FileText size={14} /> {L('CSV', 'সিএসভি')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportXlsx()}
                    disabled={!canExport}
                    className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
                  >
                    <FileSpreadsheet size={14} /> {L('XLSX', 'এক্সএলএসএক্স')}
                  </button>
                </>
              ) : null}
              {hasExportPermission ? (
                <button
                  type="button"
                  onClick={openPrint}
                  disabled={!canExport}
                  className="ql-btn ql-btn-primary min-h-11 text-[13px]"
                  data-testid={corporateTax ? 'print-ita-2023-working-paper-btn' : undefined}
                >
                  <Printer size={14} />{' '}
                  {tab === 'CORPORATE_TAX'
                    ? L('Print ITA working paper', 'আয়কর ওয়ার্কিং পেপার প্রিন্ট')
                    : L('Print / PDF', 'প্রিন্ট / পিডিএফ')}
                </button>
              ) : null}
            </div>
          </div>

          {!report.canExport ? (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-ql-danger/35 bg-ql-danger-soft p-3 text-[12px] text-ql-ink"
            >
              <p className="flex items-start gap-1.5 font-semibold">
                <TriangleAlert size={13} className="mt-0.5 shrink-0 text-ql-danger" />
                {L(
                  'Export is blocked until every blocking control check passes.',
                  'প্রতিটি বাধ্যতামূলক নিয়ন্ত্রণ পরীক্ষা উত্তীর্ণ না হওয়া পর্যন্ত রপ্তানি বন্ধ থাকে।',
                )}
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
              ? L(
                  'Management accounts — unaudited. Prepared for internal financial oversight and professional tax review.',
                  'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়। অভ্যন্তরীণ আর্থিক তদারকি ও পেশাদার কর পর্যালোচনার জন্য প্রস্তুত।',
                )
              : L(report.template.labelEn, report.template.labelBn)}{' '}
            {L('Template', 'টেমপ্লেট')}: {report.template.version}
            {!corporateTax ? (
              <>
                {' '}
                · {L('Generated', 'তৈরি')}:{' '}
                {new Date(report.generatedAt).toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-GB')}
              </>
            ) : null}
          </p>
        </section>
      ) : null}
    </>
  );
}
