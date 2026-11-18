import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileClock, RefreshCw, ShieldCheck } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { formatPoishaBdt, humanizeEnumLabel, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { ageingBucketLabel } from '../shared/bdTaxScenarios';
import type {
  ApAgeing,
  ApBucket,
  SupplierStatement,
  WithholdingLiability,
  WithholdingProof,
} from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice, poishaToBdtString } from '../setup/setupUi';
import type { PurchaseRefs } from './purchasesRefs';
import { EmptyState, ProofRow, SectionCard, TERRA_THEAD_ROW_CLASS, capsTrackingClass, formatDate, oneYearAgoIso, ratePercent, thLabelClass, todayIso } from './purchasesUi';

const AP_BUCKET_DEFS: Array<{
  key: ApBucket;
  barClass: string;
  pillClass: string;
}> = [
  {
    key: 'CURRENT',
    barClass: 'bg-ql-accent',
    pillClass: 'border-ql-accent/25 bg-ql-accent-soft text-ql-accent',
  },
  {
    key: '1_30',
    barClass: 'bg-[#0A2B54] dark:bg-[#60A5FA] [.hc_&]:bg-black',
    pillClass: 'border-ql-brand/20 bg-ql-brand-soft text-ql-brand',
  },
  {
    key: '31_60',
    barClass: 'bg-[#68938F] dark:bg-[#94A3B8] [.hc_&]:bg-neutral-600',
    pillClass: 'border-ql-border-strong/60 bg-ql-surface-muted text-ql-ink-muted',
  },
  {
    key: '61_90',
    barClass: 'bg-[#C49A45] dark:bg-[#FACC15] [.hc_&]:bg-neutral-500',
    pillClass: 'border-ql-warning/25 bg-ql-warning-soft text-ql-warning',
  },
  {
    key: '91_180',
    barClass: 'bg-ql-warning',
    pillClass: 'border-ql-warning/30 bg-ql-warning-soft text-ql-warning',
  },
  {
    key: 'OVER_180',
    barClass: 'bg-ql-danger',
    pillClass: 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger',
  },
];

function apBucketPillClass(bucket: string): string {
  const hit = AP_BUCKET_DEFS.find((b) => b.key === bucket);
  return hit?.pillClass ?? 'border-ql-border-strong/60 bg-ql-surface-muted text-ql-ink-muted';
}

