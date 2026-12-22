import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { formatDate } from '../../core/money';
import { type AgeingReport, type JournalListingReport, type StockValuation } from '../../reports/api';
import { GeneralLedgerReportView } from './GeneralLedgerReportView';
import { ReportAmount, ReportEmpty } from './reportUi';

import type { ComponentProps } from 'react';
import type { ReportBody } from './ReportBody';

export function SubledgerReportBody({
  tab,
  report,
  locale,
  money,
  onOpenJournal,
  accounts,
  page,
  onPage,
}: Pick<
  ComponentProps<typeof ReportBody>,
  'tab' | 'report' | 'locale' | 'money' | 'onOpenJournal' | 'accounts' | 'page' | 'onPage'
>) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  if (tab === 'GENERAL_LEDGER') {
    return (
      <GeneralLedgerReportView
        report={report}
        locale={locale}
        money={money}
        onOpenJournal={onOpenJournal}
        accounts={accounts}
      />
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
          {L('Control proof', 'নিয়ন্ত্রণ প্রমাণ')}:{' '}
          <span className="ql-num font-semibold">{ageing.ageing.proof.controlAccountCode}</span>{' '}
          {ageing.ageing.proof.controlAccountName} · {L('GL', 'জিএল')}{' '}
          <span className="ql-num">{money(BigInt(ageing.ageing.proof.glBalancePoisha))}</span> ·{' '}
          {L('Subledger', 'সাবলেজার')}{' '}
          <span className="ql-num">{money(BigInt(ageing.ageing.proof.subledgerPoisha))}</span> ·{' '}
          {L('Difference', 'পার্থক্য')}{' '}
          <span className="ql-num">{money(BigInt(ageing.ageing.proof.differencePoisha))}</span>
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[1000px] text-[12px]">
            <caption className="sr-only">{L('Ageing open items', 'এজিং খোলা আইটেম')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {L('Document', 'ডকুমেন্ট')}
                </th>
                <th scope="col" className="text-left">
                  {L('Party', 'পক্ষ')}
                </th>
                <th scope="col" className="text-left">
                  {L('Due date', 'পরিশোধের তারিখ')}
                </th>
                <th scope="col" className="text-right">
                  {L('Outstanding', 'বকেয়া')}
                </th>
                <th scope="col" className="text-left">
                  {L('Bucket', 'বাকেট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Days overdue', 'বিলম্বিত দিন')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-ql-ink-muted">
                    {L('No open items at this date.', 'এই তারিখে কোনো খোলা আইটেম নেই।')}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={String(row.documentId)}>
                    <td className="ql-num font-medium">{String(row.documentNo ?? row.supplierInvoiceNo ?? '—')}</td>
                    <td>{String(row.partyNameEn ?? '')}</td>
                    <td className="ql-num">{String(row.dueDate ?? '')}</td>
                    <td className="text-right">
                      <ReportAmount value={String(row.outstandingPoisha ?? '0')} money={money} />
                    </td>
                    <td>{String(row.bucket ?? '')}</td>
                    <td className="text-right ql-num">{String(row.daysOverdue ?? '')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="md:hidden space-y-3">
          {rows.length === 0 ? (
            <div className="ql-card p-3 text-center text-ql-ink-muted text-[12px]">
              {L('No open items at this date.', 'এই তারিখে কোনো খোলা আইটেম নেই।')}
            </div>
          ) : (
            rows.map((row) => (
              <div key={String(row.documentId)} className="ql-card p-3 text-[12px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="ql-num font-semibold text-ql-ink">
                    {String(row.documentNo ?? row.supplierInvoiceNo ?? '—')}
                  </span>
                  <span className="ql-badge ql-badge-neutral text-[12px]">{String(row.bucket ?? '')}</span>
                </div>
                <p className="font-medium text-ql-ink">{String(row.partyNameEn ?? '')}</p>
                <div className="flex items-center justify-between pt-1 border-t border-ql-border text-[12px]">
                  <span className="ql-num text-ql-ink-muted">
                    {L('Due:', 'পরিশোধ:')} {String(row.dueDate ?? '')} ({String(row.daysOverdue ?? '0')}d)
                  </span>
                  <span className="ql-num font-bold text-ql-ink">
                    <ReportAmount value={String(row.outstandingPoisha ?? '0')} money={money} />
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }
  if (tab === 'STOCK_VALUATION') {
    const stock = report as StockValuation;
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3 text-[12px] text-ql-ink">
          {L('Total stock value', 'মোট স্টক মূল্য')}:{' '}
          <span className="ql-num font-semibold text-ql-ink">{money(BigInt(stock.totalValuePoisha))}</span>
          {' · '}
          {L('Inventory GL', 'ইনভেন্টরি জিএল')}:{' '}
          <span className="ql-num">{money(BigInt(String(stock.glProof.inventoryGlPoisha ?? '0')))}</span>
          {' · '}
          {L('Difference', 'পার্থক্য')}:{' '}
          <span className="ql-num">{money(BigInt(String(stock.glProof.differencePoisha ?? '0')))}</span>
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="ql-table w-full min-w-[950px] text-[12px]">
            <caption className="sr-only">
              {L('Stock valuation by item and warehouse', 'আইটেম ও গুদাম অনুযায়ী স্টক মূল্যায়ন')}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {L('SKU', 'এসকেইউ')}
                </th>
                <th scope="col" className="text-left">
                  {L('Item', 'আইটেম')}
                </th>
                <th scope="col" className="text-left">
                  {L('Warehouse', 'গুদাম')}
                </th>
                <th scope="col" className="text-right">
                  {L('Quantity', 'পরিমাণ')}
                </th>
                <th scope="col" className="text-right">
                  {L('Value', 'মূল্য')}
                </th>
                <th scope="col" className="text-right">
                  {L('Unit cost', 'একক ব্যয়')}
                </th>
              </tr>
            </thead>
            <tbody>
              {stock.rows.map((row) => (
                <tr key={`${row.itemId}-${row.warehouseId}`}>
                  <td className="ql-num">{row.sku}</td>
                  <td>{localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}</td>
                  <td className="ql-num">{row.warehouseCode}</td>
                  <td className="text-right ql-num">{row.quantity}</td>
                  <td className="text-right">
                    <ReportAmount value={row.valuePoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={row.weightedUnitCostPoisha} money={money} />
                  </td>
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
              <p className="font-semibold text-ql-ink">
                {localized(locale, row.itemNameEn, row.itemNameBn ?? row.itemNameEn)}
              </p>
              <div className="grid grid-cols-3 gap-1 pt-1 border-t border-ql-border text-[12px]">
                <div>
                  <span className="text-ql-ink-muted">{L('Qty:', 'পরিমাণ:')} </span>
                  <span className="ql-num font-bold">{row.quantity}</span>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Rate:', 'দর:')} </span>
                  <span className="ql-num">
                    <ReportAmount value={row.weightedUnitCostPoisha} money={money} />
                  </span>
                </div>
                <div className="text-right font-semibold">
                  <span className="text-ql-ink-muted">{L('Val:', 'মূল্য:')} </span>
                  <span className="ql-num text-ql-ink">
                    <ReportAmount value={row.valuePoisha} money={money} />
                  </span>
                </div>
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
                <th scope="col" className="text-left">
                  {L('Number', 'নম্বর')}
                </th>
                <th scope="col" className="text-left">
                  {L('Date', 'তারিখ')}
                </th>
                <th scope="col" className="text-left">
                  {L('Branch', 'শাখা')}
                </th>
                <th scope="col" className="text-left">
                  {L('Source', 'উৎস')}
                </th>
                <th scope="col" className="text-left">
                  {L('Narration', 'বিবরণ')}
                </th>
                <th scope="col" className="text-left">
                  {L('Status', 'অবস্থা')}
                </th>
                <th scope="col" className="text-right">
                  {L('Debit', 'ডেবিট')}
                </th>
                <th scope="col" className="text-right">
                  {L('Credit', 'ক্রেডিট')}
                </th>
              </tr>
            </thead>
            <tbody>
              {listing.entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="ql-num font-medium">
                    {entry.journalNumber ?? '—'}
                    {entry.reversalJournalNumber ? (
                      <span className="ml-1 text-ql-danger">→ {entry.reversalJournalNumber}</span>
                    ) : null}
                  </td>
                  <td className="ql-num">{formatDate(entry.postingDate, locale)}</td>
                  <td className="ql-num">{entry.branchCode ?? L('Unassigned', 'অনির্ধারিত')}</td>
                  <td>
                    {humanizeEnumLabel(entry.sourceModule, locale)}
                    {entry.sourceDocRef ? ` · ${entry.sourceDocRef}` : ''}
                  </td>
                  <td>{entry.narrationEn}</td>
                  <td>{humanizeEnumLabel(entry.status, locale)}</td>
                  <td className="text-right">
                    <ReportAmount value={entry.totalDebitPoisha} money={money} />
                  </td>
                  <td className="text-right">
                    <ReportAmount value={entry.totalCreditPoisha} money={money} />
                  </td>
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
                <span>
                  {humanizeEnumLabel(entry.sourceModule, locale)}
                  {entry.sourceDocRef ? ` · ${entry.sourceDocRef}` : ''}
                </span>
                <span className="ql-badge ql-badge-neutral text-[12px]">{humanizeEnumLabel(entry.status, locale)}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-ql-border text-[12px]">
                <span>
                  {L('Dr:', 'ডে:')}{' '}
                  <span className="ql-num font-medium">
                    <ReportAmount value={entry.totalDebitPoisha} money={money} />
                  </span>
                </span>
                <span>
                  {L('Cr:', 'ক্রে:')}{' '}
                  <span className="ql-num font-medium">
                    <ReportAmount value={entry.totalCreditPoisha} money={money} />
                  </span>
                </span>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
          <span>
            {L('Showing', 'দেখানো হচ্ছে')}{' '}
            <span className="ql-num">
              {listing.entries.length} / {listing.total}
            </span>
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onPage(Math.max(1, page - 1))}
              disabled={page <= 1}
              className="ql-btn ql-btn-secondary min-h-11 text-[12px]"
            >
              {L('Previous', 'পূর্ববর্তী')}
            </button>
            <button
              type="button"
              onClick={() => onPage(page + 1)}
              disabled={listing.entries.length < listing.limit}
              className="ql-btn ql-btn-secondary min-h-11 text-[12px]"
            >
              {L('Next', 'পরবর্তী')}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return <ReportEmpty messageEn="Choose a report." messageBn="একটি রিপোর্ট নির্বাচন করুন।" locale={locale} />;
}
