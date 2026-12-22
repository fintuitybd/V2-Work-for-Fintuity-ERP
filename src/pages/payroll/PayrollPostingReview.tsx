import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Scale,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { type usePayroll } from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'canApprovePayroll'
  | 'canExportBankFiles'
  | 'composerTotals'
  | 'fmtMoney'
  | 'handleAcknowledgeHistoric'
  | 'handleDownloadBeftn128'
  | 'handleDownloadBeftnCsv'
  | 'handleDownloadMfsCsv'
  | 'historicAckNote'
  | 'selectedRun'
  | 'setHistoricAckNote'
  | 'submitting'
>;

export function PayrollPostingReview({
  L,
  canApprovePayroll,
  canExportBankFiles,
  composerTotals,
  fmtMoney,
  handleAcknowledgeHistoric,
  handleDownloadBeftn128,
  handleDownloadBeftnCsv,
  handleDownloadMfsCsv,
  historicAckNote,
  selectedRun,
  setHistoricAckNote,
  submitting,
}: Props) {
  return (
    <>
      <div className="ql-card ql-card-pad grid grid-cols-1 gap-4 md:grid-cols-3">
        <div>
          <h3 className="text-[13px] font-semibold text-ql-ink">
            {L('bKash, Nagad & Bank Batches', 'বিকাশ, নগদ ও ব্যাংক ব্যাচ')}
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Staff with bank details are packaged for Bangladesh Bank BEFTN clearing, while mobile-wallet staff export straight into bKash and Nagad bulk disbursement sheets.',
              'ব্যাংক হিসাবধারী কর্মীদের জন্য বাংলাদেশ ব্যাংক বিইএফটিএন ফাইল এবং মোবাইল ওয়ালেটধারীদের জন্য বিকাশ ও নগদ বাল্ক পে-আউট শিট তৈরি হয়।',
            )}
          </p>
        </div>
        <div>
          <h3 className="text-[13px] font-semibold text-ql-ink">
            {L('Section 86 TDS & Section 264 PF', 'ধারা ৮৬ টিডিএস ও ধারা ২৬৪ পিএফ')}
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Section 86 TDS annualises recurring monthly pay (Basic + allowances) by 12x and adds marginal incremental tax on one-off overtime and festival bonus—never 12x annualising overtime. Withheld TDS posts to Salary TDS Payable (2141 · Challan 1/1141/0010/0112) alongside PF matching.',
              'ধারা ৮৬ টিডিএস নিয়মিত মাসিক বেতন-ভাতা ১২ গুণ বার্ষিকীকরণ করে এবং এককালীন ওভারটাইম ও উৎসব বোনাসের উপর কেবল প্রান্তিক অতিরিক্ত কর যোগ করে (ওভারটাইম কখনোই ১২ গুণ করা হয় না)। কর্তিত কর টিডিএস প্রদেয় (২১৪১ · চালান ১/১১৪১/০০১০/০১১২)-এ পোস্ট হয়।',
            )}
          </p>
        </div>
        <div>
          <h3 className="text-[13px] font-semibold text-ql-ink">
            {L('WPPF 5% (80 : 10 : 10 Split)', 'ডব্লিউপিপিএফ ৫% (৮০ : ১০ : ১০ বিভাজন)')}
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Under Section 234 of the Bangladesh Labour Act, 5% of pre-tax net profit splits cleanly into 80% Participatory Fund, 10% Employee Welfare, and 10% Govt Foundation.',
              'বাংলাদেশ শ্রম আইনের ধারা ২৩৪ অনুযায়ী করপূর্ব নিট মুনাফার ৫% স্বয়ংক্রিয়ভাবে ৮০% অংশগ্রহণ, ১০% কল্যাণ ও ১০% সরকারি ফাউন্ডেশনে বিভক্ত হয়।',
            )}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Live GL Journal Waterfall Card */}
        <div className="ql-card ql-card-pad">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-3">
            <div className="flex items-center gap-2">
              <Scale size={16} aria-hidden className="text-ql-ink-muted" />
              <h3 className="text-[14px] font-semibold text-ql-ink">
                {L('Balanced General Ledger Preview', 'সুষম সাধারণ খতিয়ান জার্নাল প্রিভিউ')}
              </h3>
            </div>
            {composerTotals.isBalanced ? (
              <span className="ql-badge ql-badge-success">
                <CheckCircle2 size={12} aria-hidden /> {L('Balanced Down to Poisha', 'পয়সা পর্যন্ত সুষম')}
              </span>
            ) : (
              <span className="ql-badge ql-badge-danger">
                <AlertCircle size={12} aria-hidden /> {L('Unbalanced Legs', 'জার্নাল অসামঞ্জস্য')}
              </span>
            )}
          </div>

          <div className="mt-4 space-y-2 text-[13px]">
            {/* Debits */}
            <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2 text-ql-ink">
              <span>
                <strong className="ql-num">DR 5205</strong> {L('Salaries & Wages Expense', 'বেতন ও মজুরি ব্যয়')}
              </span>
              <span className="ql-num font-semibold">{fmtMoney(composerTotals.standardSalary)}</span>
            </div>
            {composerTotals.ot > 0n && (
              <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-warning/25 bg-ql-warning-soft px-3 py-2 text-ql-ink">
                <span>
                  <strong className="ql-num">DR 5205</strong>{' '}
                  {L('Overtime Allowance (Sec 108)', 'ওভারটাইম ভাতা (ধারা ১০৮)')}
                </span>
                <span className="ql-num font-semibold">{fmtMoney(composerTotals.ot)}</span>
              </div>
            )}
            {composerTotals.bonus > 0n && (
              <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-brand/25 bg-ql-brand-soft px-3 py-2 text-ql-ink">
                <span>
                  <strong className="ql-num">DR 5205</strong> {L('Festival Bonus Expense', 'উৎসব ভাতা ব্যয়')}
                </span>
                <span className="ql-num font-semibold">{fmtMoney(composerTotals.bonus)}</span>
              </div>
            )}
            {composerTotals.pfEmpr > 0n && (
              <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-info/25 bg-ql-info-soft px-3 py-2 text-ql-ink">
                <span>
                  <strong className="ql-num">DR 5205</strong>{' '}
                  {L('Employer PF Contribution (Sec 264)', 'নিয়োগকর্তার পিএফ অনুদান (ধারা ২৬৪)')}
                </span>
                <span className="ql-num font-semibold">{fmtMoney(composerTotals.pfEmpr)}</span>
              </div>
            )}

            {/* Credits */}
            <div className="border-t border-ql-border pt-2" />

            {composerTotals.tds > 0n && (
              <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-danger/25 bg-ql-danger-soft px-3 py-2 text-ql-ink">
                <span>
                  <strong className="ql-num">CR 2141</strong>{' '}
                  {L('Salary TDS Payable (Code 1/1141/0010/0112)', 'বেতন টিডিএস প্রদেয় (কোড ১/১১৪১/০০১০/০১১২)')}
                </span>
                <span className="ql-num font-semibold">{fmtMoney(composerTotals.tds)}</span>
              </div>
            )}
            {composerTotals.pfEmp + composerTotals.pfEmpr > 0n && (
              <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-info/25 bg-ql-info-soft px-3 py-2 text-ql-ink">
                <span>
                  <strong className="ql-num">CR 2142</strong>{' '}
                  {L('Provident Fund Payable (10% + 10%)', 'ভবিষ্য তহবিল প্রদেয় (১০% + ১০%)')}
                </span>
                <span className="ql-num font-semibold">{fmtMoney(composerTotals.pfEmp + composerTotals.pfEmpr)}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-success/25 bg-ql-success-soft px-3 py-2 text-ql-ink">
              <span>
                <strong className="ql-num">CR 2170</strong> {L('Net Salaries Payable', 'নিট বেতন প্রদেয়')}
              </span>
              <span className="ql-num font-semibold">{fmtMoney(composerTotals.net)}</span>
            </div>

            {/* Proof Sums */}
            <div className="mt-3 flex items-center justify-between gap-3 border-t-2 border-ql-border pt-2.5 font-bold text-ql-ink">
              <span>{L('Total Debits == Credits Proof', 'মোট ডেবিট == ক্রেডিট প্রমাণ')}</span>
              <span className="ql-num">
                {fmtMoney(composerTotals.totalDebits)} == {fmtMoney(composerTotals.totalCredits)}
              </span>
            </div>
          </div>
        </div>

        {/* 1-Click Payout Downloads Card */}
        <div className="ql-card ql-card-pad">
          <div className="flex items-center justify-between border-b border-ql-border pb-3">
            <div className="flex items-center gap-2">
              <Download size={16} aria-hidden className="text-ql-ink-muted" />
              <h3 className="text-[14px] font-semibold text-ql-ink">
                {L('1-Click Statutory Payout Exports', '১-ক্লিকে সংবিধিবদ্ধ পে-আউট ফাইল')}
              </h3>
            </div>
            <span className="ql-num text-[12px] text-ql-ink-muted">
              {selectedRun ? `${selectedRun.periodCode ?? selectedRun.batchDate}` : L('Draft', 'খসড়া')}
            </span>
          </div>

          <p className="mt-2.5 text-[13px] text-ql-ink-muted">
            {L(
              'Download ready-to-upload Bangladesh Bank BEFTN clearing files and bKash/Nagad bulk salary disbursement sheets.',
              'বাংলাদেশ ব্যাংক বিইএফটিএন ক্লিয়ারিং ফাইল এবং বিকাশ/নগদ বাল্ক স্যালারি বিতরণ শিট সরাসরি ডাউনলোড করুন।',
            )}
          </p>

          <div className="mt-4 space-y-3">
            {!canExportBankFiles && (
              <p className="text-[12px] font-medium text-ql-ink-muted">
                {L(
                  'Bank clearing and MFS payout exports are restricted to Payroll Operators, Controllers, Admins, and Owners.',
                  'ব্যাংক ক্লিয়ারিং ও এমএফএস পে-আউট ফাইল রপ্তানি শুধুমাত্র পে-রোল অপারেটর, নিয়ন্ত্রক, প্রশাসক ও মালিকদের জন্য অনুমোদিত।',
                )}
              </p>
            )}
            {selectedRun?.payoutSnapshotStatus === 'HISTORIC_UNKNOWN' && (
              <div className="space-y-2 rounded-ql-control border border-ql-warning/40 bg-ql-warning-soft p-3 text-[12.5px] text-ql-ink">
                <p className="font-semibold">
                  {L(
                    'Historic payout instructions unverified — exports paused',
                    'পূর্বের পে-আউট তথ্য অযাচাইকৃত — ফাইল রপ্তানি স্থগিত',
                  )}
                </p>
                <p className="text-[12px] text-ql-ink-muted">
                  {L(
                    'This run was approved prior to immutable payout snapshots. Confirm beneficiary details and record a verification note to unlock export.',
                    'এই রানটি অপরিবর্তনীয় পে-আউট স্ন্যাপশট চালুর আগে অনুমোদিত হয়েছিল। ফাইল রপ্তানি আনলক করতে প্রাপকের তথ্য যাচাই করে নোট দিন।',
                  )}
                </p>
                {canApprovePayroll && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={historicAckNote}
                      onChange={(e) => setHistoricAckNote(e.target.value)}
                      placeholder={L('Verification note (min 5 chars)', 'যাচাই নোট (কমপক্ষে ৫ অক্ষর)')}
                      className="ql-input min-h-8 flex-1 py-1 text-[12.5px]"
                    />
                    <button
                      type="button"
                      disabled={submitting || historicAckNote.trim().length < 5}
                      onClick={() => void handleAcknowledgeHistoric()}
                      className="ql-btn ql-btn-primary ql-btn-sm shrink-0"
                    >
                      <ShieldCheck size={13} aria-hidden />
                      {L('Verify & Unlock', 'যাচাই ও আনলক')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {/* BEFTN 128-column */}
            <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
              <div>
                <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                  <FileText size={14} aria-hidden className="text-ql-info" />{' '}
                  {L('Bangladesh Bank BEFTN 128-Column Text File', 'বাংলাদেশ ব্যাংক BEFTN ১২৮-কলাম টেক্সট ফাইল')}
                </h4>
                <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                  {L(
                    'Standard fixed-width BEFTN layout ready for corporate internet banking upload.',
                    'কর্পোরেট অনলাইন ব্যাংকিংয়ে সরাসরি আপলোডের জন্য স্ট্যান্ডার্ড BEFTN ফরম্যাট।',
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !selectedRun || !canExportBankFiles || selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                }
                onClick={handleDownloadBeftn128}
                className="ql-btn ql-btn-primary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={13} aria-hidden /> .txt
              </button>
            </div>

            {/* BEFTN CSV */}
            <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
              <div>
                <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                  <FileSpreadsheet size={14} aria-hidden className="text-ql-success" />{' '}
                  {L('BEFTN Salary Payout CSV', 'BEFTN বেতন বিতরণ CSV')}
                </h4>
                <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                  {L(
                    'Bank routing numbers, employee accounts, net BDT salaries, and batch payment references.',
                    'ব্যাংক রাউটিং কোড, কর্মীর হিসাব নম্বর, নিট বেতন (টাকা) ও ব্যাচ রেফারেন্সসহ।',
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !selectedRun || !canExportBankFiles || selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                }
                onClick={handleDownloadBeftnCsv}
                className="ql-btn ql-btn-primary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={13} aria-hidden /> .csv
              </button>
            </div>

            {/* bKash MFS */}
            <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
              <div>
                <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                  <Smartphone size={14} aria-hidden className="text-ql-danger" />{' '}
                  {L('bKash Bulk Payroll Disbursement Sheet', 'বিকাশ বাল্ক বেতন বিতরণ শিট')}
                </h4>
                <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                  {L(
                    'Corporate bKash wallet numbers, net salary amounts, and payroll disbursement references.',
                    'কর্পোরেট বিকাশ ওয়ালেট নম্বর, নিট বেতন ও পে-রোল রেফারেন্সসহ।',
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !selectedRun || !canExportBankFiles || selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                }
                onClick={() => handleDownloadMfsCsv('BKASH')}
                className="ql-btn ql-btn-secondary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={13} aria-hidden /> {L('bKash', 'বিকাশ')}
              </button>
            </div>

            {/* Nagad MFS */}
            <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
              <div>
                <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                  <Smartphone size={14} aria-hidden className="text-ql-warning" />{' '}
                  {L('Nagad Corporate Disbursement Sheet', 'নগদ কর্পোরেট বিতরণ শিট')}
                </h4>
                <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                  {L(
                    'Nagad wallet batch payout sheet for staff receiving salaries on mobile money.',
                    'মোবাইল ওয়ালেটে বেতন গ্রহণকারী কর্মীদের জন্য নগদ ব্যাচ পে-আউট শিট।',
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !selectedRun || !canExportBankFiles || selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                }
                onClick={() => handleDownloadMfsCsv('NAGAD')}
                className="ql-btn ql-btn-secondary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={13} aria-hidden /> {L('Nagad', 'নগদ')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