function csvEscape(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function AgeingAndStatementPanel({ companyId, refs }: { companyId: string; refs: PurchaseRefs }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const suppliers = useMemo(
    () => refs.suppliers.filter((party) => party.type === 'SUPPLIER' || party.type === 'BOTH'),
    [refs.suppliers],
  );
  const [asOf, setAsOf] = useState(todayIso());
  const [partyId, setPartyId] = useState('');
  const [ageing, setAgeing] = useState<ApAgeing | null>(null);
  const [statementPartyId, setStatementPartyId] = useState('');
  const [from, setFrom] = useState(oneYearAgoIso);
  const [to, setTo] = useState(todayIso());
  const [statement, setStatement] = useState<SupplierStatement | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingStatement, setLoadingStatement] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bucketStats = useMemo(() => {
    if (!ageing) return null;
    const rawItems = AP_BUCKET_DEFS.map((def) => {
      const poisha = toBigIntSafe(ageing.totals[def.key]);
      return {
        ...def,
        poisha,
        positive: poisha > 0n ? poisha : 0n,
      };
    });
    const totalPositivePoisha = rawItems.reduce((sum, item) => sum + item.positive, 0n);
    const items = rawItems.map((item) => ({
      ...item,
      sharePct:
        totalPositivePoisha > 0n
          ? Number((item.positive * 10000n) / totalPositivePoisha) / 100
          : 0,
    }));
    const netPoisha = toBigIntSafe(ageing.totals.NET);
    return { items, totalPositivePoisha, netPoisha };
  }, [ageing]);

  const loadAgeing = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await purchaseApi.apAgeing(companyId, asOf, partyId || undefined);
      setAgeing(response.ageing);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, asOf, partyId]);

  useEffect(() => {
    void loadAgeing();
  }, [loadAgeing]);

  const loadStatement = async () => {
    if (!statementPartyId) {
      setError(L('Choose a supplier for the statement.', 'বিবরণীর জন্য একজন সরবরাহকারী নির্বাচন করুন।'));
      return;
    }
    setLoadingStatement(true);
    setError(null);
    try {
      const response = await purchaseApi.supplierStatement(companyId, statementPartyId, from, to);
      setStatement(response.statement);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoadingStatement(false);
    }
  };

  const exportAgeing = () => {
    if (!ageing) return;
    const header = [
      'Supplier code',
      'Supplier',
      'Document',
      'Supplier invoice',
      'Doc date',
      'Due date',
      'Gross poisha',
      'Allocated poisha',
      'Outstanding poisha',
      'Expected withholding poisha',
      'Bucket',
    ];
    const rows = ageing.rows.map((row) => [
      row.partyCode,
      row.partyNameEn,
      row.documentNo ?? '',
      row.supplierInvoiceNo,
      row.docDate,
      row.dueDate,
      row.grossPoisha,
      row.allocatedPoisha,
      row.outstandingPoisha,
      row.expectedWithholdingPoisha,
      row.bucket,
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ap-ageing-${ageing.asOf}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <SectionCard
        title={L('AP ageing & control proof', 'প্রদেয় বয়স বিশ্লেষণ ও কন্ট্রোল মিল')}
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void loadAgeing()} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
            </button>
            <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" disabled={!ageing} onClick={exportAgeing}>
              <Download size={15} /> {L('CSV', 'সিএসভি')}
            </button>
          </div>
        }
      >
        {error ? <ErrorBanner message={error} /> : null}
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('As-of date', 'তারিখ অনুযায়ী')}</span>
            <input type="date" className={INPUT_CLASS} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Supplier filter', 'সরবরাহকারী ফিল্টার')}</span>
            <select className={INPUT_CLASS} value={partyId} onChange={(event) => setPartyId(event.target.value)}>
              <option value="">{L('All suppliers', 'সব সরবরাহকারী')}</option>
              {suppliers.map((party) => (
                <option key={party.id} value={party.id}>{party.code} — {party.nameEn}</option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button type="button" className="ql-btn ql-btn-primary min-h-11 w-full text-[13px]" onClick={() => void loadAgeing()} disabled={loading}>
              <FileClock size={15} /> {loading ? L('Loading…', 'লোড হচ্ছে…') : L('Load ageing', 'এজিং লোড')}
            </button>
          </div>
        </div>

        {loading && !ageing ? (
          <div className="mt-4 space-y-2.5" aria-busy="true" aria-label={L('Loading AP ageing', 'এপি এজিং লোড হচ্ছে')}>
            <div className="ql-skeleton h-16 w-full rounded-ql-card" />
            <div className="ql-skeleton h-20 w-full rounded-ql-card" />
          </div>
        ) : null}

        {ageing && bucketStats ? (
          <>
            <div className="mt-4">
              <ProofRow
                label={`${L('AP control', 'এপি নিয়ন্ত্রণ')} ${ageing.proof.controlAccountCode} ${ageing.proof.controlAccountName}`}
                gl={`${ageing.proof.glBalanceBdt} BDT`}
                subledger={`${ageing.proof.subledgerBdt} BDT`}
                difference={`${ageing.proof.differenceBdt} BDT`}
                agrees={ageing.proof.agrees}
                locale={locale}
              />
            </div>

            <div className="mt-4 rounded-xl border border-ql-border bg-ql-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>
                    {L('Payables ageing distribution', 'প্রদেয় এজিং বিন্যাস')} · {formatDate(ageing.asOf)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                    <span className="ql-num text-[24px] font-semibold leading-none tracking-[-0.03em] text-ql-ink">
                      {formatPoishaBdt(bucketStats.netPoisha, locale)}
                    </span>
                    <span className="text-[12.5px] text-ql-ink-muted">
                      {L('net AP subledger balance', 'নিট এপি সাবলেজার ব্যালেন্স')}
                    </span>
                  </div>
                </div>
                <span className="ql-num inline-flex items-center gap-1.5 rounded-full border border-ql-brand/20 bg-ql-brand-soft px-2.5 py-1 text-[12px] font-semibold text-ql-brand">
                  BDT · {ageing.rows.length} {L('open bills', 'খোলা বিল')}
                </span>
              </div>

              <div
                className="mt-4 flex h-3 w-full gap-[3px] overflow-hidden rounded-full bg-ql-surface-muted p-[2px]"
                role="img"
                aria-label={L('Payables ageing proportion bar', 'প্রদেয় এজিং আনুপাতিক বার')}
              >
                {bucketStats.totalPositivePoisha > 0n ? (
                  bucketStats.items
                    .filter((item) => item.positive > 0n)
                    .map((item) => (
                      <div
                        key={item.key}
                        title={`${ageingBucketLabel(item.key, locale)}: ${formatPoishaBdt(item.poisha, locale)} (${item.sharePct.toFixed(1)}%)`}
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
                      {ageingBucketLabel(item.key, locale)}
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

            <div className="mt-4">
              {ageing.rows.length === 0 ? (
                <EmptyState title={L('No open payables', 'কোনো খোলা প্রদেয় নেই')} hint={L('Posted bills with an outstanding balance appear here.', 'বাকি ব্যালেন্সসহ পোস্টকৃত বিল এখানে দেখা যাবে।')} />
              ) : (
                <DataTableContainer>
                  <table className="ql-table w-full min-w-[1050px] text-[13px]">
                    <caption className="sr-only">{L('AP ageing by bill', 'বিল অনুযায়ী এপি এজিং')}</caption>
                    <thead>
                      <tr className={TERRA_THEAD_ROW_CLASS}>
                        <th scope="col" className={thLabelClass(locale)}>{L('Supplier', 'সরবরাহকারী')}</th>
                        <th scope="col" className={thLabelClass(locale)}>{L('Bill', 'বিল')}</th>
                        <th scope="col" className={thLabelClass(locale)}>{L('Supplier invoice', 'সরবরাহকারীর চালান')}</th>
                        <th scope="col" className={thLabelClass(locale)}>{L('Due', 'পরিশোধ')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Gross', 'মোট')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Allocated', 'বরাদ্দ')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Outstanding', 'বাকি')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Est. withholding', 'সম্ভাব্য উৎসে কর্তন')}</th>
                        <th scope="col" className={thLabelClass(locale)}>{L('Bucket', 'বাকেট')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ageing.rows.map((row) => (
                        <tr key={row.documentId} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                          <td><p className="font-medium text-ql-ink">{row.partyNameEn}</p><p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{row.partyCode}</p></td>
                          <td className="ql-num text-[12px] font-semibold text-ql-ink">{row.documentNo ?? '—'}</td>
                          <td className="ql-num text-[12px] text-ql-ink-muted">{row.supplierInvoiceNo}</td>
                          <td className="whitespace-nowrap">
                            <span className={row.daysOverdue > 0 ? 'font-medium text-ql-danger' : 'text-ql-ink-muted'}>
                              {formatDate(row.dueDate)}
                            </span>
                            <p className={`ql-num mt-0.5 text-[12px] ${row.daysOverdue > 0 ? 'text-ql-danger' : 'text-ql-ink-muted'}`}>
                              {row.daysOverdue > 0 ? `${row.daysOverdue} ${L('days overdue', 'দিন মেয়াদোত্তীর্ণ')}` : L('Within terms', 'মেয়াদের মধ্যে')}
                            </p>
                          </td>
                          <td className="ql-num text-right text-ql-ink">{row.grossBdt}</td>
                          <td className="ql-num text-right text-ql-ink">{row.allocatedBdt}</td>
                          <td className="ql-num text-right font-semibold text-ql-ink">{row.outstandingBdt}</td>
                          <td className="ql-num text-right text-ql-ink-muted">{row.expectedWithholdingBdt}</td>
                          <td>
                            <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-4 ${apBucketPillClass(row.bucket)}`}>
                              {ageingBucketLabel(row.bucket, locale)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTableContainer>
              )}
            </div>
          </>
        ) : null}
      </SectionCard>

      <SectionCard title={L('Supplier statement', 'সরবরাহকারী বিবরণী')}>
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Supplier', 'সরবরাহকারী')}</span>
            <select className={INPUT_CLASS} value={statementPartyId} onChange={(event) => setStatementPartyId(event.target.value)}>
              <option value="">{L('Choose supplier', 'সরবরাহকারী নির্বাচন করুন')}</option>
              {suppliers.map((party) => (
                <option key={party.id} value={party.id}>{party.code} — {party.nameEn}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('From', 'থেকে')}</span>
            <input type="date" className={INPUT_CLASS} value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('To', 'পর্যন্ত')}</span>
            <input type="date" className={INPUT_CLASS} value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
        </div>
        <button type="button" className="ql-btn ql-btn-secondary mt-3 min-h-11 text-[13px]" disabled={loadingStatement} onClick={() => void loadStatement()}>
          {loadingStatement ? L('Loading…', 'লোড হচ্ছে…') : L('Load statement', 'বিবরণী লোড')}
        </button>
        {loadingStatement && !statement ? (
          <div className="mt-4 space-y-2" aria-busy="true" aria-label={L('Loading supplier statement', 'সরবরাহকারী বিবরণী লোড হচ্ছে')}>
            <div className="ql-skeleton h-12 w-full rounded-ql-card" />
            <div className="ql-skeleton h-16 w-full rounded-ql-card" />
          </div>
        ) : null}
        {statement ? (
          <div className="mt-4">
            <div className="grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border text-[13px] sm:grid-cols-3">
              <div className="bg-ql-surface px-4 py-3">
                <p className="text-[12px] font-medium text-ql-ink-muted">{statement.partyNameEn}</p>
                <p className="ql-num mt-0.5 text-[12.5px] font-semibold text-ql-ink">{formatDate(statement.from)} → {formatDate(statement.to)}</p>
              </div>
              <div className="bg-ql-surface px-4 py-3">
                <p className="text-[12px] font-medium text-ql-ink-muted">{L('Opening', 'প্রারম্ভিক')}</p>
                <p className="ql-num mt-0.5 font-semibold text-ql-ink">{statement.openingBdt} BDT</p>
              </div>
              <div className="bg-ql-surface-muted/70 px-4 py-3">
                <p className="text-[12px] font-medium text-ql-ink-muted">{L('Closing', 'সমাপনী')}</p>
                <p className="ql-num mt-0.5 font-semibold text-ql-brand">{statement.closingBdt} BDT</p>
              </div>
            </div>
            <div className="mt-3">
              {statement.lines.length === 0 ? (
                <EmptyState title={L('No statement activity', 'বিবরণীতে কোনো কার্যক্রম নেই')} hint={L('Posted bills and payments in the selected range appear here.', 'নির্বাচিত পরিসরে পোস্টকৃত বিল ও পরিশোধ এখানে দেখা যাবে।')} />
              ) : (
                <DataTableContainer>
                  <table className="ql-table w-full min-w-[850px] text-[13px]">
                    <caption className="sr-only">{L('Supplier statement lines', 'সরবরাহকারী বিবরণীর লাইন')}</caption>
                    <thead>
                      <tr className={TERRA_THEAD_ROW_CLASS}>
                        <th scope="col" className={thLabelClass(locale)}>{L('Date', 'তারিখ')}</th>
                        <th scope="col" className={thLabelClass(locale)}>{L('Reference', 'রেফারেন্স')}</th>
                        <th scope="col" className={thLabelClass(locale)}>{L('Memo', 'বিবরণ')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Debit', 'ডেবিট')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Credit', 'ক্রেডিট')}</th>
                        <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Running', 'চলমান')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statement.lines.map((line) => (
                        <tr key={`${line.kind}-${line.id}`} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                          <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(line.entryDate)}</td>
                          <td className="ql-num text-[12px] font-medium text-ql-ink">{line.reference}</td>
                          <td className="text-ql-ink-muted">{line.memo}</td>
                          <td className="ql-num text-right text-ql-ink">{line.debitBdt}</td>
                          <td className="ql-num text-right text-ql-ink">{line.creditBdt}</td>
                          <td className="ql-num text-right font-semibold text-ql-ink">{line.runningBalanceBdt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTableContainer>
              )}
            </div>
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}

export function WithholdingPanel({ companyId }: { companyId: string }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [asOf, setAsOf] = useState(todayIso());
  const [status, setStatus] = useState<'PENDING' | 'DEPOSITED' | 'REVERSED' | ''>('PENDING');
  const [taxType, setTaxType] = useState<'VDS' | 'TDS' | 'REVERSE_CHARGE' | ''>('');
  const [entries, setEntries] = useState<WithholdingLiability[]>([]);
  const [proof, setProof] = useState<WithholdingProof | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [queue, proofResponse] = await Promise.all([
        purchaseApi.withholdingLiabilities(companyId, {
          ...(status ? { status } : {}),
          ...(taxType ? { taxType } : {}),
          limit: 500,
        }),
        purchaseApi.withholdingProof(companyId, asOf),
      ]);
      setEntries(queue.entries);
      setProof(proofResponse.proof);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, status, taxType, asOf]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SectionCard
      title={L('VDS / TDS / reverse-charge liability queue', 'ভিডিএস / টিডিএস / রিভার্স-চার্জ দায় সারি')}
      action={
        <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
        </button>
      }
    >
      <Notice
        message={L(
          'Pending VDS, TDS, and reverse-charge liabilities awaiting challan deposit. Complete treasury remittance and Mushak 6.6 / TDS certificates in Treasury & certificates.',
          'চালান জমার অপেক্ষায় থাকা বকেয়া ভিডিএস, টিডিএস ও রিভার্স-চার্জ দায়। ট্রেজারি জমা ও মূসক ৬.৬/টিডিএস সনদ ট্রেজারি ও সনদ অংশে সম্পন্ন করুন।',
        )}
        tone="info"
      />
      {error ? <div className="mt-3"><ErrorBanner message={error} /></div> : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Proof date', 'প্রমাণ তারিখ')}</span>
          <input type="date" className={INPUT_CLASS} value={asOf} onChange={(event) => setAsOf(event.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Status', 'স্ট্যাটাস')}</span>
          <select className={INPUT_CLASS} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="">{L('All', 'সব')}</option>
            <option value="PENDING">{L('Pending', 'অপেক্ষমাণ')}</option>
            <option value="DEPOSITED">{L('Deposited', 'জমাকৃত')}</option>
            <option value="REVERSED">{L('Reversed', 'বাতিল')}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Tax type', 'করের ধরন')}</span>
          <select className={INPUT_CLASS} value={taxType} onChange={(event) => setTaxType(event.target.value as typeof taxType)}>
            <option value="">{L('All', 'সব')}</option>
            <option value="VDS">VDS</option>
            <option value="TDS">TDS</option>
            <option value="REVERSE_CHARGE">{L('Reverse charge VAT', 'রিভার্স চার্জ ভ্যাট')}</option>
          </select>
        </label>
        <div className="flex items-end">
          <button type="button" className="ql-btn ql-btn-primary min-h-11 w-full text-[13px]" onClick={() => void load()} disabled={loading}>
            <ShieldCheck size={15} /> {loading ? L('Loading…', 'লোড হচ্ছে…') : L('Load queue', 'দায় সারি লোড')}
          </button>
        </div>
      </div>

      {proof ? (
        <div className="mt-4 space-y-2">
          <ProofRow label={L('VDS payable', 'প্রদেয় ভিডিএস')} gl={`${poishaToBdtString(proof.vds.glPoisha)} BDT`} subledger={`${poishaToBdtString(proof.vds.liabilityPoisha)} BDT`} difference={`${poishaToBdtString(proof.vds.differencePoisha)} BDT`} agrees={proof.vds.agrees} locale={locale} />
          <ProofRow label={L('TDS payable', 'প্রদেয় টিডিএস')} gl={`${poishaToBdtString(proof.tds.glPoisha)} BDT`} subledger={`${poishaToBdtString(proof.tds.liabilityPoisha)} BDT`} difference={`${poishaToBdtString(proof.tds.differencePoisha)} BDT`} agrees={proof.tds.agrees} locale={locale} />
          <ProofRow label={L('Reverse-charge VAT payable', 'প্রদেয় রিভার্স-চার্জ ভ্যাট')} gl={`${poishaToBdtString(proof.reverseCharge.glPoisha)} BDT`} subledger={`${poishaToBdtString(proof.reverseCharge.liabilityPoisha)} BDT`} difference={`${poishaToBdtString(proof.reverseCharge.differencePoisha)} BDT`} agrees={proof.reverseCharge.agrees} locale={locale} />
        </div>
      ) : null}

      <div className="mt-4">
        {loading && entries.length === 0 ? (
          <div className="space-y-2.5" aria-busy="true" aria-label={L('Loading withholding liabilities', 'উৎসে কর দায় লোড হচ্ছে')}>
            <div className="ql-skeleton h-10 w-full rounded-ql-control" />
            <div className="ql-skeleton h-12 w-full rounded-ql-control" />
          </div>
        ) : entries.length === 0 ? (
          <EmptyState title={L('No withholding liabilities in this view', 'এই দৃশ্যে কোনো উৎসে কর দায় নেই')} hint={L('Post a supplier payment or a reverse-charge bill to create a real liability.', 'বাস্তব দায় তৈরি করতে সরবরাহকারী পরিশোধ বা রিভার্স-চার্জ বিল পোস্ট করুন।')} />
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[1000px] text-[13px]">
              <caption className="sr-only">{L('Withholding tax liabilities', 'উৎসে কর দায়')}</caption>
              <thead>
                <tr className={TERRA_THEAD_ROW_CLASS}>
                  <th scope="col" className={thLabelClass(locale)}>{L('Tax', 'কর')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Period', 'সময়কাল')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Party', 'পক্ষ')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Source', 'উৎস')}</th>
                  <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Base', 'বেস')}</th>
                  <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Rate', 'হার')}</th>
                  <th scope="col" className="!bg-transparent text-right text-[12px] font-semibold uppercase tracking-[0.06em]">{L('Amount', 'পরিমাণ')}</th>
                  <th scope="col" className={thLabelClass(locale)}>{L('Status', 'স্ট্যাটাস')}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#FAFBF9] dark:hover:bg-ql-surface-muted/50">
                    <td className="font-semibold text-ql-ink">{humanizeEnumLabel(entry.taxType, locale)}</td>
                    <td className="ql-num text-ql-ink-muted">{entry.taxPeriod}</td>
                    <td className="text-ql-ink-muted">{entry.partyNameEn}</td>
                    <td className="text-ql-ink-muted">
                      <span className="ql-num text-[12px] font-medium text-ql-ink">{entry.sourceType === 'PAYMENT' ? entry.paymentNumber : entry.billNo}</span>
                      {entry.supplierInvoiceNo ? <span className="ql-num block text-[12px] text-ql-ink-muted">{entry.supplierInvoiceNo}</span> : null}
                    </td>
                    <td className="ql-num text-right text-ql-ink">{entry.baseBdt}</td>
                    <td className="ql-num text-right text-ql-ink">{ratePercent(entry.rateBps)}</td>
                    <td className="ql-num text-right font-semibold text-ql-ink">{entry.amountBdt}</td>
                    <td>
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold leading-4 ${
                          entry.status === 'PENDING'
                            ? 'border-ql-warning/25 bg-ql-warning-soft text-ql-warning'
                            : entry.status === 'DEPOSITED'
                              ? 'border-ql-accent/25 bg-ql-accent-soft text-ql-accent'
                              : 'border-ql-danger/25 bg-ql-danger-soft text-ql-danger'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            entry.status === 'PENDING'
                              ? 'bg-ql-warning'
                              : entry.status === 'DEPOSITED'
                                ? 'bg-ql-accent'
                                : 'bg-ql-danger'
                          }`}
                          aria-hidden="true"
                        />
                        {humanizeEnumLabel(entry.status, locale)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </div>
    </SectionCard>
  );
}
