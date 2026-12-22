import { Printer } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import {
  CHANNEL_ICONS,
  CHANNEL_LABELS,
  poishaToBdtInput,
  safeBdtToPoisha,
  STANDARD_HOURS,
  WORKER_CLASS_LABELS,
  type usePayroll,
} from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'canManagePayroll'
  | 'composerLines'
  | 'composerTotals'
  | 'fmtMoney'
  | 'includeFestivalBonus'
  | 'isPiiRedacted'
  | 'locale'
  | 'openPayslipVoucher'
  | 'salarySheetNav'
  | 'selectedRun'
  | 'setManualTdsOverrides'
  | 'setOtHoursMap'
  | 'setTdsAdjMap'
>;

export function PayrollSalaryGrid({
  L,
  canManagePayroll,
  composerLines,
  composerTotals,
  fmtMoney,
  includeFestivalBonus,
  isPiiRedacted,
  locale,
  openPayslipVoucher,
  salarySheetNav,
  selectedRun,
  setManualTdsOverrides,
  setOtHoursMap,
  setTdsAdjMap,
}: Props) {
  return (
    <>
      <div ref={salarySheetNav.containerRef}>
        <DataTableContainer
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-ql-ink">
                {L('Monthly Salary Register & Adjustments', 'মাসিক বেতন রেজিস্টার ও সমন্বয়')}
              </h2>
              <span className="ql-num text-[12px] text-ql-ink-muted">
                {composerLines.length} {L('Workers Registered', 'জন কর্মী')} · {STANDARD_HOURS}{' '}
                {L('Monthly Statutory Hours', 'বিধিবদ্ধ ঘণ্টা')} ·{' '}
                {L('Arrow Up/Down navigates OT & TDS', 'Arrow Up/Down দিয়ে ওটি ও টিডিএস সম্পাদনা করুন')}
              </span>
            </div>
          }
        >
          <table className="ql-table">
            <caption className="sr-only">
              {L('Monthly Salary Register & Adjustments', 'মাসিক বেতন রেজিস্টার ও সমন্বয়')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{L('Employee', 'কর্মী')}</th>
                <th scope="col">{L('Class', 'শ্রেণি')}</th>
                <th scope="col" className="text-right">
                  {L('Basic (BDT)', 'মূল বেতন')}
                </th>
                <th scope="col" className="text-right">
                  {L('Allowances', 'ভাতা')}
                </th>
                <th scope="col" className="text-right">
                  {L('OT Hours (2x)', 'ওভারটাইম')}
                </th>
                <th scope="col" className="text-right">
                  {L('OT Amount', 'ওটি টাকা')}
                </th>
                {includeFestivalBonus && (
                  <th scope="col" className="text-right">
                    {L('Bonus', 'বোনাস')}
                  </th>
                )}
                <th scope="col" className="text-right">
                  {L('Gross Pay', 'মোট বেতন')}
                </th>
                <th scope="col" className="text-right">
                  {L('PF (10%)', 'পিএফ')}
                </th>
                <th scope="col" className="text-right">
                  {L('TDS (Sec 86)', 'টিডিএস')}
                </th>
                <th scope="col" className="text-right">
                  {L('Net Pay (BDT)', 'নিট প্রদেয়')}
                </th>
                <th scope="col" className="text-center">
                  {L('Channel', 'মাধ্যম')}
                </th>
                <th scope="col" className="text-right">
                  {L('Payslip', 'বেতন স্লিপ')}
                </th>
              </tr>
            </thead>
            <tbody>
              {composerLines.length === 0 ? (
                <tr>
                  <td
                    colSpan={includeFestivalBonus ? 13 : 12}
                    className="py-10 text-center text-[13px] text-ql-ink-muted"
                  >
                    {L(
                      'No active employees registered for payroll yet.',
                      'বেতন হিসাবের জন্য এখনো কোনো সক্রিয় কর্মী নিবন্ধিত হয়নি।',
                    )}
                  </td>
                </tr>
              ) : (
                composerLines.map((line, empIdx) => {
                  const emp = line.employee;
                  const rowRedacted = isPiiRedacted || Boolean(emp.piiRedacted);
                  const classInfo = WORKER_CLASS_LABELS[emp.workerClassification];
                  const ChannelIcon = CHANNEL_ICONS[emp.paymentChannel];
                  const redactedLabel = L('Redacted', 'গোপনীয়');

                  return (
                    <tr key={emp.id}>
                      <td>
                        <div className="font-semibold text-ql-ink">{emp.nameEn}</div>
                        <div className="ql-num text-[12px] text-ql-ink-muted">
                          {emp.employeeCode} {rowRedacted ? `· ${redactedLabel}` : emp.etin ? `· TIN: ${emp.etin}` : ''}
                          {line.eligibleDays !== undefined &&
                          line.periodDays !== undefined &&
                          line.eligibleDays < line.periodDays
                            ? ` · ${line.eligibleDays}/${line.periodDays} ${L('days', 'দিন')}`
                            : ''}
                        </div>
                      </td>
                      <td>
                        <span className={`ql-badge ${classInfo.badge}`}>{L(classInfo.en, classInfo.bn)}</span>
                      </td>
                      <td className="ql-num font-medium text-ql-ink">
                        {rowRedacted ? redactedLabel : fmtMoney(line.basic)}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : fmtMoney(line.hra + line.med + line.conv)}
                      </td>

                      {/* Inline Overtime Hours Input */}
                      <td className="text-right">
                        {rowRedacted ? (
                          <span className="ql-num text-[12px] text-ql-ink-muted">{redactedLabel}</span>
                        ) : (
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            aria-label={`${L('Overtime hours for', 'ওভারটাইম ঘণ্টা')} ${emp.nameEn}`}
                            disabled={!canManagePayroll || (selectedRun !== null && selectedRun.status !== 'DRAFT')}
                            value={poishaToBdtInput(BigInt(line.otHoursScaled))}
                            onChange={(e) => {
                              const scaled = Number(safeBdtToPoisha(e.target.value || '0'));
                              setOtHoursMap((prev) => ({ ...prev, [emp.id]: scaled }));
                            }}
                            data-sheet-row={empIdx}
                            data-sheet-col="ot"
                            onKeyDown={(e) => salarySheetNav.handleCellKeyDown(empIdx, 'ot', e)}
                            className="ql-input ql-num w-20 py-1 px-2 text-right text-[13px]"
                          />
                        )}
                      </td>

                      <td className="ql-num text-ql-warning">
                        {rowRedacted ? redactedLabel : fmtMoney(line.otPoisha)}
                      </td>

                      {includeFestivalBonus && (
                        <td className="ql-num text-ql-brand">
                          {rowRedacted ? redactedLabel : fmtMoney(line.bonusPoisha)}
                        </td>
                      )}

                      <td className="ql-num font-medium text-ql-ink">
                        {rowRedacted ? redactedLabel : fmtMoney(line.grossPoisha)}
                      </td>

                      <td className="ql-num text-ql-info">
                        {rowRedacted ? redactedLabel : fmtMoney(line.pfEmployeePoisha)}
                      </td>

                      {/* Inline TDS Adjustment */}
                      <td className="text-right">
                        {rowRedacted ? (
                          <span className="ql-num text-[12px] text-ql-ink-muted">{redactedLabel}</span>
                        ) : (
                          <input
                            type="number"
                            step="100"
                            min="0"
                            aria-label={`${L('Salary TDS for', 'বেতন টিডিএস')} ${emp.nameEn}`}
                            disabled={!canManagePayroll || (selectedRun !== null && selectedRun.status !== 'DRAFT')}
                            value={poishaToBdtInput(line.tdsPoisha)}
                            onChange={(e) => {
                              const poisha = safeBdtToPoisha(e.target.value || '0').toString();
                              setTdsAdjMap((prev) => ({ ...prev, [emp.id]: poisha }));
                              setManualTdsOverrides((prev) => ({ ...prev, [emp.id]: true }));
                            }}
                            data-sheet-row={empIdx}
                            data-sheet-col="tds"
                            onKeyDown={(e) => salarySheetNav.handleCellKeyDown(empIdx, 'tds', e)}
                            className="ql-input ql-num w-24 py-1 px-2 text-right text-[13px] text-ql-danger"
                          />
                        )}
                      </td>

                      <td className="ql-num font-bold text-ql-success">
                        {rowRedacted ? redactedLabel : fmtMoney(line.netPoisha)}
                      </td>

                      <td className="text-center">
                        <span
                          className="ql-badge ql-badge-neutral"
                          title={
                            rowRedacted
                              ? redactedLabel
                              : emp.paymentChannel === 'BANK'
                                ? `${emp.bankName ?? '—'} · ${emp.bankAccountNumber ?? '—'}`
                                : (emp.mfsNumber ?? '')
                          }
                        >
                          <ChannelIcon size={12} aria-hidden />{' '}
                          {CHANNEL_LABELS[emp.paymentChannel]
                            ? L(CHANNEL_LABELS[emp.paymentChannel].en, CHANNEL_LABELS[emp.paymentChannel].bn)
                            : humanizeEnumLabel(emp.paymentChannel, locale)}
                        </span>
                      </td>
                      <td className="text-right">
                        {!rowRedacted ? (
                          <button
                            type="button"
                            onClick={() => openPayslipVoucher(line)}
                            className="ql-btn ql-btn-secondary ql-btn-sm"
                            data-testid={`print-payslip-btn-${emp.employeeCode}`}
                          >
                            <Printer size={13} aria-hidden /> {L('Print Payslip', 'বেতন স্লিপ প্রিন্ট')}
                          </button>
                        ) : (
                          <span className="text-[12px] text-ql-ink-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="border-t-2 border-ql-border bg-ql-surface-muted font-bold text-ql-ink">
              <tr>
                <td colSpan={2} className="px-3.5 py-3 text-[12.5px]">
                  {L('Register Totals', 'রেজিস্টার মোট')}
                </td>
                <td className="ql-num px-3.5 py-3 text-right">{fmtMoney(composerTotals.basic)}</td>
                <td className="ql-num px-3.5 py-3 text-right">
                  {fmtMoney(
                    isPiiRedacted
                      ? composerTotals.standardSalary > composerTotals.basic
                        ? composerTotals.standardSalary - composerTotals.basic
                        : 0n
                      : composerLines.reduce((acc, l) => acc + l.hra + l.med + l.conv, 0n),
                  )}
                </td>
                <td className="ql-num px-3.5 py-3 text-right">
                  {isPiiRedacted
                    ? L('Redacted', 'গোপনীয়')
                    : `${(composerLines.reduce((acc, l) => acc + l.otHoursScaled, 0) / 100).toFixed(1)} ${L('hrs', 'ঘণ্টা')}`}
                </td>
                <td className="ql-num px-3.5 py-3 text-right text-ql-warning">{fmtMoney(composerTotals.ot)}</td>
                {includeFestivalBonus && (
                  <td className="ql-num px-3.5 py-3 text-right text-ql-brand">{fmtMoney(composerTotals.bonus)}</td>
                )}
                <td className="ql-num px-3.5 py-3 text-right">{fmtMoney(composerTotals.gross)}</td>
                <td className="ql-num px-3.5 py-3 text-right text-ql-info">{fmtMoney(composerTotals.pfEmp)}</td>
                <td className="ql-num px-3.5 py-3 text-right text-ql-danger">{fmtMoney(composerTotals.tds)}</td>
                <td className="ql-num px-3.5 py-3 text-right text-ql-success">{fmtMoney(composerTotals.net)}</td>
                <td className="px-3.5 py-3"></td>
                <td className="px-3.5 py-3"></td>
              </tr>
            </tfoot>
          </table>
        </DataTableContainer>
      </div>
    </>
  );
}
