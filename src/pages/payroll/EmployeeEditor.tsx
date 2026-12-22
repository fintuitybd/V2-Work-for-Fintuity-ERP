import { Dialog } from '../../components/ui/Dialog';
import { safeParseBigInt } from '../../core/money';
import { type PaymentChannel, type WorkerClassification } from '../../payroll/api';
import { poishaToBdtInput, safePercentToBps, WORKER_CLASS_LABELS, type usePayroll } from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'editingEmployee'
  | 'empFormAccountNo'
  | 'empFormBankName'
  | 'empFormBasic'
  | 'empFormChannel'
  | 'empFormClass'
  | 'empFormCode'
  | 'empFormConveyance'
  | 'empFormHra'
  | 'empFormJoiningDate'
  | 'empFormMedical'
  | 'empFormMfsNo'
  | 'empFormNameBn'
  | 'empFormNameEn'
  | 'empFormNid'
  | 'empFormPfEnrolled'
  | 'empFormPfRateBps'
  | 'empFormRoutingNo'
  | 'empFormSeparationDate'
  | 'empFormTin'
  | 'employeeModalOpen'
  | 'handleSaveEmployee'
  | 'setEmpFormAccountNo'
  | 'setEmpFormBankName'
  | 'setEmpFormBasic'
  | 'setEmpFormChannel'
  | 'setEmpFormClass'
  | 'setEmpFormCode'
  | 'setEmpFormConveyance'
  | 'setEmpFormHra'
  | 'setEmpFormJoiningDate'
  | 'setEmpFormMedical'
  | 'setEmpFormMfsNo'
  | 'setEmpFormNameBn'
  | 'setEmpFormNameEn'
  | 'setEmpFormNid'
  | 'setEmpFormPfEnrolled'
  | 'setEmpFormPfRateBps'
  | 'setEmpFormRoutingNo'
  | 'setEmpFormSeparationDate'
  | 'setEmpFormTin'
  | 'setEmployeeModalOpen'
  | 'submitting'
>;

