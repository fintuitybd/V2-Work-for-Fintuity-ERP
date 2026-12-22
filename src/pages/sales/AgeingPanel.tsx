import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSearch } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type ArAgeing } from '../../sales/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import type { SalesRefs } from './salesRefs';
import { customerStatementOptions } from './salesWorkstation';
import { ageingBucketLabel } from '../shared/bdTaxScenarios';
import { EmptyState, SALES_INPUT, SALES_SELECT, TERRA_THEAD_ROW_CLASS, capsTrackingClass, formatDate, thLabelClass, todayIso } from './salesUi';

type BucketKey = 'CURRENT' | '1_30' | '31_60' | '61_90' | '91_180' | 'OVER_180';

const BUCKET_LABELS: Array<{
  key: BucketKey;
  en: string;
  bn: string;
  barClass: string;
  pillClass: string;
}> = [
  {
    key: 'CURRENT',
    en: 'Current',
    bn: 'চলতি',
    barClass: 'bg-ql-accent',
    pillClass: 'border-ql-accent/25 bg-ql-accent-soft text-ql-accent',
  },
  {
    key: '1_30',
    en: '1–30 days',
    bn: '১–৩০ দিন',
    barClass: 'bg-[#0A2B54] dark:bg-[#60A5FA] [.hc_&]:bg-black',
    pillClass: 'border-ql-brand/20 bg-ql-brand-soft text-ql-brand',
  },
  {
    key: '31_60',
    en: '31–60 days',
    bn: '৩১–৬০ দিন',
    barClass: 'bg-[#68938F] dark:bg-[#94A3B8] [.hc_&]:bg-neutral-600',
    pillClass: 'border-ql-border-strong/60 bg-ql-surface-muted text-ql-ink-muted',
  },
  {
    key: '61_90',
    en: '61–90 days',
    bn: '৬১–৯০ দিন',
    barClass: 'bg-[#C49A45] dark:bg-[#FACC15] [.hc_&]:bg-neutral-500',
    pillClass: 'border-ql-warning/25 bg-ql-warning-soft text-ql-warning',
  },
  {
    key: '91_180',
    en: '91–180 days',
    bn: '৯১–১৮০ দিন',
    barClass: 'bg-ql-warning',
    pillClass: 'border-ql-warning/30 bg-ql-warning-soft text-ql-warning',
  },
  {
    key: 'OVER_180',
    en: 'Over 180 days',
    bn: '১৮০+ দিন',
    barClass: 'bg-ql-danger',
    pillClass: 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger',
  },
];

function bucketPillClass(bucket: string): string {
  const hit = BUCKET_LABELS.find((b) => b.key === bucket);
  return hit?.pillClass ?? 'border-ql-border-strong/60 bg-ql-surface-muted text-ql-ink-muted';
}

