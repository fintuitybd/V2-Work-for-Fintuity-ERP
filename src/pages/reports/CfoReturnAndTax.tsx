import { type ProfitAndLossReport, type VatRegisterReport } from '../../reports/api';
function pctFormat(numerator: number, denominator: number): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const val = (numerator / denominator) * 100;
  if (!Number.isFinite(val)) return '—';
  return `${val.toFixed(1)}%`;
}

type Props = {
  L: (en: string, bn: string) => string;
  analytics: {
    pbtP: bigint;
    taxP: bigint;
    npm: number | null;
    assetTurnover: number | null;
    eqMultiplier: number | null;
    dupontRoe: number | null;
    claimedInputVatP: bigint;
    blockedInputVatP: bigint;
    totalInputVatP: bigint;
  };
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  onOpenCorporateTax: () => void;
  pnl: ProfitAndLossReport | undefined;
  vatPurchaseRegister: VatRegisterReport | undefined;
};

export function CfoReturnAndTax({ L, analytics, money, onOpenCorporateTax, pnl, vatPurchaseRegister }: Props) {
  return (
    <>
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div>
          <h3 className="text-[16px] font-semibold text-ql-ink">
            {L('DuPont 3-Step ROE Decomposition', 'ডুপন্ট ৩-ধাপ আরওই (ROE) বিশ্লেষণ')}
          </h3>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L(
              'ROE = Net Profit Margin × Asset Turnover × Equity Multiplier',
              'ROE = নিট মুনাফার হার × সম্পদ আবর্তন × ইকুইটি গুণক',
            )}
          </p>
        </div>
        <dl className="grid divide-y divide-ql-border rounded-xl border border-ql-border sm:grid-cols-4 sm:divide-x sm:divide-y-0 overflow-hidden">
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Net Profit Margin', 'নিট মুনাফার হার')}</dt>
            <dd className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
              {analytics.npm !== null ? `${(analytics.npm * 100).toFixed(2)}%` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Net Income / Revenue', 'নিট মুনাফা / রাজস্ব')}</p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Asset Turnover', 'সম্পদ আবর্তন')}</dt>
            <dd className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
              {analytics.assetTurnover !== null ? `${analytics.assetTurnover.toFixed(2)}×` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Revenue / Total Assets', 'রাজস্ব / মোট সম্পদ')}</p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Equity Multiplier', 'ইকুইটি গুণক')}</dt>
            <dd className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
              {analytics.eqMultiplier !== null ? `${analytics.eqMultiplier.toFixed(2)}×` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">{L('Total Assets / Equity', 'মোট সম্পদ / ইকুইটি')}</p>
          </div>
          <div className="bg-ql-brand-soft/35 p-3.5">
            <dt className="text-[12px] font-semibold text-ql-brand">
              {L('Resulting Return on Equity', 'নীট ইকুইটি আয় (ROE)')}
            </dt>
            <dd className="ql-num mt-1.5 text-[22px] font-bold text-ql-ink">
              {analytics.dupontRoe !== null ? `${(analytics.dupontRoe * 100).toFixed(2)}%` : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {analytics.dupontRoe !== null
                ? L('Period return on book equity', 'বই ইকুইটির ওপর সাময়িক আয়')
                : L('Requires positive Revenue, Assets & Equity', 'ধনাত্মক রাজস্ব, সম্পদ ও ইকুইটি প্রয়োজন')}
            </p>
          </div>
        </dl>
      </section>
      <section className="ql-card p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[16px] font-semibold text-ql-ink">
            {L('Book tax and input VAT', 'হিসাবকৃত কর ও ইনপুট ভ্যাট')}
          </h3>
          <button type="button" className="ql-btn ql-btn-secondary min-h-10 text-[13px]" onClick={onOpenCorporateTax}>
            {L('Open ITA 2023 tax schedule', 'আয়কর আইন ২০২৩ কর তফসিল খুলুন')}
          </button>
        </div>
        <dl className="grid divide-y divide-ql-border rounded-xl border border-ql-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 overflow-hidden">
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">
              {L('Effective book tax rate', 'হিসাবকৃত কার্যকর কর হার')}
            </dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
              {analytics.pbtP > 0n ? pctFormat(Number(analytics.taxP), Number(analytics.pbtP)) : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Book tax provision', 'হিসাবকৃত কর সঞ্চিতি')}:{' '}
              <span className="ql-num">{pnl ? money(analytics.taxP) : '—'}</span>
            </p>
          </div>
          <div className="bg-ql-surface-muted/35 p-3.5">
            <dt className="text-[12px] font-medium text-ql-ink-muted">
              {L('Input VAT Rebate Capture Rate', 'ইনপুট ভ্যাট রিবেট অর্জন হার')}
            </dt>
            <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-success">
              {vatPurchaseRegister
                ? pctFormat(Number(analytics.claimedInputVatP), Number(analytics.totalInputVatP))
                : '—'}
            </dd>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('Claimable', 'দাবিযোগ্য')}:{' '}
              <span className="ql-num">{vatPurchaseRegister ? money(analytics.claimedInputVatP) : '—'}</span> ·{' '}
              {L('Blocked', 'বাতিল')}:{' '}
              <span className="ql-num">{vatPurchaseRegister ? money(analytics.blockedInputVatP) : '—'}</span>
            </p>
          </div>
        </dl>
      </section>
    </>
  );
}
