import { useCallback, useEffect, useMemo, useState } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { masterApi, type Party } from '../../masters/api';
import {
  reportsApi,
  type ReportCatalog,
  type ReportQuery,
  type VatReturnDraft,
  type WithholdingRegister,
} from '../../reports/api';
import { treasuryApi, type TreasuryLiability } from '../../treasury/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { QuarterlyTaxReturnControls } from './QuarterlyTaxReturnControls';
import { QuarterlyTaxReturnSchedules } from './QuarterlyTaxReturnSchedules';
import { poishaToBdtPlain, triggerCsvDownload } from './reportFormat';

export type BdQuarterId = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export interface QuarterlyLine {
  id: string;
  taxType: string;
  sectionLabel: string;
  economicCode: string;
  taxPeriod: string;
  partyId: string;
  partyCode: string;
  partyName: string;
  tin: string;
  bin: string;
  docRef: string;
  basePoisha: bigint;
  rateBps: number;
  taxPoisha: bigint;
  status: string;
  challanNumber: string;
}

const BD_QUARTERS: Array<{
  id: BdQuarterId;
  en: string;
  bn: string;
  range: (startYear: number) => { from: string; to: string };
}> = [
  {
    id: 'Q1',
    en: 'Q1: Jul–Sep',
    bn: '১ম ত্রৈমাসিক: জুলাই–সেপ্টেম্বর',
    range: (y) => ({ from: `${y}-07-01`, to: `${y}-09-30` }),
  },
  {
    id: 'Q2',
    en: 'Q2: Oct–Dec',
    bn: '২য় ত্রৈমাসিক: অক্টোবর–ডিসেম্বর',
    range: (y) => ({ from: `${y}-10-01`, to: `${y}-12-31` }),
  },
  {
    id: 'Q3',
    en: 'Q3: Jan–Mar',
    bn: '৩য় ত্রৈমাসিক: জানুয়ারি–মার্চ',
    range: (y) => ({
      from: `${y + 1}-01-01`,
      to: new Date(Date.UTC(y + 1, 2, 31)).toISOString().slice(0, 10),
    }),
  },
  {
    id: 'Q4',
    en: 'Q4: Apr–Jun',
    bn: '৪র্থ ত্রৈমাসিক: এপ্রিল–জুন',
    range: (y) => ({ from: `${y + 1}-04-01`, to: `${y + 1}-06-30` }),
  },
];

