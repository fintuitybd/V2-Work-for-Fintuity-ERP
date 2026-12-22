import { Send } from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { safeParseBigInt } from '../../core/money';
import { type PaymentChannel } from '../../payroll/api';
import { accountMatchesChannel, CHANNEL_LABELS, type usePayroll } from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'activeBankAccounts'
  | 'channelDatesMap'
  | 'channelFundingMap'
  | 'channelRefsMap'
  | 'channelSelectedMap'
  | 'composerTotals'
  | 'disburseDialogOpen'
  | 'disburseEvidenceRef'
  | 'disburseSettlementDate'
  | 'fmtMoney'
  | 'handleDisburse'
  | 'selectedBankAccountId'
  | 'selectedRun'
  | 'setChannelDatesMap'
  | 'setChannelFundingMap'
  | 'setChannelRefsMap'
  | 'setChannelSelectedMap'
  | 'setDisburseDialogOpen'
  | 'setDisburseEvidenceRef'
  | 'setDisburseSettlementDate'
  | 'setSelectedBankAccountId'
  | 'submitting'
>;

export function PayrollSettlementDialog({
  L,
  activeBankAccounts,
  channelDatesMap,
  channelFundingMap,
  channelRefsMap,
  channelSelectedMap,
  composerTotals,
  disburseDialogOpen,
  disburseEvidenceRef,
  disburseSettlementDate,
  fmtMoney,
  handleDisburse,
  selectedBankAccountId,
  selectedRun,
  setChannelDatesMap,
  setChannelFundingMap,
  setChannelRefsMap,
  setChannelSelectedMap,
  setDisburseDialogOpen,
  setDisburseEvidenceRef,
  setDisburseSettlementDate,
  setSelectedBankAccountId,
  submitting,
}: Props) {
  return (
    <>
      <Dialog
        open={disburseDialogOpen}
        onClose={() => setDisburseDialogOpen(false)}
        size="md"
        title={L('Confirm Payroll Disbursement', 'বেতন বিতরণ নিশ্চিত করুন')}
        description={L(
          'Records actual-date payroll settlement against channel-matched Bank, bKash, Nagad, or Cash accounts.',
          'ব্যাংক, বিকাশ, নগদ বা নগদ অর্থ হিসাবের বিপরীতে প্রকৃত তারিখে বেতন পরিশোধ নথিভুক্ত করবে।',
        )}
        footer={(() => {
          const settledSet = new Set((selectedRun?.disbursements ?? []).map((d) => d.paymentChannel));
          const pendingChannels = Array.from(
            new Set(
              (selectedRun?.lines ?? [])
                .filter((line) => {
                  const net = line.netPayPoisha !== undefined ? safeParseBigInt(line.netPayPoisha) : 1n;
                  return net > 0n && !settledSet.has(line.paymentChannel);
                })
                .map((line) => line.paymentChannel),
            ),
          );
          const selectedChannels = pendingChannels.filter((ch) => channelSelectedMap[ch] !== false);
          const remainingNet = selectedRun?.remainingPayablePoisha
            ? safeParseBigInt(selectedRun.remainingPayablePoisha)
            : selectedRun
              ? safeParseBigInt(selectedRun.netPayablePoisha)
              : composerTotals.net;
          const noChannelPicked = remainingNet > 0n && pendingChannels.length > 0 && selectedChannels.length === 0;
          const missingAccount =
            remainingNet > 0n &&
            (pendingChannels.length > 0
              ? selectedChannels.some(
                  (ch) => !activeBankAccounts.some((acc) => acc.id === (channelFundingMap[ch] || '')),
                )
              : !selectedBankAccountId);
          const badDate =
            pendingChannels.length > 0
              ? selectedChannels.some((ch) => {
                  const d = channelDatesMap[ch] || disburseSettlementDate;
                  return !d || (selectedRun?.batchDate ? d < selectedRun.batchDate : false);
                })
              : !disburseSettlementDate ||
                Boolean(selectedRun?.batchDate && disburseSettlementDate < selectedRun.batchDate);
          return (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisburseDialogOpen(false)}
                disabled={submitting}
                className="ql-btn ql-btn-secondary ql-btn-sm"
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                onClick={() => void handleDisburse()}
                disabled={submitting || badDate || missingAccount || noChannelPicked}
                className="ql-btn ql-btn-primary ql-btn-sm disabled:cursor-not-allowed disabled:opacity-45"
                data-testid="confirm-disburse-btn"
              >
                <Send size={13} aria-hidden />
                {submitting
                  ? L('Disbursing…', 'বিতরণ হচ্ছে…')
                  : pendingChannels.length > 0 && selectedChannels.length < pendingChannels.length
                    ? L('Record Partial Settlement', 'আংশিক পরিশোধ নথিভুক্ত করুন')
                    : L('Confirm & Mark Disbursed', 'বিতরণ নিশ্চিত করুন')}
              </button>
            </div>
          );
        })()}
      >
        {(() => {
          const settledList = selectedRun?.disbursements ?? [];
          const settledSet = new Set(settledList.map((d) => d.paymentChannel));
          const channelBuckets = new Map<PaymentChannel, bigint>();
          for (const line of selectedRun?.lines ?? []) {
            const net = line.netPayPoisha !== undefined ? safeParseBigInt(line.netPayPoisha) : 0n;
            const visible = line.netPayPoisha === undefined || net > 0n;
            if (visible && !settledSet.has(line.paymentChannel)) {
              channelBuckets.set(line.paymentChannel, (channelBuckets.get(line.paymentChannel) ?? 0n) + net);
            }
          }
          const pendingChannels = Array.from(channelBuckets.entries());
          const remainingNet = selectedRun?.remainingPayablePoisha
            ? safeParseBigInt(selectedRun.remainingPayablePoisha)
            : selectedRun
              ? safeParseBigInt(selectedRun.netPayablePoisha)
              : composerTotals.net;

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3 text-[13px]">
                <div>
                  <span className="block text-[12px] font-medium text-ql-ink-muted">
                    {L('Payroll Period', 'হিসাবকাল')}
                  </span>
                  <span className="ql-num font-semibold text-ql-ink">
                    {selectedRun?.periodCode ?? selectedRun?.batchDate ?? '—'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[12px] font-medium text-ql-ink-muted">
                    {L('Remaining Net Payable', 'বাকি নিট প্রদেয়')}
                  </span>
                  <span className="ql-num font-bold text-ql-accent">{fmtMoney(remainingNet)}</span>
                </div>
              </div>

              {pendingChannels.length === 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Actual Settlement Date', 'প্রকৃত পরিশোধের তারিখ')} *
                    </span>
                    <input
                      type="date"
                      required
                      min={selectedRun?.batchDate}
                      value={disburseSettlementDate}
                      onChange={(e) => setDisburseSettlementDate(e.target.value)}
                      className="ql-input min-h-9 w-full py-1.5 text-[13px]"
                      data-testid="disburse-settlement-date-input"
                    />
                    {selectedRun?.batchDate &&
                      disburseSettlementDate &&
                      disburseSettlementDate < selectedRun.batchDate && (
                        <span className="mt-1 block text-[12px] text-ql-danger">
                          {L(
                            `Settlement date cannot precede payroll accrual date (${selectedRun.batchDate}).`,
                            `পরিশোধের তারিখ বকেয়া হিসাবের তারিখ (${selectedRun.batchDate})-এর আগে হতে পারবে না।`,
                          )}
                        </span>
                      )}
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Bank / Wallet Reference', 'ব্যাংক / ওয়ালেট রেফারেন্স')}
                    </span>
                    <input
                      type="text"
                      value={disburseEvidenceRef}
                      onChange={(e) => setDisburseEvidenceRef(e.target.value)}
                      placeholder={L('e.g. BEFTN-BATCH-001', 'যেমন: BEFTN-BATCH-001')}
                      className="ql-input ql-num min-h-9 w-full py-1.5 text-[13px]"
                    />
                  </label>
                </div>
              )}

              {settledList.length > 0 && (
                <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3 text-[12.5px]">
                  <p className="mb-1.5 font-semibold text-ql-ink">
                    {L('Previously Settled Channels', 'পূর্বে পরিশোধিত মাধ্যমসমূহ')}
                  </p>
                  <div className="space-y-1">
                    {settledList.map((item) => (
                      <div key={item.id} className="flex items-center justify-between text-ql-ink-muted">
                        <span>
                          {CHANNEL_LABELS[item.paymentChannel]
                            ? L(CHANNEL_LABELS[item.paymentChannel].en, CHANNEL_LABELS[item.paymentChannel].bn)
                            : item.paymentChannel}{' '}
                          · {item.settlementDate}
                        </span>
                        <span className="ql-num font-medium text-ql-ink">
                          {fmtMoney(safeParseBigInt(item.amountPoisha))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {remainingNet > 0n && pendingChannels.length > 0 ? (
                <div className="space-y-3">
                  {pendingChannels.map(([channel, channelAmount], idx) => {
                    const compatibleAccounts = activeBankAccounts.filter((acc) => accountMatchesChannel(acc, channel));
                    const isIncluded = channelSelectedMap[channel] !== false;
                    const chosenId = channelFundingMap[channel] ?? '';
                    const channelDate = channelDatesMap[channel] ?? disburseSettlementDate;
                    const channelRef = channelRefsMap[channel] ?? '';
                    const channelLabel = L(CHANNEL_LABELS[channel].en, CHANNEL_LABELS[channel].bn);
                    const dateBeforeAccrual = Boolean(
                      selectedRun?.batchDate && channelDate && channelDate < selectedRun.batchDate,
                    );
                    return (
                      <div
                        key={channel}
                        className="space-y-2.5 rounded-ql-control border border-ql-border bg-ql-surface p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-[12.5px]">
                          <label className="flex cursor-pointer items-center gap-2 font-semibold text-ql-ink">
                            <input
                              type="checkbox"
                              checked={isIncluded}
                              onChange={(e) =>
                                setChannelSelectedMap((prev) => ({
                                  ...prev,
                                  [channel]: e.target.checked,
                                }))
                              }
                              className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand focus-visible:ring-2 focus-visible:ring-ql-focus"
                            />
                            <span>
                              {channelLabel} {L('Settlement', 'পরিশোধ')}
                            </span>
                          </label>
                          {channelAmount > 0n && (
                            <span className="ql-num font-semibold text-ql-ink">{fmtMoney(channelAmount)}</span>
                          )}
                        </div>
                        {isIncluded && (
                          <div className="space-y-2.5 pt-0.5">
                            {compatibleAccounts.length > 0 ? (
                              <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ql-ink-muted">
                                  {L('Funding Account', 'পরিশোধ হিসাব')} *
                                </span>
                                <select
                                  value={chosenId}
                                  onChange={(e) =>
                                    setChannelFundingMap((prev) => ({
                                      ...prev,
                                      [channel]: e.target.value,
                                    }))
                                  }
                                  className="ql-select min-h-9 w-full py-1.5 text-[13px]"
                                  data-testid={
                                    idx === 0
                                      ? 'disburse-bank-account-select'
                                      : `disburse-bank-account-select-${channel.toLowerCase()}`
                                  }
                                >
                                  {compatibleAccounts.map((acc) => (
                                    <option key={acc.id} value={acc.id}>
                                      {acc.name} ({acc.glAccountCode}){acc.maskedNumber ? ` · ${acc.maskedNumber}` : ''}
                                      {acc.isPrincipal ? ` · ${L('Principal', 'প্রধান')}` : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <div className="rounded-ql-control border border-ql-danger/35 bg-ql-danger-soft px-3 py-2 text-[12.5px] text-ql-ink">
                                {L(
                                  `No active ${channelLabel} funding account is configured. Add one under Banking & MFS before settling this channel.`,
                                  `এই মাধ্যমের (${channelLabel}) জন্য কোনো সক্রিয় হিসাব নির্ধারিত নেই। পরিশোধের আগে ব্যাংকিং ও এমএফএস সেটআপে একটি হিসাব যোগ করুন।`,
                                )}
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ql-ink-muted">
                                  {L('Settlement Date', 'পরিশোধের তারিখ')} *
                                </span>
                                <input
                                  type="date"
                                  required
                                  min={selectedRun?.batchDate}
                                  value={channelDate}
                                  onChange={(e) =>
                                    setChannelDatesMap((prev) => ({
                                      ...prev,
                                      [channel]: e.target.value,
                                    }))
                                  }
                                  className="ql-input min-h-9 w-full py-1.5 text-[13px]"
                                  data-testid={
                                    idx === 0
                                      ? 'disburse-settlement-date-input'
                                      : `disburse-settlement-date-input-${channel.toLowerCase()}`
                                  }
                                />
                                {dateBeforeAccrual && (
                                  <span className="mt-1 block text-[12px] text-ql-danger">
                                    {L(
                                      `Cannot precede accrual date (${selectedRun?.batchDate}).`,
                                      `বকেয়া তারিখ (${selectedRun?.batchDate})-এর আগে হতে পারবে না।`,
                                    )}
                                  </span>
                                )}
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ql-ink-muted">
                                  {L('Payment Reference', 'পরিশোধ রেফারেন্স')}
                                </span>
                                <input
                                  type="text"
                                  value={channelRef}
                                  onChange={(e) =>
                                    setChannelRefsMap((prev) => ({
                                      ...prev,
                                      [channel]: e.target.value,
                                    }))
                                  }
                                  placeholder={L('e.g. BEFTN-BATCH-001', 'যেমন: BEFTN-BATCH-001')}
                                  className="ql-input ql-num min-h-9 w-full py-1.5 text-[13px]"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : remainingNet > 0n ? (
                activeBankAccounts.length > 0 ? (
                  <label className="block">
                    <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Funding Bank / MFS Account', 'পরিশোধ ব্যাংক / এমএফএস হিসাব')}
                    </span>
                    <select
                      value={selectedBankAccountId}
                      onChange={(e) => setSelectedBankAccountId(e.target.value)}
                      className="ql-select min-h-9 w-full py-1.5 text-[13px]"
                      data-testid="disburse-bank-account-select"
                    >
                      {activeBankAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.glAccountCode}){acc.maskedNumber ? ` · ${acc.maskedNumber}` : ''}
                          {acc.isPrincipal ? ` · ${L('Principal', 'প্রধান')}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="rounded-ql-control border border-ql-danger/35 bg-ql-danger-soft px-3 py-2 text-[12.5px] text-ql-ink">
                    {L(
                      'No active Bank, MFS wallet, or Cash account is configured. Add one in Company Setup before recording payroll disbursement.',
                      'কোনো সক্রিয় ব্যাংক, এমএফএস ওয়ালেট বা নগদ হিসাব নেই। বেতন পরিশোধ নথিভুক্ত করার আগে কোম্পানি সেটআপে হিসাব যুক্ত করুন।',
                    )}
                  </div>
                )
              ) : null}
            </div>
          );
        })()}
      </Dialog>
    </>
  );
}