export function EmployeeEditor({
  L,
  editingEmployee,
  empFormAccountNo,
  empFormBankName,
  empFormBasic,
  empFormChannel,
  empFormClass,
  empFormCode,
  empFormConveyance,
  empFormHra,
  empFormJoiningDate,
  empFormMedical,
  empFormMfsNo,
  empFormNameBn,
  empFormNameEn,
  empFormNid,
  empFormPfEnrolled,
  empFormPfRateBps,
  empFormRoutingNo,
  empFormSeparationDate,
  empFormTin,
  employeeModalOpen,
  handleSaveEmployee,
  setEmpFormAccountNo,
  setEmpFormBankName,
  setEmpFormBasic,
  setEmpFormChannel,
  setEmpFormClass,
  setEmpFormCode,
  setEmpFormConveyance,
  setEmpFormHra,
  setEmpFormJoiningDate,
  setEmpFormMedical,
  setEmpFormMfsNo,
  setEmpFormNameBn,
  setEmpFormNameEn,
  setEmpFormNid,
  setEmpFormPfEnrolled,
  setEmpFormPfRateBps,
  setEmpFormRoutingNo,
  setEmpFormSeparationDate,
  setEmpFormTin,
  setEmployeeModalOpen,
  submitting,
}: Props) {
  return (
    <>
      <Dialog
        open={employeeModalOpen}
        onClose={() => setEmployeeModalOpen(false)}
        size="lg"
        title={
          editingEmployee
            ? L('Edit Employee Profile', 'কর্মী তথ্য সম্পাদন')
            : L('Add New Employee', 'নতুন কর্মী নিবন্ধন')
        }
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="ql-label">{L('Employee Code', 'কর্মী কোড')} *</span>
              <input
                type="text"
                required
                value={empFormCode}
                onChange={(e) => setEmpFormCode(e.target.value.toUpperCase())}
                className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Worker Classification', 'শ্রমিক শ্রেণিবিন্যাস')} *</span>
              <select
                value={empFormClass}
                onChange={(e) => setEmpFormClass(e.target.value as WorkerClassification)}
                className="ql-select min-h-9 py-1.5 text-[13px]"
              >
                {Object.entries(WORKER_CLASS_LABELS).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val.en} ({val.bn})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="ql-label">{L('Name (English)', 'নাম (ইংরেজি)')} *</span>
              <input
                type="text"
                required
                value={empFormNameEn}
                onChange={(e) => setEmpFormNameEn(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Name (Bengali)', 'নাম (বাংলা)')}</span>
              <input
                type="text"
                value={empFormNameBn}
                onChange={(e) => setEmpFormNameBn(e.target.value)}
                className="ql-input min-h-9 py-1.5 font-ql-bangla text-[13px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="ql-label">{L('National ID (NID)', 'এনআইডি')}</span>
              <input
                type="text"
                value={empFormNid}
                onChange={(e) => setEmpFormNid(e.target.value)}
                className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('12-Digit e-TIN', '১২ সংখ্যার ই-টিআইএন')}</span>
              <input
                type="text"
                value={empFormTin}
                onChange={(e) => setEmpFormTin(e.target.value)}
                placeholder="123456789012"
                className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Joining Date', 'যোগদানের তারিখ')} *</span>
              <input
                type="date"
                required
                value={empFormJoiningDate}
                onChange={(e) => setEmpFormJoiningDate(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Separation Date', 'অব্যাহতির তারিখ')}</span>
              <input
                type="date"
                min={empFormJoiningDate || undefined}
                value={empFormSeparationDate}
                onChange={(e) => setEmpFormSeparationDate(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>
          </div>

          {/* Salary Breakdown */}
          <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5">
            <h4 className="mb-2.5 text-[13px] font-semibold text-ql-ink">
              {L('Monthly Compensation Structure (BDT)', 'মাসিক বেতন কাঠামো (টাকা)')}
            </h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Basic', 'মূল')} *</span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormBasic}
                  onChange={(e) => setEmpFormBasic(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('HRA (50% max)', 'বাড়ি ভাড়া')} *
                </span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormHra}
                  onChange={(e) => setEmpFormHra(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Medical', 'চিকিৎসা')} *
                </span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormMedical}
                  onChange={(e) => setEmpFormMedical(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Conveyance', 'যাতায়াত')} *
                </span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormConveyance}
                  onChange={(e) => setEmpFormConveyance(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ql-ink">
                <input
                  type="checkbox"
                  checked={empFormPfEnrolled}
                  onChange={(e) => setEmpFormPfEnrolled(e.target.checked)}
                  className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand focus-visible:ring-2 focus-visible:ring-ql-focus"
                />
                <span>{L('Enrolled in Recognised Provident Fund (Sec 264)', 'ভবিষ্য তহবিল অংশগ্রহণ (ধারা ২৬৪)')}</span>
              </label>
              {empFormPfEnrolled && (
                <label className="flex items-center gap-1.5 text-[12px] font-medium text-ql-ink-muted">
                  <span>{L('Rate:', 'হার:')}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={poishaToBdtInput(safeParseBigInt(empFormPfRateBps))}
                    onChange={(e) => setEmpFormPfRateBps(safePercentToBps(e.target.value).toString())}
                    className="ql-input ql-num min-h-8 w-16 px-2 py-1 text-center text-[13px]"
                  />
                  <span>%</span>
                </label>
              )}
            </div>
          </div>

          {/* Payment Routing */}
          <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5">
            <h4 className="mb-2.5 text-[13px] font-semibold text-ql-ink">
              {L('Disbursement & Payout Routing', 'পরিশোধ ও ব্যাংকিং মাধ্যম')}
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Channel', 'মাধ্যম')} *
                </span>
                <select
                  value={empFormChannel}
                  onChange={(e) => setEmpFormChannel(e.target.value as PaymentChannel)}
                  className="ql-select min-h-9 py-1.5 text-[13px]"
                >
                  <option value="BANK">{L('Bank Account (BEFTN)', 'ব্যাংক হিসাব (BEFTN)')}</option>
                  <option value="BKASH">{L('bKash MFS', 'বিকাশ এমএফএস')}</option>
                  <option value="NAGAD">{L('Nagad MFS', 'নগদ এমএফএস')}</option>
                  <option value="CASH">{L('Cash in Hand', 'নগদ অর্থ')}</option>
                </select>
              </label>

              {empFormChannel === 'BANK' ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Bank Name', 'ব্যাংকের নাম')}
                    </span>
                    <input
                      type="text"
                      value={empFormBankName}
                      onChange={(e) => setEmpFormBankName(e.target.value)}
                      className="ql-input min-h-9 py-1.5 text-[13px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Account Number', 'হিসাব নম্বর')}
                    </span>
                    <input
                      type="text"
                      value={empFormAccountNo}
                      onChange={(e) => setEmpFormAccountNo(e.target.value)}
                      className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('9-Digit Routing No.', 'রাউটিং নম্বর')}
                    </span>
                    <input
                      type="text"
                      value={empFormRoutingNo}
                      onChange={(e) => setEmpFormRoutingNo(e.target.value)}
                      placeholder="060261726"
                      className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                    />
                  </label>
                </>
              ) : (
                <label className="block sm:col-span-3">
                  <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                    {L('Mobile Wallet Number (MSISDN)', 'মোবাইল ওয়ালেট নম্বর')}
                  </span>
                  <input
                    type="text"
                    value={empFormMfsNo}
                    onChange={(e) => setEmpFormMfsNo(e.target.value)}
                    placeholder="01700000000"
                    className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                  />
                </label>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-ql-border pt-3">
            <button
              type="button"
              onClick={() => setEmployeeModalOpen(false)}
              className="ql-btn ql-btn-secondary ql-btn-sm"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button type="submit" disabled={submitting} className="ql-btn ql-btn-primary ql-btn-sm">
              {submitting ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save Employee', 'কর্মী সংরক্ষণ')}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
