import { FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { localized } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { Dialog } from '../../components/ui/Dialog';
import { reportReviewLabel } from './reportUi';
import type {
  AgeingReport,
  BalanceSheetReport,
  CashFlowReport,
  ChangesInEquityReport,
  GeneralLedgerReport,
  JournalListingReport,
  Mushak65Report,
  Mushak68Report,
  Mushak610Report,
  ProfitAndLossReport,
  ReportEnvelope,
  ReportKey,
  ReportSection,
  StockValuation,
  TrialBalanceReport,
  VatRegisterReport,
  VatReturnDraft,
  WithholdingRegister,
} from '../../reports/api';

const PRINT_CSS = `
@media print {
  @page { size: A4 portrait; margin: 12mm 10mm 14mm; }
  html, body { background: #ffffff !important; }
  #root { display: none !important; }
  .ql-report-print-dialog {
    position: static !important; inset: auto !important;
    width: auto !important; max-width: none !important; max-height: none !important;
    border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
    background: #ffffff !important; padding: 0 !important; margin: 0 !important;
  }
  .ql-report-print-dialog > div:not(:has(.ql-report-print-sheet)),
  .ql-report-print-dialog button[aria-label],
  .ql-report-print-chrome { display: none !important; }
  .ql-report-print-scroll { overflow: visible !important; padding: 0 !important; margin: 0 !important; background: #ffffff !important; }
  .ql-report-print-sheet {
    width: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important;
    border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
    page-break-after: always; break-after: page;
  }
  .ql-report-print-sheet:last-child { page-break-after: auto; break-after: auto; }
  .ql-report-print-sheet table { page-break-inside: auto; }
  .ql-report-print-sheet thead { display: table-header-group; }
  .ql-report-print-sheet tfoot { display: table-footer-group; }
  .ql-report-print-sheet tr { page-break-inside: avoid; }
  .ql-report-print-sheet * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

export interface PrintPaginationMeta {
  isPaginated: boolean;
  isTruncated: boolean;
  shownCount: number | null;
  totalCount: number | null;
  rowStart: number | null;
  rowEnd: number | null;
  scopeLabel: string | null;
}

export function computePrintPaginationMeta(
  report: ReportEnvelope,
  reportKey: ReportKey | string,
  locale: Locale,
  numeral: 'latin' | 'bn' = locale === 'bn-BD' ? 'bn' : 'latin',
): PrintPaginationMeta {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  let shownCount: number;
  let totalCount: number;
  let rowStart: number;
  let rowEnd: number;

  if (reportKey === 'VAT_SALES_REGISTER' || reportKey === 'VAT_PURCHASE_REGISTER') {
    const reg = report as VatRegisterReport;
    const page = Math.max(1, reg.page || 1);
    const pageSize = Math.max(1, reg.pageSize || 100);
    shownCount = reg.rows.length;
    totalCount = reg.lineCount;
    rowStart = shownCount > 0 ? (page - 1) * pageSize + 1 : 0;
    rowEnd = shownCount > 0 ? rowStart + shownCount - 1 : 0;
  } else if (reportKey === 'JOURNAL_LISTING') {
    const listing = report as JournalListingReport;
    shownCount = listing.entries.length;
    totalCount = listing.total;
    rowStart = shownCount > 0 ? (listing.offset || 0) + 1 : 0;
    rowEnd = shownCount > 0 ? (listing.offset || 0) + shownCount : 0;
  } else {
    return {
      isPaginated: false,
      isTruncated: false,
      shownCount: null,
      totalCount: null,
      rowStart: null,
      rowEnd: null,
      scopeLabel: null,
    };
  }

  const startText = formatCount(rowStart, numeral);
  const endText = formatCount(rowEnd, numeral);
  const totalText = formatCount(totalCount, numeral);
  const zeroText = formatCount(0, numeral);
  const scopeLabel =
    shownCount === 0
      ? L(
          `Current page only · ${zeroText} of ${totalText} rows`,
          `শুধু বর্তমান পৃষ্ঠা · মোট ${totalText} সারির মধ্যে ${zeroText}টি`,
        )
      : L(
          `Current page only · rows ${startText}–${endText} of ${totalText}`,
          `শুধু বর্তমান পৃষ্ঠা · সারি ${startText}–${endText} (মোট ${totalText})`,
        );

  return {
    isPaginated: true,
    isTruncated: shownCount < totalCount,
    shownCount,
    totalCount,
    rowStart,
    rowEnd,
    scopeLabel,
  };
}

function sectionTable(section: ReportSection, money: MoneyFn, locale: Locale): JSX.Element {
  return (
    <div key={section.key} className="mb-4 overflow-x-auto print:overflow-visible">
      <h3 className={`mb-1 border-b border-black pb-1 text-[12px] font-bold ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.08em]'}`}>
        {localized(locale, section.titleEn, section.titleBn)}
      </h3>
      <table className="w-full border-collapse text-[9pt]">
        <caption className="sr-only">{localized(locale, section.titleEn, section.titleBn)}</caption>
        <thead>
          <tr>
            <th scope="col" className="border border-black px-1 py-0.5 text-left">{localized(locale, 'Account', 'হিসাব')}</th>
            <th scope="col" className="border border-black px-1 py-0.5 text-right">{localized(locale, 'Current', 'চলতি')}</th>
            <th scope="col" className="border border-black px-1 py-0.5 text-right">{localized(locale, 'Comparative', 'তুলনামূলক')}</th>
          </tr>
        </thead>
        <tbody>
          {section.lines.map((line) => (
            <tr key={`${section.key}:${line.accountId ?? line.accountNameEn}`}>
              <td className="border border-black px-1 py-0.5">
                {line.accountCode ? <><span className="ql-num">{line.accountCode}</span> — </> : ''}
                {localized(locale, line.accountNameEn, line.accountNameBn ?? line.accountNameEn)}
              </td>
              <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(line.amountPoisha))}</td>
              <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(line.comparativePoisha))}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className="border border-black px-1 py-0.5">{localized(locale, 'Section total', 'অংশের মোট')}</td>
            <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(section.totalPoisha))}</td>
            <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(section.comparativeTotalPoisha))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

