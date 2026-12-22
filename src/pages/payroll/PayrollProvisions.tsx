import { Printer } from 'lucide-react';
import { ErrorBanner } from '../setup/setupUi';
import { type usePayroll } from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'fmtMoney'
  | 'gratuityProvisionBdt'
  | 'openWppfScheduleVoucher'
  | 'setGratuityProvisionBdt'
  | 'setWppfFiscalYearLabel'
  | 'setWppfNetProfitBdt'
  | 'wppfComputed'
  | 'wppfFiscalYearLabel'
  | 'wppfNetProfitBdt'
  | 'wppfProfit'
>;

export function PayrollProvisions({
  L,
  fmtMoney,
  gratuityProvisionBdt,
  openWppfScheduleVoucher,
  setGratuityProvisionBdt,
  setWppfFiscalYearLabel,
  setWppfNetProfitBdt,
  wppfComputed,
  wppfFiscalYearLabel,
  wppfNetProfitBdt,
  wppfProfit,
}: Props) {
  return (
    <>
      <div className="ql-card ql-card-pad" data-testid="wppf-allocation-panel">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ql-border pb-3">
          <div>
            <h3 className="text-[16px] font-bold text-ql-ink">
              {L(
                'Bangladesh Labour Act 2006 — WPPF (5% Profit Participation: 80:10:10 Split) & Gratuity',
                'বাংলাদেশ শ্রম আইন ২০০৬ — ডব্লিউপিপিএফ (৫% মুনাফা অংশগ্রহণ: ৮০:১০:১০ বিভাজন) ও গ্র্যাচুইটি',
              )}
            </h3>
            <p className="mt-1 text-[13px] text-ql-ink-muted">
              {L(
                'Chapter XV, Section 234: computes the mandatory 5% net profit allocation distributed 80% to Participatory Fund, 10% to Employee Welfare Fund, and 10% to Bangladesh Workers Welfare Foundation Fund.',
                'অধ্যায় ১৫, ধারা ২৩৪: করপূর্ব নিট মুনাফার ৫% বাধ্যতামূলক বরাদ্দ—৮০% অংশগ্রহণ তহবিল, ১০% কল্যাণ তহবিল এবং ১০% সরকারি শ্রমিক কল্যাণ ফাউন্ডেশন তহবিল।',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openWppfScheduleVoucher}
              disabled={wppfNetProfitBdt === ''}
              className="ql-btn ql-btn-secondary ql-btn-sm"
              data-testid="print-wppf-schedule-btn"
            >
              <Printer size={13} aria-hidden /> {L('Print WPPF 80:10:10 Schedule', 'ডব্লিউপিপিএফ তফসিল প্রিন্ট')}
            </button>
          </div>
        </div>

        {wppfProfit.isError ? (
          <ErrorBanner
            message={L('Could not load profit before tax. Retry or enter the amount from your records.', 'করপূর্ব মুনাফা লোড করা যায়নি। আবার চেষ্টা করুন বা আপনার রেকর্ড থেকে পরিমাণ লিখুন।')}
            onRetry={() => void wppfProfit.refetch()}
          />
        ) : null}

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Fiscal Year Label', 'অর্থবছর')}
            </span>
            <input
              type="text"
              value={wppfFiscalYearLabel}
              onChange={(e) => setWppfFiscalYearLabel(e.target.value)}
              className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Accounting Net Profit Before Tax (BDT)', 'করপূর্ব নিট মুনাফা (টাকা)')}
            </span>
            <input
              type="number"
              min="0"
              step="10000"
              value={wppfNetProfitBdt}
              onChange={(e) => setWppfNetProfitBdt(e.target.value)}
              className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
              data-testid="wppf-net-profit-input"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Gratuity Provision u/s 2(10) (BDT)', 'গ্র্যাচুইটি সঞ্চিতি ধারা ২(১০) (টাকা)')}
            </span>
            <input
              type="number"
              min="0"
              step="5000"
              value={gratuityProvisionBdt}
              onChange={(e) => setGratuityProvisionBdt(e.target.value)}
              className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
              data-testid="wppf-gratuity-input"
            />
          </label>
        </div>

        {wppfNetProfitBdt !== '' ? <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
            <span className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Total 5% WPPF Pool', 'মোট ৫% ডব্লিউপিপিএফ তহবিল')}
            </span>
            <p className="ql-num mt-1 text-base font-bold text-ql-ink">{fmtMoney(wppfComputed.totalWppf5Pct)}</p>
          </div>
          <div className="rounded-ql-control border border-ql-success/30 bg-ql-success-soft p-3">
            <span className="text-[12px] font-semibold text-ql-success">
              {L('80% Participatory Fund', '৮০% অংশগ্রহণ তহবিল')}
            </span>
            <p className="ql-num mt-1 text-base font-bold text-ql-ink">{fmtMoney(wppfComputed.participatory80Pct)}</p>
          </div>
          <div className="rounded-ql-control border border-ql-info/30 bg-ql-info-soft p-3">
            <span className="text-[12px] font-semibold text-ql-info">
              {L('10% Employee Welfare Fund', '১০% কর্মী কল্যাণ তহবিল')}
            </span>
            <p className="ql-num mt-1 text-base font-bold text-ql-ink">{fmtMoney(wppfComputed.welfare10Pct)}</p>
          </div>
          <div className="rounded-ql-control border border-ql-warning/30 bg-ql-warning-soft p-3">
            <span className="text-[12px] font-semibold text-ql-warning">
              {L("10% Govt Workers' Welfare Fund", '১০% সরকারি শ্রমিক কল্যাণ তহবিল')}
            </span>
            <p className="ql-num mt-1 text-base font-bold text-ql-ink">{fmtMoney(wppfComputed.govtFoundation10Pct)}</p>
          </div>
        </div> : null}
      </div>
    </>
  );
}
