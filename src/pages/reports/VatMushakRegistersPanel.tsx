import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { formatDate } from '../../core/money';
import { reportsApi } from '../../reports/api';
import type {
  Mushak610Report,
  Mushak621Report,
  Mushak65Report,
  Mushak68Report,
  ReportEnvelope,
  VatRegisterReport,
  VatReturnDraft,
  WithholdingRegister,
} from '../../reports/api';
import { ExceptionList } from './reportUi';

export interface VatMushakRegistersPanelProps {
  report: ReportEnvelope;
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  page: number;
  onPage: (page: number) => void;
  companyId: string;
  fiscalYearId?: string;
}

type RegisterRow = { key: string; cells: ReactNode[] };

function RegisterTable({ caption, columns, rows, numeric = [] }: {
  caption: string;
  columns: string[];
  rows: RegisterRow[];
  numeric?: number[];
}) {
  return (
    <div>
      <div className="hidden overflow-x-auto focus-visible:outline-ql-accent md:block" tabIndex={0} role="region" aria-label={caption}>
        <table className="ql-table w-full min-w-[850px] text-[12px]">
          <caption className="sr-only">{caption}</caption>
          <thead><tr>{columns.map((label, index) => (
            <th scope="col" key={label} className={numeric.includes(index) ? 'text-right' : 'text-left'}>{label}</th>
          ))}</tr></thead>
          <tbody>{rows.map(({ key, cells }) => (
            <tr key={key}>{cells.map((value, index) => (
              <td key={columns[index]} className={numeric.includes(index) ? 'ql-num text-right' : undefined}>{value}</td>
            ))}</tr>
          ))}</tbody>
        </table>
      </div>
      <div className="space-y-2 md:hidden" role="region" aria-label={caption}>
        {rows.map(({ key, cells }) => (
          <dl key={key} className="ql-card grid grid-cols-2 gap-2 p-3 text-[12px]">
            {cells.map((value, index) => (
              <div key={columns[index]} className="min-w-0">
                <dt className="text-ql-ink-muted">{columns[index]}</dt>
                <dd className="ql-num break-words text-ql-ink">{value}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </div>
  );
}

export default function VatMushakRegistersPanel({
  report, locale, money, page, onPage, companyId, fiscalYearId,
}: VatMushakRegistersPanelProps) {
  const { hasCompanyPermission } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const downloadAuditPack = async () => {
    if (!fiscalYearId) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const response = await fetch(reportsApi.auditPackUrl(companyId, fiscalYearId), { credentials: 'include' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(typeof payload?.message === 'string' ? payload.message : '');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `audit-pack-${fiscalYearId}.xlsx`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setDownloadError(caught instanceof Error && caught.message ? caught.message : L(
        'The audit pack could not be downloaded.', 'নিরীক্ষা প্যাক ডাউনলোড করা যায়নি।',
      ));
    } finally {
      setDownloading(false);
    }
  };
  const label = (value: string) => humanizeEnumLabel(value, locale);
  const date = (value: string) => formatDate(value, locale);
  const amount = (value: string | number | null | undefined) => (
    <span className="ql-num">{value == null ? '—' : money(BigInt(value))}</span>
  );
  const rate = (value: string | number | null | undefined) => {
    if (value == null) return '—';
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return '—';
    const digits = String(Math.trunc(numeric)).padStart(3, '0');
    return `${digits.slice(0, -2)}.${digits.slice(-2)}%`;
  };
  const totals = (entries: Array<[string, ReactNode]>) => (
    <dl className="flex flex-wrap gap-2">{entries.map(([name, value]) => (
      <div key={name} className="ql-badge ql-badge-neutral gap-1">
        <dt>{name}</dt><dd className="ql-num font-semibold">{value}</dd>
      </div>
    ))}</dl>
  );
  const noEntries = L('No posted entries in this period.', 'এই সময়কালে কোনো পোস্টকৃত এন্ট্রি নেই।');
  const base = L('Base', 'ভিত্তিমূল্য');
  const vatLabel = L('VAT', 'মূসক');
  const dateLabel = L('Date', 'তারিখ');
  const bin = L('BIN', 'বিআইএন');
  const party = L('Party', 'পক্ষ');
  const rateHeading = L('Rate', 'হার');
  const valueHeading = L('Value (BDT)', 'মূল্য (টাকা)');
  const title = L(report.titleEn, report.titleBn);
  const table = (caption: string, columns: string[], rows: RegisterRow[], numeric: number[]) => (
    rows.length > 0 ? <RegisterTable {...{ caption, columns, rows, numeric }} /> : (
      <p className="ql-card p-4 text-center text-[12px] text-ql-ink-muted">{noEntries}</p>
    )
  );

  let content: ReactNode;
  switch (report.reportKey) {
    case 'VAT_SALES_REGISTER':
    case 'VAT_PURCHASE_REGISTER': {
      const register = report as VatRegisterReport;
      const sales = register.direction === 'SALES';
      const category = L('Category', 'শ্রেণি');
      const lineCount = L('Lines', 'লাইন');
      const sd = L('SD', 'এসডি');
      const claimable = L('Claimable', 'দাবিযোগ্য');
      const disallowed = L('Disallowed', 'বাতিল');
      const directionTotals: Array<[string, ReactNode]> = sales
        ? [[sd, amount(register.totals.sdPoisha)], [L('Credit note VAT', 'ক্রেডিট নোট মূসক'), amount(register.totals.creditNoteVatPoisha)]]
        : [[claimable, amount(register.totals.claimablePoisha)], [disallowed, amount(register.totals.disallowedPoisha)]];
      const columns = [
        dateLabel, L('Document', 'ডকুমেন্ট'), L('Mushak serial', 'মূসক সিরিয়াল'), party, bin,
        L('Description', 'বিবরণ'), L('Quantity', 'পরিমাণ'), category, rateHeading, base, sd, vatLabel,
      ];
      const rows = register.rows.map((row) => ({
        key: `${row.documentId}-${row.lineNo}`,
        cells: [
          date(row.documentDate), <>{row.documentNo ?? '—'} <small className="block text-[12px] text-ql-ink-muted">{label(row.documentType)}</small></>,
          row.statutorySerial ?? '—', row.partyNameEn, row.partyBin ?? '—', row.description,
          row.quantity == null ? '—' : [row.quantity, row.unit].filter(Boolean).join(' '),
          label(row.taxCategory), rate(row.rateBps), amount(row.basePoisha), amount(row.sdPoisha), amount(row.vatPoisha),
        ],
      }));
      const summary = register.summaryByCategory.map((row) => ({
        key: `${row.taxCategory}-${row.rateBps}`,
        cells: [label(String(row.taxCategory)), rate(row.rateBps), row.lineCount, amount(row.basePoisha),
          amount(row.vatPoisha), amount(row.claimablePoisha), amount(row.disallowedPoisha)],
      }));
      content = <>
        {totals([
          [lineCount, register.lineCount], [base, amount(register.totals.basePoisha)], [vatLabel, amount(register.totals.vatPoisha)],
          ...directionTotals,
        ])}
        {table(title, columns, rows, [6, 8, 9, 10, 11])}
        {summary.length ? table(L('VAT category summary', 'মূসক শ্রেণি সারসংক্ষেপ'),
          [category, rateHeading, lineCount, base, vatLabel, claimable, disallowed], summary, [1, 2, 3, 4, 5, 6]) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
          <span>{L('Page', 'পৃষ্ঠা')} {register.page}</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1}
              className="ql-btn ql-btn-secondary min-h-11">{L('Previous', 'পূর্ববর্তী')}</button>
            <button type="button" onClick={() => onPage(page + 1)} disabled={page * register.pageSize >= register.lineCount}
              className="ql-btn ql-btn-secondary min-h-11">{L('Next', 'পরবর্তী')}</button>
          </div>
        </div>
      </>;
      break;
    }
    case 'VAT_RETURN_DRAFT': {
      const vat = report as VatReturnDraft;
      const proof = vat.glProof;
      const part10ClosingPoisha = vat.parts.find((part) => part.part === 10)?.totalPoisha;
      const excessCarriedForwardPoisha = part10ClosingPoisha ?? vat.totals.excessInputCarriedForwardPoisha;
      const returnTotals: Array<[string, ReactNode]> = [
        [L('Output VAT', 'আউটপুট মূসক'), amount(vat.totals.outputVatPoisha)],
        [L('Input VAT claimable', 'দাবিযোগ্য ইনপুট মূসক'), amount(vat.totals.inputVatClaimablePoisha)],
        [L('Net payable', 'নিট প্রদেয়'), amount(vat.totals.netPayablePoisha)],
        [L('Excess input carried forward', 'অতিরিক্ত ইনপুট বহন'), amount(excessCarriedForwardPoisha)],
      ];
      const proofRows = [
        { key: 'output', cells: [L('Output VAT', 'আউটপুট মূসক'),
          amount(proof.outputVatRegisterPoisha), amount(proof.outputVatGlPoisha), amount(proof.outputVatDifferencePoisha)] },
        { key: 'input', cells: [L('Input VAT', 'ইনপুট মূসক'),
          amount(proof.inputVatRegisterPoisha), amount(proof.inputVatGlPoisha), amount(proof.inputVatDifferencePoisha)] },
      ];
      content = <>
        <span className="ql-badge ql-badge-warn">{L('Internal filing draft', 'দাখিলের অভ্যন্তরীণ খসড়া')}</span>
        {totals(returnTotals)}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {vat.parts.map((part) => (
            <section key={part.part} className="ql-card flex flex-col gap-2 p-4">
              <h3 className="border-b border-ql-border pb-2 text-[13px] font-semibold">{part.part}. {L(part.titleEn, part.titleBn)}</h3>
              <dl className="divide-y divide-ql-border text-[12px]">
                {part.rows.map((row) => (
                  <div key={row.labelEn} className="flex justify-between gap-3 py-2">
                    <dt className="text-ql-ink-muted">{L(row.labelEn, row.labelBn)}</dt>
                    <dd className="text-right">
                      {row.amountPoisha === '0' && row.note ? (
                        row.note
                      ) : (
                        <>
                          {amount(row.amountPoisha)}
                          {row.note ? (
                            <small className="mt-0.5 block text-[11px] font-normal text-ql-ink-muted">{row.note}</small>
                          ) : null}
                        </>
                      )}
                    </dd>
                  </div>
                ))}
                <div className="flex justify-between gap-2 pt-2 font-semibold">
                  <dt>{L('Part total', 'অংশের মোট')}</dt><dd>{amount(part.totalPoisha)}</dd>
                </div>
              </dl>
            </section>
          ))}
        </div>
        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">{L('General ledger reconciliation', 'জেনারেল লেজার সমন্বয়')}</h3>
          {table(L('VAT reconciliation', 'মূসক সমন্বয়'),
            [vatLabel, L('Register', 'রেজিস্টার'), L('General ledger', 'জেনারেল লেজার'), L('Variance', 'পার্থক্য')], proofRows, [1, 2, 3])}
          <p className="text-[12px] text-ql-ink-muted">{L('Mapping source', 'ম্যাপিং উৎস')}{' '}{proof.mappingSource ? label(proof.mappingSource) : '—'}</p>
          <ExceptionList exceptions={vat.exceptions} locale={locale} />
        </section>
      </>;
      break;
    }
    case 'MUSHAK_6_2_1': {
      const register = report as Mushak621Report;
      const columns = [dateLabel, L('Item / Challan ref.', 'পণ্য / চালান সূত্র'), L('Opening quantity', 'প্রারম্ভিক জের'),
        L('Purchase quantity', 'ক্রয় পরিমাণ'), L('Purchase value', 'ক্রয় মূল্য'), L('Supply quantity', 'সরবরাহ পরিমাণ'),
        L('Supply value', 'সরবরাহ মূল্য'), vatLabel, L('Closing quantity', 'সমাপনী জের')];
      const rows = register.rows.map((row) => ({
        key: row.id,
        cells: [date(row.date ?? row.documentDate ?? ''), <>{row.challanSerial ?? row.sku ?? '—'} <span className="block">{row.itemNameEn ?? row.description}</span></>,
          row.openingQty, row.purchaseQty, amount(row.purchaseValuePoisha), row.salesQty ?? row.supplyQty ?? '—',
          amount(row.salesValuePoisha ?? row.supplyValuePoisha), amount(row.vatPoisha), row.closingQty],
      }));
      content = <div className="space-y-3" data-testid="mushak-6-2-1-register">
        {totals([[L('Trading entries', 'বাণিজ্যিক লেনদেন'), register.lineCount],
          [L('Purchases', 'মোট ক্রয়'), amount(register.totalPurchaseValuePoisha)],
          [L('Supplies / Sales', 'মোট সরবরাহ / বিক্রয়'), amount(register.totalSalesValuePoisha)], [vatLabel, amount(register.totalVatPoisha)]])}
        {table(title, columns, rows, [2, 3, 4, 5, 6, 7, 8])}
      </div>;
      break;
    }
    case 'MUSHAK_6_5': {
      const register = report as Mushak65Report;
      const columns = [L('Mushak serial', 'মূসক সিরিয়াল'), dateLabel, L('Source warehouse', 'উৎস গুদাম'),
        L('Destination warehouse', 'গন্তব্য গুদাম'), L('Vehicle / transport', 'যানবাহন'), L('Notes', 'নোট'), valueHeading];
      const rows = register.rows.map((row) => ({
        key: row.id,
        cells: [row.mushak65Serial, date(row.transferDate), `${row.sourceWarehouseCode} · ${row.sourceWarehouseName}`,
          `${row.destinationWarehouseCode} · ${row.destinationWarehouseName}`, row.vehicleNo ?? '—', row.notes ?? '—', amount(row.totalValuePoisha)],
      }));
      content = <>{totals([[L('Transfer challans', 'স্থানান্তর চালান'), register.lineCount],
        [L('Total transfer value', 'মোট স্থানান্তর মূল্য'), amount(register.totalValuePoisha)]])}{table(title, columns, rows, [6])}</>;
      break;
    }
    case 'MUSHAK_6_8': {
      const register = report as Mushak68Report;
      const reversed = L('Input VAT reversed', 'ইনপুট মূসক সমন্বয়');
      const columns = [L('Mushak serial', 'মূসক সিরিয়াল'), dateLabel, L('Supplier', 'সরবরাহকারী'), bin,
        L('Original invoice / 6.3', 'মূল চালান / ৬.৩'), L('Reason', 'কারণ'), base, reversed];
      const rows = register.rows.map((row) => ({
        key: row.documentId,
        cells: [row.debitNoteSerial, date(row.returnDate), row.partyNameEn, row.partyBin ?? '—',
          [row.originalInvoiceNo, row.originalMushak63Serial].filter(Boolean).join(' · '), row.reason, amount(row.basePoisha), amount(row.vatPoisha)],
      }));
      content = <>{totals([[L('Debit notes', 'ডেবিট নোট'), register.lineCount],
        [base, amount(register.totalBasePoisha)], [reversed, amount(register.totalVatPoisha)]])}{table(title, columns, rows, [6, 7])}</>;
      break;
    }
    case 'MUSHAK_6_10': {
      const register = report as Mushak610Report;
      const columns = [L('Part', 'অংশ'), L('Challan / document', 'চালান / ডকুমেন্ট'), dateLabel, party, bin, valueHeading, vatLabel];
      const rows = [...register.purchasesOver200k, ...register.salesOver200k].map((row) => ({
        key: `${row.direction}-${row.documentId}`,
        cells: [row.direction === 'PURCHASE' ? L('Part Ka (Purchase)', 'অংশ-ক (ক্রয়)') : L('Part Kha (Sale)', 'অংশ-খ (বিক্রয়)'),
          row.challanSerial ?? row.documentNo ?? '—', date(row.issueDate),
          <>{row.counterpartyName}{row.counterpartyAddress ? <span className="block">{row.counterpartyAddress}</span> : null}</>,
          row.counterpartyBin ?? L('No BIN', 'বিআইএন নেই'), amount(row.valuePoisha), amount(row.vatPoisha)],
      }));
      content = <>{totals([
        [L('Purchases over BDT 200,000', '২ লাখ টাকার বেশি ক্রয়'), <>{register.purchasesOver200k.length} · {amount(register.totalPurchaseValuePoisha)}</>],
        [L('Sales over BDT 200,000', '২ লাখ টাকার বেশি বিক্রয়'), <>{register.salesOver200k.length} · {amount(register.totalSalesValuePoisha)}</>],
        [L('Without counterparty BIN', 'পক্ষের বিআইএন নেই'), register.unregisteredCount],
      ])}{table(title, columns, rows, [5, 6])}</>;
      break;
    }
    case 'WITHHOLDING_REGISTER': {
      const register = report as WithholdingRegister;
      const tax = (value: string) => value === 'TDS' || value === 'VDS' ? value : label(value);
      const columns = [L('Tax', 'কর'), L('Status', 'অবস্থা'), L('Period', 'সময়কাল'), party,
        L('Bill / payment', 'বিল / পরিশোধ'), base, rateHeading, L('Amount', 'পরিমাণ'), L('Challan', 'চালান')];
      const rows = register.rows.map((row) => ({
        key: String(row.liabilityId),
        cells: [tax(String(row.taxType)), label(String(row.status)), row.taxPeriod, row.partyNameEn,
          row.billNo ?? row.paymentNumber ?? '—', amount(row.basePoisha), rate(row.rateBps), amount(row.amountPoisha), row.challanNumber ?? '—'],
      }));
      content = <>{totals(register.totals.map((entry) => [
        `${tax(entry.taxType)} · ${label(entry.status)}`, <>{entry.count} · {amount(entry.amountPoisha)}</>,
      ]))}{table(title, columns, rows, [5, 6, 7])}
        {register.deposits.length > 0 ? <div className="ql-card p-3 text-[12px] text-ql-ink-muted">
          <h3 className="font-semibold">{L('Treasury challans in the period', 'সময়কালের কোষাগার চালান')}</h3>
          <ul>{register.deposits.map((entry) => <li key={entry.challanId}>
            {entry.challanNumber} · {date(entry.depositDate)} · {amount(entry.totalPoisha)}
          </li>)}</ul>
        </div> : null}
      </>;
      break;
    }
    default:
      return null;
  }

  return (
    <div className="space-y-3">
      {hasCompanyPermission('EXPORT_DATA') && (
        fiscalYearId ? <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void downloadAuditPack()} disabled={downloading}
            className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <Download size={14} aria-hidden />
            {downloading ? L('Downloading audit pack…', 'নিরীক্ষা প্যাক ডাউনলোড হচ্ছে…') : L('Download 9-tab audit pack', '৯-ট্যাব নিরীক্ষা প্যাক ডাউনলোড')}
          </button>
          <span className="text-[12px] text-ql-ink-muted">{L('Entire fiscal year, all branches', 'পূর্ণ অর্থবছর, সব শাখা')}</span>
        </div> : <p className="text-[12px] text-ql-ink-muted">
          {L('Select a range within one fiscal year to export the audit pack.', 'নিরীক্ষা প্যাক রপ্তানির জন্য একটি অর্থবছরের মধ্যে সময়সীমা নির্বাচন করুন।')}
        </p>
      )}
      {downloadError ? <p role="alert" className="text-[12px] text-ql-danger">{downloadError}</p> : null}
      {content}
    </div>
  );
}
