import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { type GeneralLedgerReport } from '../../reports/api';
import { formatDate as formatLedgerDate } from '../ledger/ledgerUi';
import { ReportAmount } from './reportUi';

import type { ComponentProps } from 'react';
import type { ReportBody } from './ReportBody';

export function GeneralLedgerReportView({
  report,
  locale,
  money,
  onOpenJournal,
  accounts,
}: Pick<ComponentProps<typeof ReportBody>, 'report' | 'locale' | 'money' | 'onOpenJournal' | 'accounts'>) {
  const L = (en: string, bn: string) => localized(locale, en, bn);

  const ledger = report as GeneralLedgerReport;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
        <span>
          <span className="ql-num font-semibold">{ledger.accountCode}</span> —{' '}
          {localized(locale, ledger.accountNameEn, ledger.accountNameBn ?? ledger.accountNameEn)}
        </span>
        <span className="ql-num">
          {L('Opening', 'উদ্বোধনী')}: {money(BigInt(ledger.openingNetPoisha))} · {L('Closing', 'সমাপনী')}:{' '}
          {money(BigInt(ledger.closingNetPoisha))}
        </span>
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="ql-table w-full min-w-[900px] text-[12px]">
          <caption className="sr-only">{L('General ledger detail', 'সাধারণ খাতা বিবরণ')}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">
                {L('Date', 'তারিখ')}
              </th>
              <th scope="col" className="text-left">
                {L('Journal', 'জার্নাল')}
              </th>
              <th scope="col" className="text-left">
                {L('Narration', 'বিবরণ')}
              </th>
              <th scope="col" className="text-right">
                {L('Debit', 'ডেবিট')}
              </th>
              <th scope="col" className="text-right">
                {L('Credit', 'ক্রেডিট')}
              </th>
              <th scope="col" className="text-right">
                {L('Running', 'চলমান')}
              </th>
            </tr>
          </thead>
          <tbody>
            {ledger.lines.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-ql-ink-muted">
                  {L('No posted lines in this range.', 'এই পরিসরে কোনো পোস্টকৃত লাইন নেই।')}
                </td>
              </tr>
            ) : (
              ledger.lines.map((line) => (
                <tr key={`${line.journalId}-${line.lineNo}`}>
                  <td className="ql-num">{formatLedgerDate(line.postingDate, locale)}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => onOpenJournal(line.journalId)}
                      className="ql-num font-medium text-ql-brand hover:underline"
                    >
                      {line.journalNumber ?? line.journalId.slice(0, 8)}
                    </button>
                    {line.reversalJournalNumber ? (
                      <span className="ml-1 ql-num text-[12px] text-ql-danger">→ {line.reversalJournalNumber}</span>
                    ) : null}
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {humanizeEnumLabel(line.status, locale)} · {humanizeEnumLabel(line.sourceModule, locale)}
                    </p>
                  </td>
                  <td>{line.narration}</td>
                  <td className="text-right">
                    <ReportAmount value={line.debitPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={line.creditPoisha} money={money} />
                  </td>
                  <td className="text-right ql-num">{money(BigInt(line.runningNetPoisha))}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="md:hidden space-y-3">
        {ledger.lines.length === 0 ? (
          <div className="ql-card p-3 text-center text-ql-ink-muted text-[12px]">
            {L('No posted lines in this range.', 'এই পরিসরে কোনো পোস্টকৃত লাইন নেই।')}
          </div>
        ) : (
          ledger.lines.map((line) => (
            <div key={`${line.journalId}-${line.lineNo}`} className="ql-card p-3 text-[12px] space-y-1.5">
              <div className="flex items-center justify-between border-b border-ql-border pb-1">
                <span className="ql-num text-[12px] text-ql-ink-muted">
                  {formatLedgerDate(line.postingDate, locale)}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenJournal(line.journalId)}
                  className="ql-num text-ql-brand hover:underline text-[12px]"
                >
                  #{line.journalNumber ?? line.journalId.slice(0, 8)}
                </button>
              </div>
              <p className="text-ql-ink">{line.narration}</p>
              <div className="grid grid-cols-3 gap-1 pt-1 text-[12px]">
                <div>
                  <span className="text-ql-ink-muted">{L('Dr:', 'ডে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={line.debitPoisha} money={money} />
                  </span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Cr:', 'ক্রে:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={line.creditPoisha} money={money} />
                  </span>
                </div>
                <div className="text-right font-semibold">
                  <span className="text-ql-ink-muted">{L('Run:', 'চলমান:')} </span>
                  <span className="ql-num">{money(BigInt(line.runningNetPoisha))}</span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      <p className="text-[12px] text-ql-ink-muted">
        {L(
          'Open the journal from the ledger workspace to see its audit trail and source document.',
          'অডিট ট্রেইল ও উৎস ডকুমেন্ট দেখতে লেজার ওয়ার্কস্পেস থেকে জার্নাল খুলুন।',
        )}
      </p>
      <p className="text-[12px] text-ql-ink-muted">
        {accounts.length} {L('accounts available for drill-down', 'হিসাব ড্রিল-ডাউনের জন্য উপলব্ধ')}
      </p>
    </div>
  );
}
