import { Download, Printer, RefreshCw } from 'lucide-react';
import { type WithholdingRegister } from '../../reports/api';
import { INPUT_CLASS } from '../setup/setupUi';
import type { BdQuarterId, QuarterlyLine } from './QuarterlyTaxReturnWorkbench';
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

type Props = {
  L: (en: string, bn: string) => string;
  companyName: string;
  downloadReturnPackCsv: () => void;
  from: string;
  fyOptions: { startYear: number; label: string }[];
  fyStartYear: number;
  lines: QuarterlyLine[];
  loadQuarterly: () => Promise<void>;
  loading: boolean;
  metrics: {
    grossPayments: bigint;
    tdsDeducted: bigint;
    vdsDeducted: bigint;
    depositedTotal: bigint;
    outstandingTotal: bigint;
  };
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  quarter: BdQuarterId;
  quarterDef: { id: BdQuarterId; en: string; bn: string; range: (startYear: number) => { from: string; to: string } };
  setFyStartYear: import('react').Dispatch<import('react').SetStateAction<number>>;
  setPrintOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  setQuarter: import('react').Dispatch<import('react').SetStateAction<BdQuarterId>>;
  to: string;
  withholding: WithholdingRegister | null;
};

export function QuarterlyTaxReturnControls({
  L,
  companyName,
  downloadReturnPackCsv,
  from,
  fyOptions,
  fyStartYear,
  lines,
  loadQuarterly,
  loading,
  metrics,
  money,
  quarter,
  quarterDef,
  setFyStartYear,
  setPrintOpen,
  setQuarter,
  to,
  withholding,
}: Props) {
  return (
    <>
      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
              {L(
                `FY ${fyStartYear}-${fyStartYear + 1} · ${quarterDef.en}`,
                `অর্থবছর ${fyStartYear}-${fyStartYear + 1} · ${quarterDef.bn}`,
              )}
            </h2>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {companyName} · <span className="ql-num">{from}</span> {L('to', 'থেকে')}{' '}
              <span className="ql-num">{to}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              disabled={lines.length === 0}
              onClick={downloadReturnPackCsv}
            >
              <Download size={15} />{' '}
              {L('Download Quarterly Return Pack (CSV)', 'ত্রৈমাসিক রিটার্ন প্যাক ডাউনলোড (CSV)')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              onClick={() => setPrintOpen(true)}
            >
              <Printer size={15} /> {L('Print Summary', 'সারসংক্ষেপ প্রিন্ট')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
              onClick={() => void loadQuarterly()}
              aria-label={L('Refresh quarterly return', 'ত্রৈমাসিক রিটার্ন রিফ্রেশ করুন')}
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Bangladesh Fiscal Quarter', 'বাংলাদেশ অর্থবছরের ত্রৈমাসিক')}
            </span>
            <div className="ql-pill-switch">
              {BD_QUARTERS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="ql-pill-option"
                  data-active={quarter === q.id}
                  aria-pressed={quarter === q.id}
                  onClick={() => setQuarter(q.id)}
                >
                  {L(q.en, q.bn)}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Fiscal year', 'অর্থবছর')}
            </span>
            <select
              className={INPUT_CLASS}
              value={fyStartYear}
              onChange={(e) => setFyStartYear(Number(e.target.value))}
            >
              {fyOptions.map((fy) => (
                <option key={fy.startYear} value={fy.startYear}>
                  FY {fy.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x lg:grid-cols-5 lg:divide-y-0">
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('Quarterly Gross Payments', 'ত্রৈমাসিক মোট পরিশোধ')}
          </dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{money(metrics.grossPayments)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            <span className="ql-num">{lines.length}</span> {L('transactions', 'টি লেনদেন')}
          </p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('TDS Deducted (ITA 2023)', 'কর্তিত টিডিএস (আয়কর ২০২৩)')}
          </dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{money(metrics.tdsDeducted)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Income tax at source', 'উৎসে আয়কর')}</p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('VDS Deducted (Mushak 6.6)', 'কর্তিত ভিডিএস (মূসক ৬.৬)')}
          </dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-ink">{money(metrics.vdsDeducted)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Source & reverse-charge VAT', 'উৎসে ও রিভার্স-চার্জ ভ্যাট')}
          </p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-success">{L('Deposited via Challans', 'চালানে জমাকৃত')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-success">{money(metrics.depositedTotal)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            <span className="ql-num">{withholding?.deposits.length ?? 0}</span> {L('challan(s)', 'টি চালান')}
          </p>
        </div>
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-warning">{L('Outstanding Balance', 'বকেয়া জমা')}</dt>
          <dd className="ql-num mt-1.5 text-[19px] font-semibold text-ql-warning">{money(metrics.outstandingTotal)}</dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Pending treasury deposit', 'ট্রেজারি জমার অপেক্ষায়')}
          </p>
        </div>
      </dl>
    </>
  );
}
