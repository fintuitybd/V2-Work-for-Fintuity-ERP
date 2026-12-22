import { localized } from '../../core/i18n';
import { addDays } from '../../core/money';
import type { BalanceSheetReport, CashFlowReport, ProfitAndLossReport, ReportScope, StatementDrillDownTarget } from '../../reports/api';
import { type TabKey } from './reportOptions';

export function statementEvidenceDates(
  scope: Pick<ReportScope, 'from' | 'to' | 'asOf'>,
  evidencePeriod?: StatementDrillDownTarget['evidencePeriod'],
): { from: string; to: string } | null {
  const end = scope.to ?? scope.asOf;
  if (!end) return null;
  if (evidencePeriod === 'opening' && scope.from) {
    return { from: '0001-01-01', to: addDays(scope.from, -1) };
  }
  return { from: evidencePeriod === 'closing' ? '0001-01-01' : (scope.from ?? '0001-01-01'), to: end };
}

export function statementTotals(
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
      {
        labelEn: L('Operating profit', 'পরিচালন মুনাফা'),
        labelBn: 'পরিচালন মুনাফা',
        value: totals.operatingProfitPoisha ?? '0',
      },
      {
        labelEn: L('Profit for period', 'সময়কালের মুনাফা'),
        labelBn: 'সময়কালের মুনাফা',
        value: totals.profitForPeriodPoisha ?? '0',
      },
    ];
  }
  if (tab === 'BALANCE_SHEET') {
    const totals = (statement as BalanceSheetReport).totals;
    return [
      { labelEn: L('Total assets', 'মোট সম্পদ'), labelBn: 'মোট সম্পদ', value: totals.totalAssetsPoisha ?? '0' },
      { labelEn: L('Total equity', 'মোট ইকুইটি'), labelBn: 'মোট ইকুইটি', value: totals.equityPoisha ?? '0' },
      {
        labelEn: L('Total liabilities', 'মোট দায়'),
        labelBn: 'মোট দায়',
        value: String(
          BigInt(totals.liabilitiesNonCurrentPoisha ?? '0') + BigInt(totals.liabilitiesCurrentPoisha ?? '0'),
        ),
      },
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

export function poishaToBdtPlain(poisha: bigint): string {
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

export function triggerCsvDownload(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
) {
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