function inferCurrentBdFyStart(): number {
  const now = new Date();
  return now.getUTCMonth() + 1 >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

export function QuarterlyTaxReturnWorkbench({
  companyId,
  companyName,
  branchId,
  fiscalYears,
  locale,
  money,
}: {
  companyId: string;
  companyName: string;
  branchId: string;
  fiscalYears: ReportCatalog['fiscalYears'];
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
}) {
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const fyOptions = useMemo(() => {
    const startYears = new Set<number>([inferCurrentBdFyStart(), 2026, 2025]);
    for (const fy of fiscalYears) {
      const y = Number(fy.startDate.slice(0, 4));
      if (Number.isFinite(y) && y > 2000) startYears.add(y);
    }
    return Array.from(startYears)
      .sort((a, b) => b - a)
      .map((startYear) => ({
        startYear,
        label: `${startYear}-${startYear + 1}`,
      }));
  }, [fiscalYears]);

  const [fyStartYear, setFyStartYear] = useState<number>(() => fyOptions[0]?.startYear ?? inferCurrentBdFyStart());
  const [quarter, setQuarter] = useState<BdQuarterId>('Q1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withholding, setWithholding] = useState<WithholdingRegister | null>(null);
  const [vatDraft, setVatDraft] = useState<VatReturnDraft | null>(null);
  const [liabilities, setLiabilities] = useState<TreasuryLiability[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [printOpen, setPrintOpen] = useState(false);

  const quarterDef = BD_QUARTERS.find((q) => q.id === quarter) ?? BD_QUARTERS[0]!;
  const { from, to } = useMemo(() => quarterDef.range(fyStartYear), [quarterDef, fyStartYear]);

  const loadQuarterly = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const query: ReportQuery = { from, to, ...(branchId ? { branchId } : {}) };
      const [whRes, vatRes, liabRes, partyRes] = await Promise.allSettled([
        reportsApi.run<WithholdingRegister>(companyId, 'WITHHOLDING_REGISTER', query),
        !branchId ? reportsApi.run<VatReturnDraft>(companyId, 'VAT_RETURN_DRAFT', { from, to }) : Promise.resolve(null),
        treasuryApi.liabilities(companyId, { limit: 500 }),
        masterApi.parties(companyId, { type: 'SUPPLIER', pageSize: 200 }),
      ]);
      if (whRes.status === 'fulfilled') {
        setWithholding(whRes.value.report);
      } else {
        setWithholding(null);
        setError(apiErrorMessage(whRes.reason));
      }
      setVatDraft(vatRes.status === 'fulfilled' && vatRes.value ? vatRes.value.report : null);
      setLiabilities(liabRes.status === 'fulfilled' ? liabRes.value.entries : []);
      setSuppliers(partyRes.status === 'fulfilled' ? partyRes.value.parties : []);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, from, to, branchId]);

  useEffect(() => {
    void loadQuarterly();
  }, [loadQuarterly]);

  const partyById = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of suppliers) map.set(p.id, p);
    return map;
  }, [suppliers]);

  const partyByName = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of suppliers) map.set(p.nameEn.trim().toLowerCase(), p);
    return map;
  }, [suppliers]);

  const liabilityById = useMemo(() => {
    const map = new Map<string, TreasuryLiability>();
    for (const l of liabilities) map.set(l.id, l);
    return map;
  }, [liabilities]);

  const lines = useMemo<QuarterlyLine[]>(() => {
    if (!withholding) return [];
    return withholding.rows.map((row, idx) => {
      const id = String(row.liabilityId ?? `row-${idx}`);
      const liab = liabilityById.get(id);
      const pId = String(row.partyId ?? liab?.partyId ?? '');
      const partyName = String(row.partyNameEn ?? liab?.partyNameEn ?? '—');
      const party = partyById.get(pId) ?? partyByName.get(partyName.trim().toLowerCase());
      const taxType = String(row.taxType ?? liab?.taxType ?? 'TDS');
      const rawSection = String(row.sectionCode ?? row.schedule ?? '');
      const rateBps = Number(row.rateBps ?? liab?.rateBps ?? 0);
      const sectionLabel =
        rawSection ||
        (taxType === 'VDS'
          ? 'VAT Act 2012 s.49 (Mushak 6.6)'
          : taxType === 'REVERSE_CHARGE'
            ? 'VAT Act s.20 (Imported Services)'
            : rateBps === 1000
              ? 'ITA 2023 s.90 (Professional / Technical)'
              : rateBps === 500
                ? 'ITA 2023 s.89 / s.91 (Supply / Rent)'
                : 'ITA 2023 s.89–108 Withholding');
      return {
        id,
        taxType,
        sectionLabel,
        economicCode: String(row.economicCode ?? liab?.economicCode ?? '1/1141/0010/0311'),
        taxPeriod: String(row.taxPeriod ?? liab?.taxPeriod ?? from.slice(0, 7)),
        partyId: pId,
        partyCode: party?.code ?? liab?.partyCode ?? '',
        partyName,
        tin: String(row.partyTin ?? party?.tin ?? '').trim(),
        bin: String(row.partyBin ?? party?.bin ?? '').trim(),
        docRef: String(row.billNo ?? row.paymentNumber ?? liab?.billNo ?? liab?.paymentNumber ?? '—'),
        basePoisha: BigInt(String(row.basePoisha ?? liab?.basePoisha ?? '0')),
        rateBps,
        taxPoisha: BigInt(String(row.amountPoisha ?? liab?.amountPoisha ?? '0')),
        status: String(row.status ?? liab?.status ?? 'PENDING'),
        challanNumber: String(row.challanNumber ?? liab?.challanNumber ?? ''),
      };
    });
  }, [withholding, liabilityById, partyById, partyByName, from]);

  const metrics = useMemo(() => {
    let grossPayments = 0n;
    let tdsDeducted = 0n;
    let vdsDeducted = 0n;
    let depositedTotal = 0n;
    let outstandingTotal = 0n;
    for (const l of lines) {
      grossPayments += l.basePoisha;
      if (l.taxType === 'TDS') tdsDeducted += l.taxPoisha;
      if (l.taxType === 'VDS' || l.taxType === 'REVERSE_CHARGE') vdsDeducted += l.taxPoisha;
      if (l.status === 'DEPOSITED') depositedTotal += l.taxPoisha;
      else if (l.status !== 'REVERSED') outstandingTotal += l.taxPoisha;
    }
    return { grossPayments, tdsDeducted, vdsDeducted, depositedTotal, outstandingTotal };
  }, [lines]);

  const sectionBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        taxType: string;
        sectionLabel: string;
        economicCode: string;
        count: number;
        basePoisha: bigint;
        withheldPoisha: bigint;
        depositedPoisha: bigint;
        pendingPoisha: bigint;
      }
    >();
    for (const l of lines) {
      const key = `${l.taxType}|${l.sectionLabel}|${l.economicCode}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          taxType: l.taxType,
          sectionLabel: l.sectionLabel,
          economicCode: l.economicCode,
          count: 0,
          basePoisha: 0n,
          withheldPoisha: 0n,
          depositedPoisha: 0n,
          pendingPoisha: 0n,
        };
        map.set(key, entry);
      }
      entry.count += 1;
      entry.basePoisha += l.basePoisha;
      entry.withheldPoisha += l.taxPoisha;
      if (l.status === 'DEPOSITED') entry.depositedPoisha += l.taxPoisha;
      else if (l.status !== 'REVERSED') entry.pendingPoisha += l.taxPoisha;
    }
    return Array.from(map.values()).sort((a, b) => Number(b.withheldPoisha - a.withheldPoisha));
  }, [lines]);

  const supplierAudit = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        partyCode: string;
        partyName: string;
        tin: string;
        bin: string;
        txnCount: number;
        grossPoisha: bigint;
        withheldPoisha: bigint;
        hasTds: boolean;
        hasVds: boolean;
      }
    >();
    for (const l of lines) {
      const key = l.partyId || l.partyName.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          partyCode: l.partyCode,
          partyName: l.partyName,
          tin: l.tin,
          bin: l.bin,
          txnCount: 0,
          grossPoisha: 0n,
          withheldPoisha: 0n,
          hasTds: false,
          hasVds: false,
        };
        map.set(key, entry);
      }
      entry.txnCount += 1;
      entry.grossPoisha += l.basePoisha;
      entry.withheldPoisha += l.taxPoisha;
      if (l.taxType === 'TDS') entry.hasTds = true;
      if (l.taxType === 'VDS' || l.taxType === 'REVERSE_CHARGE') entry.hasVds = true;
    }
    return Array.from(map.values()).sort((a, b) => {
      const aMissing = (!a.tin ? 2 : 0) + (!a.bin ? 1 : 0);
      const bMissing = (!b.tin ? 2 : 0) + (!b.bin ? 1 : 0);
      return bMissing - aMissing || Number(b.withheldPoisha - a.withheldPoisha);
    });
  }, [lines]);

  const missingTinCount = supplierAudit.filter((s) => !s.tin).length;
  const missingBinCount = supplierAudit.filter((s) => !s.bin).length;

  const downloadReturnPackCsv = () => {
    const headers = [
      'Company',
      'Fiscal Year',
      'Quarter',
      'Period From',
      'Period To',
      'Tax Type',
      'Statutory Section / Schedule',
      'Economic Code',
      'Tax Period',
      'Supplier Code',
      'Supplier Name',
      'Supplier e-TIN',
      'Supplier BIN',
      'TIN Readiness',
      'Document Reference',
      'Gross Payment Base (BDT)',
      'Rate (%)',
      'Tax Withheld (BDT)',
      'Deposit Status',
      'Challan Number',
    ];
    const rows = lines.map((l) => [
      companyName,
      `${fyStartYear}-${fyStartYear + 1}`,
      quarter,
      from,
      to,
      l.taxType,
      l.sectionLabel,
      l.economicCode,
      l.taxPeriod,
      l.partyCode,
      l.partyName,
      l.tin || 'MISSING',
      l.bin || 'MISSING',
      l.tin ? 'Verified' : 'e-TIN Missing',
      l.docRef,
      poishaToBdtPlain(l.basePoisha),
      (l.rateBps / 100).toFixed(2),
      poishaToBdtPlain(l.taxPoisha),
      humanizeEnumLabel(l.status, 'en-BD'),
      l.challanNumber,
    ]);
    triggerCsvDownload(
      `quarterly-withholding-return-FY${fyStartYear}-${fyStartYear + 1}-${quarter}.csv`,
      headers,
      rows,
    );
  };

  return (
    <div className="space-y-4">
      <QuarterlyTaxReturnControls
        L={L}
        companyName={companyName}
        downloadReturnPackCsv={downloadReturnPackCsv}
        from={from}
        fyOptions={fyOptions}
        fyStartYear={fyStartYear}
        lines={lines}
        loadQuarterly={loadQuarterly}
        loading={loading}
        metrics={metrics}
        money={money}
        quarter={quarter}
        quarterDef={quarterDef}
        setFyStartYear={setFyStartYear}
        setPrintOpen={setPrintOpen}
        setQuarter={setQuarter}
        to={to}
        withholding={withholding}
      />

      {error ? <ErrorBanner message={error} /> : null}
      {loading ? (
        <div
          className="ql-card p-4 sm:p-6 space-y-3"
          aria-busy="true"
          aria-label={L(
            'Compiling quarterly withholding registers and VAT returns…',
            'ত্রৈমাসিক উৎসে কর রেজিস্টার ও ভ্যাট রিটার্ন সংকলন হচ্ছে…',
          )}
        >
          <div className="ql-skeleton h-5 w-64" />
          <div className="grid gap-3 sm:grid-cols-5">
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
            <div className="ql-skeleton h-16" />
          </div>
        </div>
      ) : null}

      {/* ITA 2023 & VDS Section Breakdown */}
      <QuarterlyTaxReturnSchedules
        L={L}
        companyName={companyName}
        from={from}
        fyStartYear={fyStartYear}
        locale={locale}
        metrics={metrics}
        missingBinCount={missingBinCount}
        missingTinCount={missingTinCount}
        money={money}
        printOpen={printOpen}
        quarterDef={quarterDef}
        sectionBreakdown={sectionBreakdown}
        setPrintOpen={setPrintOpen}
        supplierAudit={supplierAudit}
        to={to}
        vatDraft={vatDraft}
      />

      {/* Supplier TIN / BIN Readiness Audit */}
    </div>
  );
}
