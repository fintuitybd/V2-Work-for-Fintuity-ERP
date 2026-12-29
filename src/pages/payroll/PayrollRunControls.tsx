import { AlertCircle, CheckCircle2, Clock, RefreshCw, Scale, Send, ShieldCheck, UserCheck } from 'lucide-react';
import { StatusStepperRibbon } from '../../components/ui/ConnectedDocumentHeader';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { safeParseBigInt } from '../../core/money';
import { CHANNEL_LABELS, type usePayroll } from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'batchDate'
  | 'canApprovePayroll'
  | 'canManagePayroll'
  | 'isPiiRedacted'
  | 'canPostPayroll'
  | 'composerTotals'
  | 'fmtMoney'
  | 'handleApprove'
  | 'handlePeriodChange'
  | 'handlePostGL'
  | 'handleSaveDraft'
  | 'includeFestivalBonus'
  | 'locale'
  | 'openDisburseDialog'
  | 'payrollRunSteps'
  | 'periodOptions'
  | 'selectedPeriodId'
  | 'selectedRun'
  | 'setBatchDate'
  | 'setIncludeFestivalBonus'
  | 'submitting'
>;

export function PayrollRunControls({
  L,
  batchDate,
  canApprovePayroll,
  canManagePayroll,
  isPiiRedacted,
  canPostPayroll,
  composerTotals,
  fmtMoney,
  handleApprove,
  handlePeriodChange,
  handlePostGL,
  handleSaveDraft,
  includeFestivalBonus,
  locale,
  openDisburseDialog,
  payrollRunSteps,
  periodOptions,
  selectedPeriodId,
  selectedRun,
  setBatchDate,
  setIncludeFestivalBonus,
  submitting,
}: Props) {
  return (
    <>
      <div className="ql-card ql-card-pad">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ql-border pb-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Accounting Period', 'হিসাবকাল')}
              </span>
              <select
                value={selectedPeriodId}
                onChange={(e) => void handlePeriodChange(e.target.value)}
                className="ql-select min-h-9 py-1.5 text-[13px]"
              >
                {periodOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                {L('Payout Date', 'প্রদানের তারিখ')}
              </span>
              <input
                type="date"
                value={batchDate}
                onChange={(e) => setBatchDate(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>

            <div className="flex items-center pb-1.5">
              <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] font-medium text-ql-ink">
                <input
                  type="checkbox"
                  checked={includeFestivalBonus}
                  onChange={(e) => setIncludeFestivalBonus(e.target.checked)}
                  className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand focus-visible:ring-2 focus-visible:ring-ql-focus"
                />
                <span>{L('Include Eid Festival Bonus (10% Basic)', 'ঈদ উৎসব ভাতা (১০% মূল বেতন) অন্তর্ভুক্ত')}</span>
              </label>
            </div>
          </div>

          {/* Status and Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {selectedRun ? (
              <>
                <span
                  className={`ql-badge ${
                    selectedRun.status === 'POSTED' || selectedRun.status === 'DISBURSED'
                      ? 'ql-badge-success'
                      : selectedRun.status === 'APPROVED'
                        ? 'ql-badge-info'
                        : 'ql-badge-warning'
                  }`}
                >
                  {selectedRun.status === 'POSTED' && <CheckCircle2 size={12} aria-hidden />}
                  {selectedRun.status === 'APPROVED' && <UserCheck size={12} aria-hidden />}
                  {selectedRun.status === 'DRAFT' && <Clock size={12} aria-hidden />}
                  {humanizeEnumLabel(selectedRun.status, locale)}
                </span>
                {selectedRun.payoutSnapshotStatus === 'FROZEN' && (
                  <span className="ql-badge ql-badge-neutral" title={selectedRun.payoutSnapshotHash ?? undefined}>
                    <ShieldCheck size={12} aria-hidden />
                    {L('Snapshot Frozen', 'স্ন্যাপশট সংরক্ষিত')}
                  </span>
                )}
                {selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN' && (
                  <span className="ql-badge ql-badge-warning">
                    <AlertCircle size={12} aria-hidden />
                    {L('Historic Snapshot Unverified', 'পূর্বের স্ন্যাপশট যাচাই প্রয়োজন')}
                  </span>
                )}
                {selectedRun.payoutSnapshotStatus === 'HISTORIC_ACKNOWLEDGED' && (
                  <span className="ql-badge ql-badge-info">
                    <CheckCircle2 size={12} aria-hidden />
                    {L('Historic Verified', 'পূর্বের স্ন্যাপশট যাচাইকৃত')}
                  </span>
                )}
              </>
            ) : (
              <span className="ql-badge ql-badge-neutral">{L('Unsaved Draft', 'অসংরক্ষিত খসড়া')}</span>
            )}

            {/* Maker-Checker Workflow Buttons */}
            {canManagePayroll && !isPiiRedacted && (
              <button
                type="button"
                disabled={submitting || selectedRun?.status === 'POSTED' || selectedRun?.status === 'DISBURSED'}
                onClick={handleSaveDraft}
                className="ql-btn ql-btn-secondary ql-btn-sm"
              >
                <RefreshCw size={13} aria-hidden className={submitting ? 'animate-spin' : ''} />
                {L('Save / Recalculate Draft', 'খসড়া সংরক্ষণ / পুনঃগণনা')}
              </button>
            )}

            {canApprovePayroll && selectedRun?.status === 'DRAFT' && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleApprove}
                className="ql-btn ql-btn-secondary ql-btn-sm"
              >
                <UserCheck size={13} aria-hidden /> {L('Approve Run', 'অনুমোদন করুন')}
              </button>
            )}

            {canPostPayroll && (selectedRun?.status === 'APPROVED' || selectedRun?.status === 'DRAFT') && (
              <button
                type="button"
                disabled={submitting || selectedRun?.status !== 'APPROVED' || !composerTotals.isBalanced}
                title={
                  selectedRun?.status !== 'APPROVED'
                    ? L(
                        'Approve the payroll run before posting to the General Ledger.',
                        'সাধারণ খতিয়ানে পোস্ট করার আগে পে-রোল রান অনুমোদন করুন।',
                      )
                    : undefined
                }
                onClick={handlePostGL}
                className="ql-btn ql-btn-accent ql-btn-sm disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Scale size={13} aria-hidden /> {L('Post Balanced GL Journal', 'সুষম খতিয়ান জার্নাল পোস্ট')}
              </button>
            )}

            {canPostPayroll && selectedRun?.status === 'POSTED' && (
              <button
                type="button"
                disabled={submitting}
                onClick={openDisburseDialog}
                className="ql-btn ql-btn-primary ql-btn-sm"
              >
                <Send size={13} aria-hidden /> {L('Mark Disbursed', 'বিতরণ সম্পন্ন চিহ্নিত')}
              </button>
            )}
          </div>
        </div>

        {/* Statutory Key Indicators & 4-Stage Cycle Progress */}
        <StatusStepperRibbon
          steps={payrollRunSteps}
          ariaLabel={L('Payroll run lifecycle', 'পে-রোল রানের ধাপ')}
          className="mt-4 border-b border-ql-border pb-4"
        />

        <div className="grid grid-cols-2 gap-3 pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <div className="ql-card p-3.5">
            <span className="text-[12px] font-medium text-ql-ink-muted">{L('Gross Payroll', 'মোট বেতন')}</span>
            <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-ink">
              {fmtMoney(composerTotals.gross)}
            </p>
          </div>
          <div className="ql-card p-3.5">
            <span className="text-[12px] font-medium text-ql-ink-muted">
              {L('Overtime (Sec 108)', 'ওভারটাইম (ধারা ১০৮)')}
            </span>
            <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-warning">
              {fmtMoney(composerTotals.ot)}
            </p>
          </div>
          <div className="ql-card p-3.5">
            <span className="text-[12px] font-medium text-ql-ink-muted">
              {L('Employee PF (10%)', 'কর্মী ভবিষ্য তহবিল (১০%)')}
            </span>
            <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-info">
              {fmtMoney(composerTotals.pfEmp)}
            </p>
          </div>
          <div className="ql-card p-3.5">
            <span className="text-[12px] font-medium text-ql-ink-muted">
              {L('Employer PF Match', 'নিয়োগকর্তার সমান অনুদান')}
            </span>
            <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-info">
              {fmtMoney(composerTotals.pfEmpr)}
            </p>
          </div>
          <div className="ql-card p-3.5">
            <span className="text-[12px] font-medium text-ql-ink-muted">
              {L('Salary TDS (Sec 86)', 'বেতন টিডিএস (ধারা ৮৬)')}
            </span>
            <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-danger">
              {fmtMoney(composerTotals.tds)}
            </p>
          </div>
          <div className="ql-card border-ql-accent/40 bg-ql-accent-soft/40 p-3.5">
            <span className="text-[12px] font-semibold text-ql-accent">{L('Net Disbursement', 'নিট প্রদেয়')}</span>
            <p className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
              {fmtMoney(composerTotals.net)}
            </p>
          </div>
        </div>

        {selectedRun && (
          <div className="mt-4 space-y-2 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3 text-[12.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-ql-ink-muted">
              <span>
                {L('Tax Rule Version', 'কর বিধি সংস্করণ')}:{' '}
                <strong className="font-semibold text-ql-ink">
                  {selectedRun.taxRuleVersion ?? 'bd-ita-2023-fa-2024'}
                </strong>
                {' · '}
                {L('Proration', 'আনুপাতিক হিসাব')}:{' '}
                <strong className="font-semibold text-ql-ink">{L('Calendar Days', 'পঞ্জিকা দিন')}</strong>
              </span>
              <span className="ql-num">
                {L('Settled', 'পরিশোধিত')}:{' '}
                <strong className="font-semibold text-ql-ink">
                  {fmtMoney(safeParseBigInt(selectedRun.settledPoisha))}
                </strong>
                {' · '}
                {L('Remaining', 'বাকি')}:{' '}
                <strong className="font-semibold text-ql-accent">
                  {fmtMoney(
                    selectedRun.remainingPayablePoisha !== undefined
                      ? safeParseBigInt(selectedRun.remainingPayablePoisha)
                      : composerTotals.net,
                  )}
                </strong>
              </span>
            </div>
            {selectedRun.disbursements && selectedRun.disbursements.length > 0 && (
              <div className="border-t border-ql-border pt-2">
                <p className="mb-1.5 text-[12px] font-semibold text-ql-ink">
                  {L('Channel Settlement Ledger', 'মাধ্যমভিত্তিক বেতন পরিশোধ বিবরণী')}
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {selectedRun.disbursements.map((disb) => (
                    <div
                      key={disb.id}
                      className="flex items-center justify-between gap-2 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 py-1.5 text-[12px]"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-ql-ink">
                          {CHANNEL_LABELS[disb.paymentChannel]
                            ? L(CHANNEL_LABELS[disb.paymentChannel].en, CHANNEL_LABELS[disb.paymentChannel].bn)
                            : disb.paymentChannel}
                        </span>{' '}
                        <span className="text-ql-ink-muted">
                          · {disb.bankAccountName ?? disb.bankAccountId.slice(0, 8)} ·{' '}
                          <span className="ql-num">{disb.settlementDate}</span>
                          {disb.evidenceReference ? ` · ${disb.evidenceReference}` : ''}
                        </span>
                      </div>
                      <span className="ql-num shrink-0 font-semibold text-ql-ink">
                        {fmtMoney(safeParseBigInt(disb.amountPoisha))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
