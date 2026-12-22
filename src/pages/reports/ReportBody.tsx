import { localized } from '../../core/i18n';
import {
  type BalanceSheetReport,
  type CashFlowReport,
  type ChangesInEquityReport,
  type ProfitAndLossReport,
  type ReportEnvelope,
  type StatementDrillDownTarget,
  type TrialBalanceReport,
} from '../../reports/api';
import { type SetupAccount } from '../../setup/api';
import { formatTrialBalanceVerification } from '../ledger/trialBalanceProof';
import { statementTotals } from './reportFormat';
import { type TabKey } from './reportOptions';
import { ReportAmount, SectionTable } from './reportUi';
import { SubledgerReportBody } from './SubledgerReportBody';

export function ReportBody({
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
  onDrillDown?: (target: StatementDrillDownTarget) => void;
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
              <dd className="ql-num mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-ql-ink">
                {money(BigInt(entry.value))}
              </dd>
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
            onDrillDown={
              tab === 'CASH_FLOW' && onDrillDown
                ? (target) => onDrillDown({ ...target, sourceLedger: true })
                : onDrillDown
            }
          />
        ))}
        {tab === 'CASH_FLOW' ? (
          <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
            {L('Opening cash', 'প্রারম্ভিক নগদ')}:{' '}
            <span className="ql-num">{money(BigInt((statement as CashFlowReport).openingCashPoisha))}</span> ·{' '}
            {L('Net change', 'নিট পরিবর্তন')}:{' '}
            <span className="ql-num">{money(BigInt((statement as CashFlowReport).netChangePoisha))}</span> ·{' '}
            {L('Closing cash', 'সমাপনী নগদ')}:{' '}
            <span className="ql-num">{money(BigInt((statement as CashFlowReport).closingCashPoisha))}</span>
            <span className="ml-2 text-ql-ink-muted">
              {L('Cash accounts', 'নগদ হিসাব')}:{' '}
              {(statement as CashFlowReport).cashAccountCodes.join(', ') || L('none configured', 'কনফিগার করা নেই')}
            </span>
          </div>
        ) : null}
      </div>
    );
  }

  if (tab === 'CHANGES_IN_EQUITY') {
    const equity = report as ChangesInEquityReport;
    function equityLine(row: ChangesInEquityReport['rows'][number]) {
      const title = L(row.labelEn, row.labelBn);
      if (!onDrillDown) return title;
      return (
        <button
          type="button"
          className="text-start font-medium text-ql-ink underline-offset-2 hover:underline"
          onClick={() => onDrillDown({
            title,
            accountId: row.accountId ?? undefined,
            accountScope: row.kind === 'PROFIT' ? 'profit' : 'equity',
            evidencePeriod: row.kind === 'OPENING' ? 'opening' : row.kind === 'CLOSING' ? 'closing' : undefined,
            sourceLedger: row.accountId === null,
          })}
        >
          {title}
        </button>
      );
    }
    return (
      <div className="space-y-3">
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[900px] text-[12px]">
            <caption className="sr-only">{L('Statement of changes in equity', 'ইকুইটির পরিবর্তনের বিবরণী')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {L('Movement', 'চলাচল')}
                </th>
                <th scope="col" className="text-right">
                  {L('Share capital', 'শেয়ার মূলধন')}
                </th>
                <th scope="col" className="text-right">
                  {L('Retained earnings', 'সঞ্চিত মুনাফা')}
                </th>
                <th scope="col" className="text-right">
                  {L('Reserves', 'সঞ্চিতি')}
                </th>
                <th scope="col" className="text-right">
                  {L('Total', 'মোট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Comparative', 'তুলনামূলক')}
                </th>
              </tr>
            </thead>
            <tbody>
              {equity.rows.map((row) => (
                <tr key={row.key} className={row.kind === 'CLOSING' ? 'font-semibold' : ''}>
                  <td>{equityLine(row)}</td>
                  <td className="text-right">
                    <ReportAmount value={row.shareCapitalPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.retainedEarningsPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.reservesPoisha} money={money} />
                  </td>
                  <td className="text-right font-semibold">
                    <ReportAmount value={row.totalPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.comparativeTotalPoisha} money={money} muted />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {equity.rows.map((row) => (
            <div
              key={row.key}
              className={`ql-card p-3 text-[12px] space-y-1.5 ${row.kind === 'CLOSING' ? 'border-ql-brand font-semibold' : ''}`}
            >
              <div className="font-semibold text-ql-ink">{equityLine(row)}</div>
              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[12px]">
                <div>
                  <span className="text-ql-ink-muted">{L('Share Cap:', 'মূলধন:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.shareCapitalPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Retained:', 'মুনাফা:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.retainedEarningsPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Reserves:', 'সঞ্চিতি:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.reservesPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Total:', 'মোট:')} </span>
                  <span className="ql-num font-bold">
                    <ReportAmount value={row.totalPoisha} money={money} />
                  </span>
                </div>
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
    function openTrialAccount(row: TrialBalanceReport['trialBalance']['rows'][number]) {
      if (onDrillDown) {
        onDrillDown({ accountId: row.accountId, title: L(row.accountNameEn, row.accountNameBn ?? row.accountNameEn) });
      } else {
        onDrillAccount(row.accountId);
      }
    }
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
                <th scope="col" className="text-left">
                  {L('Code', 'কোড')}
                </th>
                <th scope="col" className="text-left">
                  {L('Account', 'হিসাব')}
                </th>
                <th scope="col" className="text-right">
                  {L('Opening Dr', 'উদ্বোধনী ডেবিট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Opening Cr', 'উদ্বোধনী ক্রেডিট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Period Dr', 'মেয়াদ ডেবিট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Period Cr', 'মেয়াদ ক্রেডিট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Closing Dr', 'সমাপনী ডেবিট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Closing Cr', 'সমাপনী ক্রেডিট')}
                </th>
              </tr>
            </thead>
            <tbody>
              {trial.trialBalance.rows.map((row) => (
                <tr key={row.accountId} className="transition-colors hover:bg-ql-brand-soft/25">
                  <td className="ql-num text-ql-ink-muted">{row.accountCode}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => openTrialAccount(row)}
                      className="text-left font-medium text-ql-ink hover:text-ql-brand hover:underline"
                    >
                      {localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}
                    </button>
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.openingDebitPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.openingCreditPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.periodDebitPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.periodCreditPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.closingDebitPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.closingCreditPoisha} money={money} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ql-border border-b-[3px] border-double bg-ql-surface-muted/45 font-semibold">
                <td
                  colSpan={2}
                  className={`text-right text-[12px] text-ql-ink-muted ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.04em]'}`}
                >
                  {L('Totals', 'মোট')}
                </td>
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
                <button
                  type="button"
                  onClick={() => openTrialAccount(row)}
                  className="text-left font-medium text-ql-ink hover:text-ql-brand hover:underline flex-1"
                >
                  {localized(locale, row.accountNameEn, row.accountNameBn ?? row.accountNameEn)}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[12px] pt-1 border-t border-ql-border">
                <div>
                  <span className="text-ql-ink-muted">{L('Op Dr:', 'উদ্বো ডে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.openingDebitPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Op Cr:', 'উদ্বো ক্রে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.openingCreditPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Period Dr:', 'মেয়াদ ডে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.periodDebitPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Period Cr:', 'মেয়াদ ক্রে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.periodCreditPoisha} money={money} />
                  </span>
                </div>
                <div className="font-semibold">
                  <span className="text-ql-ink-muted">{L('Close Dr:', 'সমাপনী ডে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.closingDebitPoisha} money={money} />
                  </span>
                </div>
                <div className="font-semibold">
                  <span className="text-ql-ink-muted">{L('Close Cr:', 'সমাপনী ক্রে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.closingCreditPoisha} money={money} />
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <SubledgerReportBody
      tab={tab}
      report={report}
      locale={locale}
      money={money}
      onOpenJournal={onOpenJournal}
      accounts={accounts}
      page={page}
      onPage={onPage}
    />
  );
}
