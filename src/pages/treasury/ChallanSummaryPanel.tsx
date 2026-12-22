import { Banknote, CheckCircle2, FileClock, Landmark } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { TreasuryLiability, TreasuryTaxType } from '../../treasury/api';
import { treasuryApi } from '../../treasury/api';
import { ratePercent, todayIso } from '../purchases/purchasesUi';
import { apiErrorMessage, Notice } from '../setup/setupUi';
import { ChallanSummaryRegister } from './ChallanSummaryRegister';
import type { BdFiscalQuarterKey } from './treasuryUi';
import { downloadCsvFile, formatPoisha, resolveBdFiscalQuarter, resolveLiabilityYearMonth } from './treasuryUi';

export interface ChallanBucket {
  key: string;
  periodSort: string;
  periodLabelEn: string;
  periodLabelBn: string;
  fiscalYear: string;
  quarter: BdFiscalQuarterKey;
  taxType: TreasuryTaxType;
  economicCode: string;
  count: number;
  basePoisha: bigint;
  taxPoisha: bigint;
  pendingPoisha: bigint;
  depositedPoisha: bigint;
  items: TreasuryLiability[];
}

export function ChallanSummaryPanel({
  companyId,
  canView,
  onError,
}: {
  companyId: string;
  canView: boolean;
  onError: (value: string | null) => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [entries, setEntries] = useState<TreasuryLiability[]>([]);
  const [loading, setLoading] = useState(false);
  const [grouping, setGrouping] = useState<'MONTHLY' | 'QUARTERLY'>('QUARTERLY');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'DEPOSITED'>('ALL');
  const [taxFilter, setTaxFilter] = useState<TreasuryTaxType | ''>('');
  const [fiscalYearFilter, setFiscalYearFilter] = useState<string>('ALL');

  const load = useCallback(async () => {
    if (!companyId || !canView) return;
    setLoading(true);
    onError(null);
    try {
      const response = await treasuryApi.liabilities(companyId, { limit: 500 });
      setEntries(response.entries.filter((item) => item.status !== 'REVERSED'));
    } catch (caught) {
      onError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, canView, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const enriched = useMemo(() => {
    return entries.map((entry) => {
      const yearMonth = resolveLiabilityYearMonth(entry);
      const q = resolveBdFiscalQuarter(yearMonth);
      return {
        ...entry,
        yearMonth,
        fiscalYear: q.fiscalYear,
        quarter: q.quarter,
        quarterLabelEn: q.quarterLabelEn,
        quarterLabelBn: q.quarterLabelBn,
      };
    });
  }, [entries]);

  const fiscalYears = useMemo(() => {
    return Array.from(new Set(enriched.map((item) => item.fiscalYear))).sort((a, b) => b.localeCompare(a));
  }, [enriched]);

  const filtered = useMemo(() => {
    return enriched.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (taxFilter && item.taxType !== taxFilter) return false;
      if (fiscalYearFilter !== 'ALL' && item.fiscalYear !== fiscalYearFilter) return false;
      return true;
    });
  }, [enriched, statusFilter, taxFilter, fiscalYearFilter]);

  const kpis = useMemo(() => {
    let totalBase = 0n;
    let totalTax = 0n;
    let pendingTax = 0n;
    let depositedTax = 0n;
    const econCodes = new Set<string>();
    for (const item of filtered) {
      const base = BigInt(item.basePoisha || '0');
      const amt = BigInt(item.amountPoisha || '0');
      totalBase += base;
      totalTax += amt;
      if (item.status === 'PENDING') pendingTax += amt;
      if (item.status === 'DEPOSITED') depositedTax += amt;
      if (item.economicCode?.trim()) econCodes.add(item.economicCode.trim());
    }
    return {
      totalBase,
      totalTax,
      pendingTax,
      depositedTax,
      econCount: econCodes.size,
      itemCount: filtered.length,
    };
  }, [filtered]);

  const buckets = useMemo<ChallanBucket[]>(() => {
    const map = new Map<string, ChallanBucket>();
    for (const item of filtered) {
      const econ = item.economicCode?.trim() || 'UNASSIGNED';
      const periodKey = grouping === 'MONTHLY' ? item.yearMonth : `${item.fiscalYear}-${item.quarter}`;
      const bucketKey = `${periodKey}|${item.taxType}|${econ}`;
      let bucket = map.get(bucketKey);
      if (!bucket) {
        bucket = {
          key: bucketKey,
          periodSort: grouping === 'MONTHLY' ? item.yearMonth : `${item.fiscalYear}-${item.quarter}`,
          periodLabelEn:
            grouping === 'MONTHLY'
              ? `${item.yearMonth} (${item.quarter})`
              : `${item.fiscalYear} · ${item.quarterLabelEn}`,
          periodLabelBn:
            grouping === 'MONTHLY'
              ? `${item.yearMonth} (${item.quarter})`
              : `${item.fiscalYear} · ${item.quarterLabelBn}`,
          fiscalYear: item.fiscalYear,
          quarter: item.quarter,
          taxType: item.taxType,
          economicCode: econ,
          count: 0,
          basePoisha: 0n,
          taxPoisha: 0n,
          pendingPoisha: 0n,
          depositedPoisha: 0n,
          items: [],
        };
        map.set(bucketKey, bucket);
      }
      const base = BigInt(item.basePoisha || '0');
      const amt = BigInt(item.amountPoisha || '0');
      bucket.count += 1;
      bucket.basePoisha += base;
      bucket.taxPoisha += amt;
      if (item.status === 'PENDING') bucket.pendingPoisha += amt;
      if (item.status === 'DEPOSITED') bucket.depositedPoisha += amt;
      bucket.items.push(item);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.periodSort.localeCompare(a.periodSort) ||
        a.taxType.localeCompare(b.taxType) ||
        a.economicCode.localeCompare(b.economicCode),
    );
  }, [filtered, grouping]);

  const exportBatchSummaryCsv = () => {
    const headers = [
      'Period',
      'Fiscal Year',
      'Quarter',
      'Tax Type',
      'Economic Code',
      'Liability Count',
      'Base Amount (BDT)',
      'Total Withheld (BDT)',
      'Pending Deposit (BDT)',
      'Deposited (BDT)',
    ];
    const rows = buckets.map((b) => [
      b.periodLabelEn,
      b.fiscalYear,
      b.quarter,
      b.taxType,
      b.economicCode === 'UNASSIGNED' ? 'Unassigned' : b.economicCode,
      b.count,
      formatPoisha(b.basePoisha),
      formatPoisha(b.taxPoisha),
      formatPoisha(b.pendingPoisha),
      formatPoisha(b.depositedPoisha),
    ]);
    downloadCsvFile(`a-challan-summary-${grouping.toLowerCase()}-${todayIso()}.csv`, headers, rows);
  };

  const exportItemsCsv = (subset: typeof filtered, filenamePrefix: string) => {
    const headers = [
      'Fiscal Year',
      'Fiscal Quarter',
      'Month',
      'Tax Period',
      'Tax Type',
      'Economic Code',
      'Status',
      'Party Code',
      'Party Name',
      'Source Document',
      'Supplier Invoice',
      'Base Amount (BDT)',
      'Rate (%)',
      'Withheld Tax (BDT)',
      'Challan Number',
      'Deposited Date',
    ];
    const rows = subset.map((item) => [
      item.fiscalYear,
      item.quarterLabelEn,
      item.yearMonth,
      item.taxPeriod,
      item.taxType,
      item.economicCode ?? 'Unassigned',
      humanizeEnumLabel(item.status, 'en-BD'),
      item.partyCode,
      item.partyNameEn,
      item.paymentNumber ?? item.billNo ?? '',
      item.supplierInvoiceNo ?? '',
      formatPoisha(BigInt(item.basePoisha || '0')),
      ratePercent(item.rateBps),
      formatPoisha(BigInt(item.amountPoisha || '0')),
      item.challanNumber ?? '',
      item.depositedAt ? item.depositedAt.slice(0, 10) : '',
    ]);
    downloadCsvFile(`${filenamePrefix}-${todayIso()}.csv`, headers, rows);
  };

  if (!canView) {
    return (
      <Notice
        message={L(
          'You do not have permission to view the treasury challan summary.',
          'ট্রেজারি চালান সারসংক্ষেপ দেখার অনুমতি আপনার নেই।',
        )}
        tone="warning"
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Taxable Base', 'করযোগ্য ভিত্তি')}</p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-ink">{money(kpis.totalBase)}</p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand"
              aria-hidden="true"
            >
              <Banknote size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L(`${kpis.itemCount} withholding entries`, `${kpis.itemCount}টি উৎসে কর এন্ট্রি`)}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-ink-muted">{L('Total Tax Withheld', 'মোট কর্তিত কর')}</p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-ink">{money(kpis.totalTax)}</p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent"
              aria-hidden="true"
            >
              <Landmark size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L(`${kpis.econCount} Economic Codes active`, `${kpis.econCount}টি সক্রিয় অর্থনৈতিক কোড`)}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-warning">{L('Pending Deposit', 'জমার অপেক্ষায়')}</p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-warning">
                {money(kpis.pendingTax)}
              </p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-warning-soft text-ql-warning"
              aria-hidden="true"
            >
              <FileClock size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Ready for A-Challan / TR-6 batching', 'এ-চালান / টিআর-৬ ব্যাচিংয়ের জন্য প্রস্তুত')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ql-success">
                {L('Deposited via Challans', 'চালানের মাধ্যমে জমাকৃত')}
              </p>
              <p className="ql-num mt-1.5 text-[20px] font-bold tracking-tight text-ql-success">
                {money(kpis.depositedTax)}
              </p>
            </div>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent"
              aria-hidden="true"
            >
              <CheckCircle2 size={17} />
            </span>
          </div>
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {L('Cleared to treasury accounts', 'ট্রেজারি হিসাবে জমাকৃত')}
          </p>
        </div>
      </div>

      <ChallanSummaryRegister
        L={L}
        buckets={buckets}
        exportBatchSummaryCsv={exportBatchSummaryCsv}
        exportItemsCsv={exportItemsCsv}
        filtered={filtered}
        fiscalYearFilter={fiscalYearFilter}
        fiscalYears={fiscalYears}
        grouping={grouping}
        load={load}
        loading={loading}
        locale={locale}
        money={money}
        setFiscalYearFilter={setFiscalYearFilter}
        setGrouping={setGrouping}
        setStatusFilter={setStatusFilter}
        setTaxFilter={setTaxFilter}
        statusFilter={statusFilter}
        taxFilter={taxFilter}
      />
    </div>
  );
}