function bdt(value: string): string {
  try {
    const poisha = BigInt(value);
    const negative = poisha < 0n;
    const absolute = negative ? -poisha : poisha;
    return `${negative ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
  } catch {
    return '0.00';
  }
}

export function AgeingPanel({ companyId, refs, statementCustomerId = '' }: { companyId: string; refs: SalesRefs; statementCustomerId?: string }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [asOf, setAsOf] = useState(todayIso());
  const [partyId, setPartyId] = useState('');
  const [ageing, setAgeing] = useState<ArAgeing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialDate = todayIso();
  const yearStart = `${initialDate.slice(0, 4)}-01-01`;
  const [statementPartyId, setStatementPartyId] = useState(statementCustomerId);
  const [statementFrom, setStatementFrom] = useState(statementCustomerId ? yearStart : '');
  const [statementTo, setStatementTo] = useState(initialDate);
  const [request, setRequest] = useState({ partyId: statementCustomerId, from: statementCustomerId ? yearStart : '', to: initialDate });
  const [statementValidation, setStatementValidation] = useState<string | null>(null);
  const statementQuery = useQuery(customerStatementOptions(companyId, request.partyId, request.from, request.to));
  const statementLoading = statementQuery.isFetching;
  const statement = statementQuery.data;
  const statementError = statementValidation ?? (statementQuery.isError ? L('The customer statement could not be loaded.', 'গ্রাহক বিবরণী লোড করা যায়নি।') : null);
  const customers = refs.parties.filter((party) => party.type === 'CUSTOMER' || party.type === 'BOTH');

  const bucketStats = useMemo(() => {
    if (!ageing) return null;
    const rows = BUCKET_LABELS.map((bucket) => {
      const poisha = toBigIntSafe(ageing.totals[bucket.key]);
      const positive = poisha > 0n ? poisha : 0n;
      return { ...bucket, poisha, positive };
    });
    const grossOutstandingPoisha = rows.reduce((sum, item) => sum + item.poisha, 0n);
    const totalPositivePoisha = rows.reduce((sum, item) => sum + item.positive, 0n);
    const creditsPoisha = toBigIntSafe(ageing.totals.CREDITS);
    const netPoisha = toBigIntSafe(ageing.totals.NET);
    return {
      grossOutstandingPoisha,
      totalPositivePoisha,
      creditsPoisha,
      netPoisha,
      items: rows.map((item) => {
        const sharePct =
          totalPositivePoisha > 0n
            ? Number((item.positive * 1000n) / totalPositivePoisha) / 10
            : 0;
        return { ...item, sharePct };
      }),
    };
  }, [ageing]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await salesApi.ageing(companyId, asOf, partyId || undefined);
      setAgeing(response.ageing);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [asOf, companyId, partyId]);

  useEffect(() => {
    if (!statementCustomerId) void load();
  }, [load, statementCustomerId]);

  const loadStatement = () => {
    if (!statementPartyId || !statementFrom || !statementTo || statementFrom > statementTo) {
      setStatementValidation(L('Choose a customer and a valid date range.', 'গ্রাহক ও সঠিক তারিখ পরিসর নির্বাচন করুন।'));
      return;
    }
    setStatementValidation(null);
    if (request.partyId === statementPartyId && request.from === statementFrom && request.to === statementTo) {
      void statementQuery.refetch();
      return;
    }
    setRequest({ partyId: statementPartyId, from: statementFrom, to: statementTo });
  };

  const exportAgeing = () => {
    if (!ageing) return;
    const header = ['Customer', 'Document', 'Serial', 'Doc date', 'Due date', 'Gross', 'Allocated', 'Credited', 'Outstanding', 'Bucket'];
    const rows = ageing.rows.map((row) => [
      row.partyNameEn,
      row.documentNo ?? '',
      row.statutorySerial ?? '',
      row.docDate,
      row.dueDate,
      row.grossBdt,
      bdt(row.allocatedPoisha),
      bdt(row.creditedPoisha),
      row.outstandingBdt,
      row.bucket,
    ]);
    const credits = ageing.credits.map((credit) => [
      credit.partyNameEn,
      credit.receiptNumber,
      'Unapplied receipt',
      credit.receiptDate,
      '',
      '',
      '',
      '',
      `-${credit.unappliedBdt}`,
      'CREDIT',
    ]);
    const csv = [header, ...rows, ...credits]
      .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ar-ageing-${asOf}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {!statementCustomerId ? <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">{L('AR ageing and control proof', 'এআর এজিং ও নিয়ন্ত্রণ প্রমাণ')}</h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Outstanding balances reflect posted invoices less posted receipt allocations and credit notes, reconciled directly against the receivables control account.',
                'বাকি পরিমাণ পোস্টকৃত চালান থেকে পোস্টকৃত রিসিট বরাদ্দ ও ক্রেডিট নোট বাদ দিয়ে নির্ধারিত হয় এবং প্রাপ্য নিয়ন্ত্রণ হিসাবের সাথে মিলিয়ে দেখানো হয়।',
              )}
            </p>
          </div>
          <button type="button" onClick={exportAgeing} disabled={!ageing} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <Download size={15} /> {L('Export CSV', 'সিএসভি রপ্তানি')}
          </button>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('As of date', 'তারিখ অনুযায়ী')}
            <input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} className={`${SALES_INPUT} mt-1`} />
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted sm:col-span-2">
            {L('Customer filter', 'গ্রাহক ফিল্টার')}
            <select value={partyId} onChange={(event) => setPartyId(event.target.value)} className={`${SALES_SELECT} mt-1`}>
              <option value="">{L('All customers', 'সব গ্রাহক')}</option>
              {customers.map((party) => <option key={party.id} value={party.id}>{party.code} · {party.nameEn}</option>)}
            </select>
          </label>
        </div>
        {error ? <div className="mt-3"><ErrorBanner message={error} /></div> : null}
        {loading && !ageing ? (
          <div className="mt-4 space-y-2.5" aria-busy="true" aria-label={L('Loading ageing', 'এজিং লোড হচ্ছে')}>
            <div className="ql-skeleton h-16 w-full rounded-ql-card" />
            <div className="ql-skeleton h-24 w-full rounded-ql-card" />
          </div>
        ) : null}
        {ageing && bucketStats ? (
          <>
            <div className="mt-5 rounded-xl border border-ql-border bg-ql-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>
                    {L('Receivables ageing distribution', 'প্রাপ্য এজিং বিন্যাস')} · {formatDate(ageing.asOf)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                    <span className="ql-num text-[24px] font-semibold leading-none tracking-[-0.03em] text-ql-ink">
                      {formatPoishaBdt(bucketStats.grossOutstandingPoisha, locale)}
                    </span>
                    <span className="text-[12.5px] text-ql-ink-muted">
                      {L('open invoices before unapplied credits', 'অসমন্বিত ক্রেডিটের পূর্বে খোলা চালান')}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[12px]">
                  <span className="ql-num inline-flex items-center gap-1.5 rounded-full border border-ql-warning/30 bg-ql-warning-soft px-2.5 py-1 font-semibold text-ql-warning">
                    {L('Unapplied credits', 'অসমন্বিত ক্রেডিট')}: −{formatPoishaBdt(bucketStats.creditsPoisha, locale)}
                  </span>
                  <span className="ql-num inline-flex items-center gap-1.5 rounded-full border border-ql-brand/20 bg-ql-brand-soft px-2.5 py-1 font-semibold text-ql-brand">
                    {L('Net AR', 'নিট প্রাপ্য')}: {formatPoishaBdt(bucketStats.netPoisha, locale)}
                  </span>
                </div>
              </div>

              <div
                className="mt-4 flex h-3 w-full gap-[3px] overflow-hidden rounded-full bg-ql-surface-muted p-[2px]"
                role="img"
                aria-label={L('Receivables ageing proportion bar', 'প্রাপ্য এজিং আনুপাতিক বার')}
              >
                {bucketStats.totalPositivePoisha > 0n ? (
                  bucketStats.items
                    .filter((item) => item.positive > 0n)
                    .map((item) => (
                      <div
                        key={item.key}
                        title={`${L(item.en, item.bn)}: ${formatPoishaBdt(item.poisha, locale)} (${item.sharePct.toFixed(1)}%)`}
                        className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                        style={{
                          width: `${item.sharePct}%`,
                          minWidth: '6px',
                        }}
                      />
                    ))
                ) : (
                  <div className="h-full w-full rounded-full bg-ql-border/60" />
                )}
              </div>

              <div className="mt-4 grid gap-x-8 gap-y-0 border-t border-ql-border pt-2 lg:grid-cols-2">
                {bucketStats.items.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center gap-3 border-b border-ql-border/75 py-2.5 last:border-b-0 lg:[&:nth-last-child(-n+2)]:border-b-0"
                  >
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.barClass}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ql-ink">
                      {L(item.en, item.bn)}
                    </span>
                    <div className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-ql-surface-muted sm:block">
                      <div
                        className={`h-full rounded-full ${item.barClass}`}
                        style={{ width: `${Math.min(100, item.sharePct)}%` }}
                      />
                    </div>
                    <span className="ql-num w-14 shrink-0 text-right text-[12px] font-medium text-ql-ink-muted">
                      {item.sharePct.toFixed(1)}%
                    </span>
                    <span className="ql-num w-32 shrink-0 text-right text-[13px] font-semibold text-ql-ink">
                      {formatPoishaBdt(item.poisha, locale)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 ${
                ageing.proof.agrees
                  ? 'border-ql-accent/30 bg-ql-accent-soft/55'
                  : 'border-ql-danger/35 bg-ql-danger-soft'
              }`}
            >
              <div>
                <p className="text-[13px] font-semibold text-ql-ink">
                  {ageing.proof.agrees
                    ? L('Company-wide AR control proof agrees', 'কোম্পানি-ব্যাপী এআর নিয়ন্ত্রণ প্রমাণ মিলেছে')
                    : L('Company-wide AR control proof does not agree', 'কোম্পানি-ব্যাপী এআর নিয়ন্ত্রণ প্রমাণ মেলেনি')}
                </p>
                <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">
                  {L('Control account', 'নিয়ন্ত্রণ হিসাব')} {ageing.proof.controlAccountCode} · {L('GL', 'জিএল')} {ageing.proof.glBalanceBdt} · {L('Subledger', 'সাবলেজার')} {ageing.proof.subledgerBdt} · {L('Difference', 'পার্থক্য')} {ageing.proof.differenceBdt}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${
                  ageing.proof.agrees
                    ? 'border-ql-accent/30 bg-ql-surface text-ql-accent'
                    : 'border-ql-danger/30 bg-ql-surface text-ql-danger'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ageing.proof.agrees ? 'bg-ql-accent' : 'bg-ql-danger'}`} aria-hidden="true" />
                {ageing.proof.agrees ? L('Reconciled', 'সঙ্গতিপূর্ণ') : L('Variance', 'পার্থক্য')}
              </span>
            </div>

            <DataTableContainer className="mt-4">
              <table className="ql-table w-full min-w-[980px] text-[13px]">
                <caption className="sr-only">{L('AR ageing by invoice', 'চালান অনুযায়ী এআর এজিং')}</caption>
                <thead>
                  <tr className={TERRA_THEAD_ROW_CLASS}>
                    <th scope="col" className={thLabelClass(locale)}>{L('Customer', 'গ্রাহক')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Invoice', 'চালান')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Due', 'পরিশোধ')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Gross', 'মোট')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Allocated', 'বরাদ্দ')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Credited', 'ক্রেডিট')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Outstanding', 'বাকি')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Bucket', 'বাকেট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ageing.rows.map((row) => (
                    <tr key={row.documentId} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                      <td><p className="font-medium text-ql-ink">{row.partyNameEn}</p><p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{row.partyCode}</p></td>
                      <td><p className="ql-num font-semibold text-ql-ink">{row.documentNo ?? '—'}</p><p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{row.statutorySerial ?? '—'}</p></td>
                      <td className="whitespace-nowrap">
                        <span className={row.daysOverdue > 0 ? 'font-medium text-ql-danger' : 'text-ql-ink-muted'}>
                          {formatDate(row.dueDate)}
                        </span>
                        <p className={`ql-num mt-0.5 text-[12px] ${row.daysOverdue > 0 ? 'text-ql-danger' : 'text-ql-ink-muted'}`}>
                          {row.daysOverdue > 0 ? `${row.daysOverdue} ${L('days overdue', 'দিন মেয়াদোত্তীর্ণ')}` : L('Not due', 'মেয়াদ হয়নি')}
                        </p>
                      </td>
                      <td className="ql-num text-right">{row.grossBdt}</td>
                      <td className="ql-num text-right">{bdt(row.allocatedPoisha)}</td>
                      <td className="ql-num text-right">{bdt(row.creditedPoisha)}</td>
                      <td className="ql-num text-right font-semibold text-ql-ink">{row.outstandingBdt}</td>
                      <td>
                        <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-4 ${bucketPillClass(row.bucket)}`}>
                          {ageingBucketLabel(row.bucket, locale)}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {ageing.credits.map((credit) => (
                    <tr key={credit.receiptId} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                      <td><p className="font-medium text-ql-ink">{credit.partyNameEn}</p><p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{credit.partyCode}</p></td>
                      <td><p className="ql-num font-semibold text-ql-ink">{credit.receiptNumber}</p><p className="mt-0.5 text-[12px] text-ql-ink-muted">{L('Unapplied receipt', 'অব্যবহৃত রিসিট')}</p></td>
                      <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(credit.receiptDate)}</td>
                      <td className="text-right text-ql-ink-muted">—</td>
                      <td className="text-right text-ql-ink-muted">—</td>
                      <td className="text-right text-ql-ink-muted">—</td>
                      <td className="ql-num text-right font-semibold text-ql-danger">-{credit.unappliedBdt}</td>
                      <td>
                        <span className="inline-flex items-center whitespace-nowrap rounded-full border border-ql-warning/25 bg-ql-warning-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-warning">
                          {L('Credit', 'ক্রেডিট')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
            {ageing.rows.length === 0 && ageing.credits.length === 0 ? (
              <div className="mt-3"><EmptyState title={L('No open receivables', 'কোনো খোলা প্রাপ্য নেই')} hint={L('Posted invoices with an outstanding balance will appear here.', 'বাকি ব্যালেন্সসহ পোস্টকৃত চালান এখানে দেখা যাবে।')} /></div>
            ) : null}
          </>
        ) : null}
      </section> : null}

      <section className="ql-card p-4 sm:p-6">
        <div className="flex items-center gap-2">
          <FileSearch size={18} className="text-ql-accent" />
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ql-ink">{L('Customer statement', 'গ্রাহক বিবরণী')}</h2>
        </div>
        <p className="mt-1 text-[13px] text-ql-ink-muted">{L('Opening balance, invoices, credit notes, receipts and write-offs with a running balance.', 'প্রারম্ভিক ব্যালেন্স, চালান, ক্রেডিট নোট, রিসিট ও রাইট-অফসহ চলমান ব্যালেন্স।')}</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          <label className="block text-[12px] font-semibold text-ql-ink-muted sm:col-span-2">
            {L('Customer', 'গ্রাহক')}
            <select value={statementPartyId} onChange={(event) => setStatementPartyId(event.target.value)} className={`${SALES_SELECT} mt-1`}>
              <option value="">{L('Choose a customer', 'গ্রাহক নির্বাচন করুন')}</option>
              {statementCustomerId && !customers.some((customer) => customer.id === statementCustomerId) ? (
                <option value={statementCustomerId}>{statement?.partyNameEn ?? L('Selected customer', 'নির্বাচিত গ্রাহক')}</option>
              ) : null}
              {customers.map((party) => <option key={party.id} value={party.id}>{party.code} · {party.nameEn}</option>)}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('From', 'থেকে')}
            <input type="date" value={statementFrom} onChange={(event) => setStatementFrom(event.target.value)} className={`${SALES_INPUT} mt-1`} />
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('To', 'পর্যন্ত')}
            <input type="date" value={statementTo} onChange={(event) => setStatementTo(event.target.value)} className={`${SALES_INPUT} mt-1`} />
          </label>
        </div>
        <button type="button" onClick={() => void loadStatement()} disabled={statementLoading} className="ql-btn ql-btn-secondary mt-3 min-h-11 text-[13px]">
          {statementLoading ? L('Loading…', 'লোড হচ্ছে…') : L('Load statement', 'বিবরণী লোড')}
        </button>
        {statementError ? <div className="mt-3"><ErrorBanner message={statementError} /></div> : null}
        {statementLoading && !statement ? (
          <div className="mt-4 space-y-2.5" aria-busy="true" aria-label={L('Loading customer statement', 'গ্রাহক বিবরণী লোড হচ্ছে')}>
            <div className="ql-skeleton h-14 w-full rounded-ql-card" />
            <div className="ql-skeleton h-20 w-full rounded-ql-card" />
          </div>
        ) : null}
        {statement ? (
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[16px] font-semibold text-ql-ink">{statement.partyNameEn}</h3>
              <p className="text-[12px] text-ql-ink-muted">{statement.from} → {statement.to}</p>
            </div>
            <div className="mt-3 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-3">
              <div className="bg-ql-surface px-4 py-3"><p className="text-[12px] font-medium text-ql-ink-muted">{L('Opening', 'প্রারম্ভিক')}</p><p className="ql-num mt-0.5 font-semibold text-ql-ink">{statement.openingBdt}</p></div>
              <div className="bg-ql-surface px-4 py-3"><p className="text-[12px] font-medium text-ql-ink-muted">{L('Closing', 'সমাপনী')}</p><p className="ql-num mt-0.5 font-semibold text-ql-brand">{statement.closingBdt}</p></div>
              <div className="bg-ql-surface px-4 py-3"><p className="text-[12px] font-medium text-ql-ink-muted">{L('Debits / credits', 'ডেবিট / ক্রেডিট')}</p><p className="ql-num mt-0.5 font-semibold text-ql-ink">{bdt(statement.debitsPoisha)} / {bdt(statement.creditsPoisha)}</p></div>
            </div>
            <DataTableContainer className="mt-3">
              <table className="ql-table w-full min-w-[760px] text-[13px]">
                <caption className="sr-only">{L('Customer statement lines', 'গ্রাহক বিবরণীর লাইন')}</caption>
                <thead>
                  <tr className={TERRA_THEAD_ROW_CLASS}>
                    <th scope="col" className={thLabelClass(locale)}>{L('Date', 'তারিখ')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Reference', 'রেফারেন্স')}</th>
                    <th scope="col" className={thLabelClass(locale)}>{L('Detail', 'বিবরণ')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Debit', 'ডেবিট')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Credit', 'ক্রেডিট')}</th>
                    <th scope="col" className={thLabelClass(locale, 'right')}>{L('Balance', 'ব্যালেন্স')}</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.lines.map((line) => (
                    <tr key={`${line.kind}-${line.id}`} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                      <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(line.date)}</td>
                      <td className="ql-num font-medium text-ql-ink">{line.reference}</td>
                      <td>{line.memo}</td>
                      <td className="ql-num text-right">{line.debitBdt === '0.00' ? '—' : line.debitBdt}</td>
                      <td className="ql-num text-right">{line.creditBdt === '0.00' ? '—' : line.creditBdt}</td>
                      <td className="ql-num text-right font-semibold text-ql-ink">{line.balanceBdt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        ) : null}
      </section>
    </div>
  );
}
