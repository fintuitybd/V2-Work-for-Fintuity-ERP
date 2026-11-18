import { useCallback, useEffect, useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type VatRegister } from '../../sales/api';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { EmptyState, SALES_INPUT, TERRA_THEAD_ROW_CLASS, formatDate, thLabelClass } from './salesUi';

export function VatRegisterPanel({ companyId }: { companyId: string }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEndDate = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  monthEndDate.setUTCMonth(monthEndDate.getUTCMonth() + 1);
  monthEndDate.setUTCDate(0);
  const monthEnd = monthEndDate.toISOString().slice(0, 10);
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(monthEnd);
  const [register, setRegister] = useState<VatRegister | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!from || !to) return;
    setLoading(true);
    setError(null);
    try {
      const response = await salesApi.vatRegister(companyId, from, to);
      setRegister(response.register);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    if (!register) return;
    const header = ['Date', 'Type', 'Document', 'Mushak serial', 'Customer', 'BIN', 'Description', 'Category', 'Rate %', 'Base', 'VAT'];
    const rows = register.rows.map((row) => [
      row.docDate,
      row.docType === 'SALES_INVOICE' ? 'Invoice' : 'Credit note',
      row.documentNo,
      row.statutorySerial ?? '',
      row.partyNameEn,
      row.partyBin ?? '',
      row.description,
      row.taxCategory,
      (row.rateBps / 100).toFixed(2),
      row.baseBdt,
      row.vatBdt,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sales-vat-register-${from}-${to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="ql-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">{L('Sales VAT register', 'বিক্রয় ভ্যাট রেজিস্টার')}</h2>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'This is an internal register built from posted line-level tax evidence. Credit notes reduce the period as negative rows and reversed documents are excluded. It is not a filed return.',
              'এটি পোস্টকৃত লাইন-স্তরের কর প্রমাণ থেকে তৈরি অভ্যন্তরীণ রেজিস্টার। ক্রেডিট নোট ঋণাত্মক সারি হিসেবে সময়কাল কমায় এবং বাতিল ডকুমেন্ট বাদ যায়। এটি দাখিলকৃত রিটার্ন নয়।',
            )}
          </p>
        </div>
        <button type="button" onClick={exportCsv} disabled={!register} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
          <FileText size={15} /> {L('Export CSV', 'সিএসভি রপ্তানি')}
        </button>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('From', 'থেকে')}
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={`${SALES_INPUT} mt-1`} />
        </label>
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('To', 'পর্যন্ত')}
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className={`${SALES_INPUT} mt-1`} />
        </label>
        <div className="flex items-end">
          <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-secondary min-h-11 w-full text-[13px]">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {L('Apply range', 'পরিসর প্রয়োগ')}
          </button>
        </div>
      </div>
      {error ? <div className="mt-3"><ErrorBanner message={error} /></div> : null}
      {register ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="ql-badge ql-badge-warn">{register.label}</span>
            <span className="text-[12px] text-ql-ink-muted">{register.from} → {register.to}</span>
          </div>
          <div className="mt-3 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border sm:grid-cols-2">
            <div className="bg-ql-surface px-4 py-3">
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Taxable value', 'করযোগ্য মূল্য')}</p>
              <p className="ql-num mt-1 text-[17px] font-semibold text-ql-ink">{register.totals.baseBdt} BDT</p>
            </div>
            <div className="bg-ql-surface-muted/70 px-4 py-3">
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Output VAT', 'আউটপুট ভ্যাট')}</p>
              <p className="ql-num mt-1 text-[17px] font-semibold text-ql-brand">{register.totals.vatBdt} BDT</p>
            </div>
          </div>
          {register.rows.length === 0 ? (
            <div className="mt-4"><EmptyState title={L('No posted sales tax evidence in this range', 'এই পরিসরে পোস্টকৃত বিক্রয় কর প্রমাণ নেই')} hint={L('Post a sales invoice or credit note to populate the internal register.', 'অভ্যন্তরীণ রেজিস্টার পূরণ করতে বিক্রয় চালান বা ক্রেডিট নোট পোস্ট করুন।')} /></div>
          ) : (
            <DataTableContainer className="mt-4">
              <table className="ql-table w-full min-w-[1050px] text-[13px]">
                <caption className="sr-only">{L('Sales VAT register lines', 'বিক্রয় ভ্যাট রেজিস্টার লাইন')}</caption>
                <thead>
                  <tr className={TERRA_THEAD_ROW_CLASS}>
                    <th scope="col" className={thLabelClass(locale)}>{L('Date', 'তারিখ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Document', 'ডকুমেন্ট')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Mushak serial', 'মূসক সিরিয়াল')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Customer', 'গ্রাহক')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Description', 'বিবরণ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Category', 'শ্রেণি')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Rate', 'হার')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Base', 'বেস')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('VAT', 'ভ্যাট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {register.rows.map((row) => (
                    <tr key={`${row.documentId}-${row.lineNo}`} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                      <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(row.docDate)}</td>
                      <td><p className="ql-num font-semibold text-ql-ink">{row.documentNo}</p><p className="mt-0.5 text-[12px] text-ql-ink-muted">{row.docType === 'SALES_INVOICE' ? L('Invoice', 'চালান') : L('Credit note', 'ক্রেডিট নোট')}</p></td>
                      <td className="ql-num text-[12px] font-medium text-ql-ink">{row.statutorySerial ?? '—'}</td>
                      <td>{row.partyNameEn}<p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{row.partyBin ?? L('No BIN', 'বিআইএন নেই')}</p></td>
                      <td>{row.description}</td>
                      <td>{humanizeEnumLabel(row.taxCategory, locale)}</td>
                      <td className="ql-num text-right">{(row.rateBps / 100).toFixed(2)}%</td>
                      <td className="ql-num text-right">{row.baseBdt}</td>
                      <td className="ql-num text-right font-semibold text-ql-ink">{row.vatBdt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </>
      ) : loading ? (
        <div className="mt-4 space-y-2.5" aria-busy="true" aria-label={L('Loading VAT register', 'ভ্যাট রেজিস্টার লোড হচ্ছে')}>
          <div className="ql-skeleton h-16 w-full rounded-ql-card" />
          <div className="ql-skeleton h-24 w-full rounded-ql-card" />
        </div>
      ) : null}
    </section>
  );
}