type MoneyFn = (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
type Locale = 'en-BD' | 'bn-BD';

export function ReportPrintModal({
  open,
  report,
  reportKey,
  locale,
  numeral,
  money,
  canExportFull = false,
  onExportCsv,
  onExportXlsx,
  onClose,
  onPrint,
}: {
  open: boolean;
  report: ReportEnvelope;
  reportKey: ReportKey | string;
  locale: Locale;
  numeral?: 'latin' | 'bn';
  money: MoneyFn;
  canExportFull?: boolean;
  onExportCsv?: () => void;
  onExportXlsx?: () => void;
  onClose: () => void;
  onPrint: (format: 'PDF' | 'PRINT') => Promise<boolean>;
}) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const pagination = computePrintPaginationMeta(report, reportKey, locale, numeral);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="full"
      maxWidth="58rem"
      title={L('Report print preview', 'রিপোর্ট প্রিন্ট প্রিভিউ')}
      description={L('A4 · same figures as the screen · no audit opinion', 'এ৪ · স্ক্রিনের মতো একই সংখ্যা · কোনো নিরীক্ষা মতামত নেই')}
      closeLabel={L('Close', 'বন্ধ')}
      className="ql-report-print-dialog"
    >
      <style>{PRINT_CSS}</style>
      <div className="ql-report-print-chrome mb-3 flex flex-wrap items-center justify-between gap-2 rounded-ql border border-ql-border bg-ql-surface-muted/60 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-ql-ink-muted">
            {localized(locale, report.titleEn, report.titleBn)}
          </p>
          {pagination.scopeLabel ? (
            <p className="ql-num mt-0.5 text-[12px] font-semibold text-ql-ink">
              {pagination.scopeLabel}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pagination.isPaginated && canExportFull && onExportCsv ? (
            <button
              type="button"
              onClick={onExportCsv}
              className="ql-btn ql-btn-secondary min-h-10 text-[12.5px]"
            >
              <FileText size={14} aria-hidden="true" /> {L('Export full CSV', 'সম্পূর্ণ সিএসভি রপ্তানি')}
            </button>
          ) : null}
          {pagination.isPaginated && canExportFull && onExportXlsx ? (
            <button
              type="button"
              onClick={onExportXlsx}
              className="ql-btn ql-btn-secondary min-h-10 text-[12.5px]"
            >
              <FileSpreadsheet size={14} aria-hidden="true" /> {L('Export full XLSX', 'সম্পূর্ণ এক্সএলএসএক্স রপ্তানি')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              void onPrint('PDF').then((ok) => {
                if (ok) window.print();
              });
            }}
            className="ql-btn ql-btn-primary min-h-10 text-[13px]"
          >
            <Printer size={14} aria-hidden="true" /> {L('Print this page or save it as a PDF', 'এই পৃষ্ঠা প্রিন্ট করুন বা পিডিএফ হিসেবে সংরক্ষণ করুন')}
          </button>
        </div>
      </div>
      <ReportPrintPreviewSheet report={report} reportKey={reportKey} locale={locale} numeral={numeral} money={money} />
    </Dialog>
  );
}

/**
 * Printable A4 report sheet, exported separately from the portal Dialog so server-rendered
 * verification can inspect its disclosures and large signed poisha formatting directly.
 */
export function ReportPrintPreviewSheet({
  report,
  reportKey,
  locale,
  numeral,
  money,
}: {
  report: ReportEnvelope;
  reportKey: ReportKey | string;
  locale: Locale;
  numeral?: 'latin' | 'bn';
  money: MoneyFn;
}) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const effectiveNumeral: 'latin' | 'bn' = numeral ?? (locale === 'bn-BD' ? 'bn' : 'latin');
  const isVatDraft = reportKey === 'VAT_RETURN_DRAFT';
  const statement = ['PROFIT_AND_LOSS', 'BALANCE_SHEET', 'CASH_FLOW'].includes(reportKey);
  const rawReport = report as unknown as Record<string, unknown>;
  const hasBin = Boolean(report.scope.companyBin?.trim());
  const isPartialBranch = report.scope.branchScope !== 'ALL';
  const branchScopeText =
    report.scope.branchScope === 'UNASSIGNED'
      ? L('Unassigned branch entries only (partial scope)', 'শুধু অনির্ধারিত শাখার এন্ট্রি (আংশিক পরিসর)')
      : report.scope.branchScope === 'BRANCH'
        ? L(
            `Branch: ${report.scope.branchName ?? report.scope.branchCode ?? 'Selected branch'} (partial scope)`,
            `শাখা: ${report.scope.branchName ?? report.scope.branchCode ?? 'নির্বাচিত শাখা'} (আংশিক পরিসর)`,
          )
        : L('Company-wide (all branches)', 'কোম্পানি-ব্যাপী (সকল শাখা)');

  const pagination = computePrintPaginationMeta(report, reportKey, locale, effectiveNumeral);
  const isPaginated = pagination.isPaginated;
  const isTruncatedView = pagination.isTruncated;
  const showDraftOrPartialBanner =
    report.reviewStatus !== 'APPROVED' || isPartialBranch || isVatDraft || isPaginated || !hasBin;

  return (
      <div className="ql-report-print-scroll overflow-x-auto rounded-ql bg-ql-surface-muted/70 p-2 sm:p-4">
        <div className="ql-report-print-sheet mx-auto min-h-[297mm] w-full max-w-[210mm] border border-black/20 bg-white p-8 text-black shadow-2xl">
          <header className="border-b-2 border-black pb-3">
            <p className={`text-[9pt] font-bold ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.14em]'}`}>
              {report.scope.companyName}
            </p>
            <h1 className="mt-1 text-[15pt] font-bold leading-tight">{localized(locale, report.titleEn, report.titleBn)}</h1>
            <p className="mt-1 text-[9pt]">
              {localized(locale, report.scope.labelEn, report.scope.labelBn)} · {branchScopeText}
            </p>
            <p className="mt-0.5 text-[9pt]">
              {L('BIN', 'বিআইএন')}:{' '}
              {hasBin
                ? `${report.scope.companyBin} (${L('Company-recorded, unverified', 'কোম্পানির রেকর্ডকৃত, যাচাইবিহীন')})`
                : L('Not recorded (unregistered / missing)', 'রেকর্ডকৃত নয় (অনিবন্ধিত / অনুপস্থিত)')}{' '}
              · {L('Template', 'টেমপ্লেট')}: <span className="ql-num">{report.template.version}</span>
            </p>
            {pagination.scopeLabel ? (
              <p className="ql-num mt-1 inline-block border border-black bg-black/[0.05] px-2 py-0.5 text-[8.5pt] font-bold">
                {pagination.scopeLabel}
              </p>
            ) : null}
            <p className={`mt-1 text-[9pt] font-bold ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.08em]'}`}>
              {isVatDraft
                ? localized(locale, 'Internal Draft — Prepared for Review (Not Filed)', 'অভ্যন্তরীণ খসড়া — পর্যালোচনার জন্য প্রস্তুত (দাখিলকৃত নয়)')
                : statement
                  ? L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়')
                  : L(report.template.labelEn, report.template.labelBn)}
            </p>
          </header>

          {showDraftOrPartialBanner ? (
            <section
              aria-label={L('Draft and scope disclosure', 'খসড়া ও পরিসর ঘোষণা')}
              className="mt-3 border border-black bg-black/[0.04] p-2.5 text-[9pt] leading-snug"
            >
              <p className="font-bold">
                {L('Draft / Partial Scope Disclosure', 'খসড়া ও আংশিক পরিসর ঘোষণা')} · {reportReviewLabel(report.reviewStatus, locale)}
              </p>
              <p className="mt-1">
                {L('Source', 'উৎস')}: {report.template.source} · {L('Filing claim', 'দাখিল দাবি')}: {L('None (unaudited)', 'নেই (নিরীক্ষাবিহীন)')}
              </p>
              {isPartialBranch ? (
                <p className="mt-0.5 font-semibold">
                  {L('Partial branch scope active:', 'আংশিক শাখা পরিসর সক্রিয়:')} {branchScopeText}
                </p>
              ) : null}
              {isPaginated ? (
                <p className="mt-0.5 font-semibold">
                  {isTruncatedView
                    ? L(
                        `${pagination.scopeLabel}. Export CSV/XLSX for the complete dataset.`,
                        `${pagination.scopeLabel}। সম্পূর্ণ ডেটার জন্য CSV/XLSX রপ্তানি করুন।`,
                      )
                    : L(
                        `${pagination.scopeLabel}. Export CSV/XLSX for the complete immutable register.`,
                        `${pagination.scopeLabel}। সম্পূর্ণ অপরিবর্তনীয় রেজিস্টারের জন্য CSV/XLSX রপ্তানি করুন।`,
                      )}
                </p>
              ) : null}
            </section>
          ) : null}

          <section className="mt-3 border border-black/40 p-2 text-[8.5pt]">
            <p className="font-bold">{L('Control checks', 'নিয়ন্ত্রণ পরীক্ষা')}</p>
            <ul className="mt-1 list-disc pl-4">
              {report.checks.map((check) => (
                <li key={check.key}>
                  {check.passed ? L('PASS', 'উত্তীর্ণ') : L('FAIL', 'ব্যর্থ')} — {localized(locale, check.labelEn, check.labelBn)}
                  {check.differencePoisha && check.differencePoisha !== '0'
                    ? ` (${L('difference', 'পার্থক্য')}: ${money(BigInt(check.differencePoisha))})`
                    : ''}
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-4">
            {statement ? (
              <>
                {(report as ProfitAndLossReport | BalanceSheetReport | CashFlowReport).sections.map((section) =>
                  sectionTable(section, money, locale),
                )}
                <table className="mb-4 w-full border-collapse text-[8.5pt]">
                  <caption className="sr-only">{L('Statement summary totals', 'বিবরণীর সারসংক্ষেপ')}</caption>
                  <tbody>
                    {reportKey === 'PROFIT_AND_LOSS'
                      ? [
                          ['Revenue', 'রাজস্ব', (report as ProfitAndLossReport).totals.revenuePoisha],
                          ['Gross profit', 'মোট মুনাফা', (report as ProfitAndLossReport).totals.grossProfitPoisha],
                          ['Operating profit', 'পরিচালন মুনাফা', (report as ProfitAndLossReport).totals.operatingProfitPoisha],
                          ['Profit before tax', 'করপূর্ব মুনাফা', (report as ProfitAndLossReport).totals.profitBeforeTaxPoisha],
                          ['Income tax expense', 'আয়কর ব্যয়', (report as ProfitAndLossReport).totals.taxExpensePoisha],
                          ['Profit for the period', 'সময়কালের মুনাফা', (report as ProfitAndLossReport).totals.profitForPeriodPoisha],
                        ].map(([en, bn, value]) => (
                          <tr key={en} className={en === 'Profit for the period' ? 'font-bold' : ''}>
                            <td className="border border-black px-1 py-0.5">{localized(locale, en!, bn!)}</td>
                            <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(value!))}</td>
                          </tr>
                        ))
                      : null}
                    {reportKey === 'BALANCE_SHEET'
                      ? [
                          ['Total assets', 'মোট সম্পদ', (report as BalanceSheetReport).totals.totalAssetsPoisha],
                          ['Total equity', 'মোট ইকুইটি', (report as BalanceSheetReport).totals.equityPoisha],
                          ['Total liabilities', 'মোট দায়', String(BigInt((report as BalanceSheetReport).totals.liabilitiesNonCurrentPoisha) + BigInt((report as BalanceSheetReport).totals.liabilitiesCurrentPoisha))],
                          ['Total equity and liabilities', 'মোট ইকুইটি ও দায়', (report as BalanceSheetReport).totals.totalEquityAndLiabilitiesPoisha],
                          ['Imbalance (must be zero)', 'অসামঞ্জস্য (শূন্য হতে হবে)', (report as BalanceSheetReport).totals.imbalancePoisha],
                        ].map(([en, bn, value]) => (
                          <tr key={en} className={en === 'Imbalance (must be zero)' ? 'font-bold' : ''}>
                            <td className="border border-black px-1 py-0.5">{localized(locale, en!, bn!)}</td>
                            <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(value!))}</td>
                          </tr>
                        ))
                      : null}
                    {reportKey === 'CASH_FLOW'
                      ? [
                          ['Opening cash', 'প্রারম্ভিক নগদ', (report as CashFlowReport).openingCashPoisha],
                          ['Net movement in cash', 'নগদে নিট পরিবর্তন', (report as CashFlowReport).netChangePoisha],
                          ['Closing cash', 'সমাপনী নগদ', (report as CashFlowReport).closingCashPoisha],
                        ].map(([en, bn, value]) => (
                          <tr key={en} className={en === 'Closing cash' ? 'font-bold' : ''}>
                            <td className="border border-black px-1 py-0.5">{localized(locale, en!, bn!)}</td>
                            <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(value!))}</td>
                          </tr>
                        ))
                      : null}
                  </tbody>
                </table>
              </>
            ) : null}

            {reportKey === 'CHANGES_IN_EQUITY' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[9pt]">
                <caption className="sr-only">{L('Statement of changes in equity', 'ইকুইটির পরিবর্তন বিবরণী')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Movement', 'চলাচল')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Share capital', 'শেয়ার মূলধন')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Retained earnings', 'সঞ্চিত মুনাফা')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Reserves', 'সঞ্চিতি')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Total', 'মোট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(report as ChangesInEquityReport).rows.map((row) => (
                    <tr key={row.key}>
                      <td className="border border-black px-1 py-0.5">{L(row.labelEn, row.labelBn)}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.shareCapitalPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.retainedEarningsPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.reservesPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.totalPoisha))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'TRIAL_BALANCE' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[7.5pt]">
                <caption className="sr-only">{L('Trial balance', 'রেওয়ামিল')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Code', 'কোড')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Account', 'হিসাব')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Opening Dr', 'উদ্বোধনী ডেবিট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Opening Cr', 'উদ্বোধনী ক্রেডিট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Period Dr', 'মেয়াদ ডেবিট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Period Cr', 'মেয়াদ ক্রেডিট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Closing Dr', 'সমাপনী ডেবিট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Closing Cr', 'সমাপনী ক্রেডিট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(report as TrialBalanceReport).trialBalance.rows.map((row) => (
                    <tr key={row.accountId}>
                      <td className="ql-num border border-black px-1 py-0.5">{row.accountCode}</td>
                      <td className="border border-black px-1 py-0.5">{localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.openingDebitPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.openingCreditPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.periodDebitPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.periodCreditPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.closingDebitPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.closingCreditPoisha))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'GENERAL_LEDGER' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('General ledger', 'সাধারণ খতিয়ান')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Journal', 'জার্নাল')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Narration', 'বিবরণ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Debit', 'ডেবিট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Credit', 'ক্রেডিট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(report as GeneralLedgerReport).lines.map((line) => (
                    <tr key={`${line.journalId}-${line.lineNo}`}>
                      <td className="ql-num border border-black px-1 py-0.5">{line.postingDate}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{line.journalNumber ?? ''}</td>
                      <td className="border border-black px-1 py-0.5">{line.narration}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(line.debitPoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(line.creditPoisha))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'AR_AGEING' || reportKey === 'AP_AGEING' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Ageing schedule', 'বকেয়া বিবরণী')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Document', 'ডকুমেন্ট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Party', 'পক্ষ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Due', 'পরিশোধ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Outstanding', 'বকেয়া')}</th>
                  </tr>
                </thead>
                <tbody>
                  {((report as AgeingReport).ageing.rows as Array<Record<string, unknown>>).map((row) => (
                    <tr key={String(row.documentId)}>
                      <td className="ql-num border border-black px-1 py-0.5">{String(row.documentNo ?? row.supplierInvoiceNo ?? '')}</td>
                      <td className="border border-black px-1 py-0.5">{String(row.partyNameEn ?? '')}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{String(row.dueDate ?? '')}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(String(row.outstandingPoisha ?? '0')))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'STOCK_VALUATION' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Stock valuation', 'মজুদ মূল্যায়ন')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('SKU', 'এসকেইউ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Item', 'আইটেম')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Warehouse', 'গুদাম')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Quantity', 'পরিমাণ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Value', 'মূল্য')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(report as StockValuation).rows.map((row) => (
                    <tr key={`${row.itemId}-${row.warehouseId}`}>
                      <td className="ql-num border border-black px-1 py-0.5">{row.sku}</td>
                      <td className="border border-black px-1 py-0.5">{localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}</td>
                      <td className="border border-black px-1 py-0.5">{row.warehouseCode}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{row.quantity}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.valuePoisha))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'VAT_SALES_REGISTER' || reportKey === 'VAT_PURCHASE_REGISTER' ? (() => {
              const reg = report as VatRegisterReport;
              const pageBasePoisha = reg.rows.reduce((sum, row) => sum + BigInt(row.basePoisha ?? '0'), 0n);
              const pageVatPoisha = reg.rows.reduce((sum, row) => sum + BigInt(row.vatPoisha ?? '0'), 0n);
              const totalBasePoisha = BigInt(reg.totals?.basePoisha ?? '0');
              const totalVatPoisha = BigInt(reg.totals?.vatPoisha ?? '0');
              const startText = formatCount(pagination.rowStart ?? 0, effectiveNumeral);
              const endText = formatCount(pagination.rowEnd ?? 0, effectiveNumeral);
              const totalRowsText = formatCount(pagination.totalCount ?? reg.rows.length, effectiveNumeral);
              return (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('VAT register', 'মূসক রেজিস্টার')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Document', 'ডকুমেন্ট')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Mushak serial', 'মূসক সিরিয়াল')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Party', 'পক্ষ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Category', 'শ্রেণি')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Base', 'বেস')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('VAT', 'ভ্যাট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {reg.rows.map((row) => (
                    <tr key={`${row.documentId}-${row.lineNo}`}>
                      <td className="ql-num border border-black px-1 py-0.5">{row.documentDate}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{row.documentNo ?? ''}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{row.statutorySerial ?? ''}</td>
                      <td className="border border-black px-1 py-0.5">{row.partyNameEn}</td>
                      <td className="border border-black px-1 py-0.5">{row.taxCategory}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.basePoisha))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(row.vatPoisha))}</td>
                    </tr>
                  ))}
                  <tr className="bg-black/[0.03] font-semibold">
                    <td colSpan={5} className="ql-num border border-black px-1 py-0.5 text-right">
                      {reg.rows.length > 0
                        ? L(
                            `Current page subtotal (rows ${startText}–${endText})`,
                            `বর্তমান পৃষ্ঠার উপমোট (সারি ${startText}–${endText})`,
                          )
                        : L('Current page subtotal', 'বর্তমান পৃষ্ঠার উপমোট')}
                    </td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">{money(pageBasePoisha)}</td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">{money(pageVatPoisha)}</td>
                  </tr>
                  <tr className="bg-black/[0.06] font-bold">
                    <td colSpan={5} className="ql-num border border-black px-1 py-0.5 text-right">
                      {L(
                        `Full register total (${totalRowsText} rows)`,
                        `সম্পূর্ণ রেজিস্টার মোট (${totalRowsText} সারি)`,
                      )}
                    </td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">{money(totalBasePoisha)}</td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">{money(totalVatPoisha)}</td>
                  </tr>
                </tbody>
              </table>
              </div>
              );
            })() : null}

            {reportKey === 'VAT_RETURN_DRAFT' ? (
              <div className="space-y-3">
                {(report as VatReturnDraft).parts.map((part) => (
                  <div key={part.part} className="overflow-x-auto print:overflow-visible">
                    <h3 className="border-b border-black pb-1 text-[10pt] font-bold">{part.part}. {localized(locale, part.titleEn, part.titleBn)}</h3>
                    <table className="mt-1 w-full border-collapse text-[8.5pt]">
                      <caption className="sr-only">{part.part}. {localized(locale, part.titleEn, part.titleBn)}</caption>
                      <tbody>
                        {part.rows.map((row) => (
                          <tr key={`${part.part}:${row.labelEn}`}>
                            <td className="border border-black px-1 py-0.5">{localized(locale, row.labelEn, row.labelBn)}</td>
                            <td className="ql-num border border-black px-1 py-0.5 text-right">{row.amountPoisha !== '0' ? money(BigInt(row.amountPoisha)) : row.note ?? '—'}</td>
                          </tr>
                        ))}
                        <tr className="font-bold">
                          <td className="border border-black px-1 py-0.5">{L('Part total', 'অংশের মোট')}</td>
                          <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(part.totalPoisha))}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            ) : null}

            {reportKey === 'WITHHOLDING_REGISTER' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Withholding tax register', 'উৎসে কর রেজিস্টার')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Tax', 'কর')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Period', 'সময়কাল')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Party', 'পক্ষ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Base', 'বেস')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Amount', 'পরিমাণ')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(report as WithholdingRegister).rows.map((row) => (
                    <tr key={String(row.liabilityId)}>
                      <td className="border border-black px-1 py-0.5">{String(row.taxType)}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{String(row.taxPeriod)}</td>
                      <td className="border border-black px-1 py-0.5">{String(row.partyNameEn)}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(String(row.basePoisha)))}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{money(BigInt(String(row.amountPoisha)))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'JOURNAL_LISTING' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Journal listing', 'জার্নাল তালিকা')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Number', 'নম্বর')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Source', 'উৎস')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Narration', 'বিবরণ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Status', 'অবস্থা')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(report as JournalListingReport).entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="ql-num border border-black px-1 py-0.5">{entry.journalNumber ?? ''}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{entry.postingDate}</td>
                      <td className="border border-black px-1 py-0.5">{entry.sourceModule}</td>
                      <td className="border border-black px-1 py-0.5">{entry.narrationEn}</td>
                      <td className="border border-black px-1 py-0.5">{entry.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'MUSHAK_6_5' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Mushak 6.5 branch transfer register', 'মূসক ৬.৫ শাখা স্থানান্তর রেজিস্টার')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Mushak-6.5 Serial', 'মূসক-৬.৫ ক্রমিক')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Transfer Date', 'স্থানান্তর তারিখ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Source Warehouse', 'প্রেরণকারী গুদাম')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Destination Warehouse', 'গ্রহণকারী গুদাম')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Vehicle', 'যানবাহন')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Value (BDT)', 'মূল্য (টাকা)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {((report as Mushak65Report).rows ?? []).map((row) => (
                    <tr key={row.id}>
                      <td className="ql-num border border-black px-1 py-0.5 font-bold">{row.mushak65Serial}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{row.transferDate}</td>
                      <td className="border border-black px-1 py-0.5">
                        {row.sourceWarehouseCode} — {row.sourceWarehouseName}
                      </td>
                      <td className="border border-black px-1 py-0.5">
                        {row.destinationWarehouseCode} — {row.destinationWarehouseName}
                      </td>
                      <td className="ql-num border border-black px-1 py-0.5">{row.vehicleNo ?? '—'}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">
                        {money(BigInt(row.totalValuePoisha ?? '0'))}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td colSpan={5} className="border border-black px-1 py-0.5 text-right">
                      {L('Total Branch Transfer Value', 'মোট শাখা স্থানান্তর মূল্য')}
                    </td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">
                      {money(BigInt((report as Mushak65Report).totalValuePoisha ?? '0'))}
                    </td>
                  </tr>
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'MUSHAK_6_8' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8.5pt]">
                <caption className="sr-only">{L('Mushak 6.8 debit note register', 'মূসক ৬.৮ ডেবিট নোট রেজিস্টার')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Debit Note Serial', 'ডেবিট নোট ক্রমিক')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Original Challan', 'মূল চালান')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Supplier & BIN', 'সরবরাহকারী ও বিআইএন')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Reason', 'কারণ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Base (BDT)', 'ভিত্তি মূল্য')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('VAT (BDT)', 'ভ্যাট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {((report as Mushak68Report).rows ?? []).map((row) => (
                    <tr key={row.documentId}>
                      <td className="ql-num border border-black px-1 py-0.5 font-bold">{row.debitNoteSerial}</td>
                      <td className="ql-num border border-black px-1 py-0.5">{row.returnDate}</td>
                      <td className="ql-num border border-black px-1 py-0.5">
                        {row.originalMushak63Serial ?? row.originalInvoiceNo}
                      </td>
                      <td className="border border-black px-1 py-0.5">
                        {row.partyNameEn} {row.partyBin ? `(${row.partyBin})` : ''}
                      </td>
                      <td className="border border-black px-1 py-0.5">{row.reason}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">
                        {money(BigInt(row.basePoisha ?? '0'))}
                      </td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">
                        {money(BigInt(row.vatPoisha ?? '0'))}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td colSpan={5} className="border border-black px-1 py-0.5 text-right">
                      {L('Total Debit Note Adjustments', 'মোট ডেবিট নোট সমন্বয়')}
                    </td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">
                      {money(BigInt((report as Mushak68Report).totalBasePoisha ?? '0'))}
                    </td>
                    <td className="ql-num border border-black px-1 py-0.5 text-right">
                      {money(BigInt((report as Mushak68Report).totalVatPoisha ?? '0'))}
                    </td>
                  </tr>
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'MUSHAK_6_10' ? (
              <div className="space-y-4">
                <div className="overflow-x-auto print:overflow-visible">
                  <h3 className="mb-1 border-b border-black pb-1 text-[9.5pt] font-bold">
                    {L(
                      'Part Ka — Purchase Challans Exceeding BDT 2,00,000',
                      'অংশ ক — ২,০০,০০০ টাকার অধিক মূল্যের ক্রয় চালানপত্রের তথ্য',
                    )}
                  </h3>
                  <table className="w-full border-collapse text-[8.5pt]">
                    <caption className="sr-only">{L('Mushak 6.10 high value purchases', 'মূসক ৬.১০ উচ্চ মূল্যের ক্রয়')}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Challan No', 'চালান নম্বর')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Issue Date', 'ইস্যু তারিখ')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Seller Name & Address', 'বিক্রেতার নাম ও ঠিকানা')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Seller BIN / NID', 'বিআইএন / এনআইডি')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Value (BDT)', 'মূল্য')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('VAT (BDT)', 'মূসক')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {((report as Mushak610Report).purchasesOver200k ?? []).map((row) => (
                        <tr key={`P-${row.documentId}`}>
                          <td className="ql-num border border-black px-1 py-0.5">{row.challanSerial ?? row.documentNo ?? ''}</td>
                          <td className="ql-num border border-black px-1 py-0.5">{row.issueDate}</td>
                          <td className="border border-black px-1 py-0.5">
                            {row.counterpartyName}
                            {row.counterpartyAddress ? ` · ${row.counterpartyAddress}` : ''}
                          </td>
                          <td className="ql-num border border-black px-1 py-0.5">
                            {row.counterpartyBin ?? L('UNREGISTERED', 'অনিবন্ধিত')}
                          </td>
                          <td className="ql-num border border-black px-1 py-0.5 text-right">
                            {money(BigInt(row.valuePoisha ?? '0'))}
                          </td>
                          <td className="ql-num border border-black px-1 py-0.5 text-right">
                            {money(BigInt(row.vatPoisha ?? '0'))}
                          </td>
                        </tr>
                      ))}
                      <tr className="font-bold">
                        <td colSpan={4} className="border border-black px-1 py-0.5 text-right">
                          {L('Total High-Value Purchases', 'মোট উচ্চ-মূল্যের ক্রয়')}
                        </td>
                        <td colSpan={2} className="ql-num border border-black px-1 py-0.5 text-right">
                          {money(BigInt((report as Mushak610Report).totalPurchaseValuePoisha ?? '0'))}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="overflow-x-auto print:overflow-visible">
                  <h3 className="mb-1 border-b border-black pb-1 text-[9.5pt] font-bold">
                    {L(
                      'Part Kha — Sales Challans Exceeding BDT 2,00,000',
                      'অংশ খ — ২,০০,০০০ টাকার অধিক মূল্যের বিক্রয় চালানপত্রের তথ্য',
                    )}
                  </h3>
                  <table className="w-full border-collapse text-[8.5pt]">
                    <caption className="sr-only">{L('Mushak 6.10 high value sales', 'মূসক ৬.১০ উচ্চ মূল্যের বিক্রয়')}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Challan No', 'চালান নম্বর')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Issue Date', 'ইস্যু তারিখ')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Buyer Name & Address', 'ক্রেতার নাম ও ঠিকানা')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Buyer BIN / NID', 'বিআইএন / এনআইডি')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Value (BDT)', 'মূল্য')}</th>
                        <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('VAT (BDT)', 'মূসক')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {((report as Mushak610Report).salesOver200k ?? []).map((row) => (
                        <tr key={`S-${row.documentId}`}>
                          <td className="ql-num border border-black px-1 py-0.5">{row.challanSerial ?? row.documentNo ?? ''}</td>
                          <td className="ql-num border border-black px-1 py-0.5">{row.issueDate}</td>
                          <td className="border border-black px-1 py-0.5">
                            {row.counterpartyName}
                            {row.counterpartyAddress ? ` · ${row.counterpartyAddress}` : ''}
                          </td>
                          <td className="ql-num border border-black px-1 py-0.5">
                            {row.counterpartyBin ?? L('UNREGISTERED', 'অনিবন্ধিত')}
                          </td>
                          <td className="ql-num border border-black px-1 py-0.5 text-right">
                            {money(BigInt(row.valuePoisha ?? '0'))}
                          </td>
                          <td className="ql-num border border-black px-1 py-0.5 text-right">
                            {money(BigInt(row.vatPoisha ?? '0'))}
                          </td>
                        </tr>
                      ))}
                      <tr className="font-bold">
                        <td colSpan={4} className="border border-black px-1 py-0.5 text-right">
                          {L('Total High-Value Sales', 'মোট উচ্চ-মূল্যের বিক্রয়')}
                        </td>
                        <td colSpan={2} className="ql-num border border-black px-1 py-0.5 text-right">
                          {money(BigInt((report as Mushak610Report).totalSalesValuePoisha ?? '0'))}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {reportKey === 'MUSHAK_6_2_1' ? (
              <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-[8pt]">
                <caption className="sr-only">{L('Mushak 6.2.1 purchase and sale register', 'মূসক ৬.২.১ ক্রয়-বিক্রয় হিসাব')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Date', 'তারিখ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-left">{L('Item / SKU', 'পণ্য / এসকেইউ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Opening Qty', 'প্রারম্ভিক জের')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Purchase Qty', 'ক্রয় পরিমাণ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Purchase Value', 'ক্রয় মূল্য')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Supply Qty', 'সরবরাহ পরিমাণ')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Supply Value', 'সরবরাহ মূল্য')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('VAT', 'মূসক')}</th>
                    <th scope="col" className="border border-black px-1 py-0.5 text-right">{L('Closing Qty', 'সমাপনী জের')}</th>
                  </tr>
                </thead>
                <tbody>
                  {((rawReport.rows as Array<Record<string, unknown>> | undefined) ?? []).map((row, idx) => (
                    <tr key={String(row.id ?? `${row.itemId ?? idx}-${idx}`)}>
                      <td className="ql-num border border-black px-1 py-0.5">{String(row.date ?? row.documentDate ?? '—')}</td>
                      <td className="border border-black px-1 py-0.5">
                        {String(row.sku ?? '') ? <><span className="ql-num">{String(row.sku)}</span> — </> : ''}
                        {String(row.itemNameEn ?? row.description ?? '')}
                      </td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{String(row.openingQty ?? '0')}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{String(row.purchaseQty ?? '0')}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">
                        {money(BigInt(String(row.purchaseValuePoisha ?? '0')))}
                      </td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{String(row.salesQty ?? row.supplyQty ?? '0')}</td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">
                        {money(BigInt(String(row.salesValuePoisha ?? row.supplyValuePoisha ?? '0')))}
                      </td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">
                        {money(BigInt(String(row.vatPoisha ?? '0')))}
                      </td>
                      <td className="ql-num border border-black px-1 py-0.5 text-right">{String(row.closingQty ?? '0')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}

            {reportKey === 'CORPORATE_TAX' ? (
              <div className="space-y-3 overflow-x-auto print:overflow-visible">
                <h3 className="border-b border-black pb-1 text-[10pt] font-bold">
                  {L(
                    'Income Tax Act 2023 — Corporate Tax & Section 163 Minimum Tax Schedule',
                    'আয়কর আইন ২০২৩ — কর্পোরেট কর ও ধারা ১৬৩ ন্যূনতম কর তফসিল',
                  )}
                </h3>
                <table className="w-full border-collapse text-[8.5pt]">
                  <caption className="sr-only">{L('Corporate tax computation schedule', 'কর্পোরেট কর গণনা তফসিল')}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="border border-black px-1.5 py-1 text-left">{L('Statutory Computation Line', 'সংবিধিবদ্ধ কর গণনা বিবরণ')}</th>
                      <th scope="col" className="border border-black px-1.5 py-1 text-left">{L('ITA 2023 Reference', 'আয়কর আইন ২০২৩ সূত্র')}</th>
                      <th scope="col" className="border border-black px-1.5 py-1 text-right">{L('Amount (BDT)', 'পরিমাণ (টাকা)')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [
                        L('Accounting Profit Before Tax (per Profit & Loss)', 'হিসাবগত করপূর্ব মুনাফা (লাভ-ক্ষতি বিবরণী অনুযায়ী)'),
                        'ITA 2023 Part IV',
                        String(rawReport.accountingProfitPoisha ?? '0'),
                      ],
                      [
                        L('Add: Inadmissible Deductions (Sec 55 — Cash >50k, Excess Perquisites, Unverified WHT)', 'যোগ: অননুমোদিত ব্যয় (ধারা ৫৫ — নগদ >৫০ হাজার, অতিরিক্ত সুবিধা, উৎস কর বিহীন ব্যয়)'),
                        'Section 55',
                        String(rawReport.inadmissibleAdditionsPoisha ?? '0'),
                      ],
                      [
                        L('Less: Admissible Tax Depreciation & Allowances (Third Schedule)', 'বাদ: অনুমোদিত কর অবচয় ও ভাতা (তৃতীয় তফসিল)'),
                        '3rd Schedule',
                        String(rawReport.admissibleDeductionsPoisha ?? '0'),
                      ],
                      [
                        L('Assessable Taxable Business Income', 'করযোগ্য ব্যবসায়িক আয়'),
                        'Net Assessable',
                        String(rawReport.taxableIncomePoisha ?? '0'),
                      ],
                      [
                        L('1. Regular Corporate Tax Liability', '১. নিয়মিত কর্পোরেট কর দায়'),
                        'Finance Act Rate',
                        String(rawReport.regularTaxPoisha ?? '0'),
                      ],
                      [
                        L('2. Minimum Tax on Gross Receipts (Section 163(5))', '২. মোট প্রাপ্তির ওপর ন্যূনতম কর (ধারা ১৬৩(৫))'),
                        'Section 163(5)',
                        String(rawReport.minimumTaxGrossReceiptsPoisha ?? '0'),
                      ],
                      [
                        L('3. Minimum Tax from Source AIT Deductions (Section 163(2))', '৩. উৎসে কর্তিত অগ্রিম আয়কর ন্যূনতম দায় (ধারা ১৬৩(২))'),
                        'Section 163(2)',
                        String(rawReport.minimumTaxAdvanceAitPoisha ?? '0'),
                      ],
                      [
                        L('Final Statutory Tax Provision — Higher of (1), (2), or (3)', 'চূড়ান্ত সংবিধিবদ্ধ কর দায় — (১), (২) বা (৩)-এর মধ্যে সর্বোচ্চ'),
                        'Section 163',
                        String(rawReport.finalTaxLiabilityPoisha ?? '0'),
                      ],
                    ].map(([label, ref, val], idx) => (
                      <tr key={ref} className={idx === 3 || idx === 7 ? 'bg-black/[0.04] font-bold' : ''}>
                        <td className="border border-black px-1.5 py-1">{label}</td>
                        <td className="ql-num border border-black px-1.5 py-1">{ref}</td>
                        <td className="ql-num border border-black px-1.5 py-1 text-right">{money(BigInt(val))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          <footer className="mt-6 border-t border-black pt-2 text-[8pt]">
            <p>
              {L(
                'Prepared from posted journals and posted documents for the selected company, branch and period. Management accounts — unaudited.',
                'নির্বাচিত কোম্পানি, শাখা এবং সময়কালের পোস্টকৃত জার্নাল ও ডকুমেন্ট থেকে প্রস্তুত। ব্যবস্থাপনা হিসাব — নিরীক্ষিত নয়।',
              )}
            </p>
            <p className="mt-1">
              {L('Generated', 'তৈরি')}: {new Date(report.generatedAt).toISOString()} · {L('Template', 'টেমপ্লেট')}: {report.template.version} · {L('Review status', 'পর্যালোচনা অবস্থা')}: {reportReviewLabel(report.reviewStatus, locale)}
            </p>
            {isPaginated ? (
              <p className="ql-num mt-1 font-semibold">
                {L(
                  `${pagination.scopeLabel}. Use CSV/XLSX export for the full register or listing.`,
                  `${pagination.scopeLabel}। সম্পূর্ণ রেজিস্টার বা তালিকার জন্য সিএসভি/এক্সএলএসএক্স রপ্তানি ব্যবহার করুন।`,
                )}
              </p>
            ) : null}
          </footer>
        </div>
      </div>
  );
}
