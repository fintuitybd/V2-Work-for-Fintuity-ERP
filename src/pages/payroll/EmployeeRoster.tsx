import { CheckCircle2, UserPlus } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { CHANNEL_ICONS, CHANNEL_LABELS, WORKER_CLASS_LABELS, type usePayroll } from './usePayroll';

type Props = Pick<
  ReturnType<typeof usePayroll>,
  | 'L'
  | 'activeTab'
  | 'canManagePayroll'
  | 'employees'
  | 'isPiiRedacted'
  | 'locale'
  | 'openAddEmployeeModal'
  | 'openEditEmployeeModal'
>;

export function EmployeeRoster({
  L,
  activeTab,
  canManagePayroll,
  employees,
  isPiiRedacted,
  locale,
  openAddEmployeeModal,
  openEditEmployeeModal,
}: Props) {
  return (
    <>
      {activeTab === 'EMPLOYEES' && (
        <DataTableContainer
          header={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-semibold text-ql-ink">
                  {L('Employee Roster & Statutory Classifications', 'কর্মী রেজিস্টার ও সংবিধিবদ্ধ শ্রেণিবিন্যাস')}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ql-ink-muted">
                  {L(
                    'Permanent, probationary, contractual and apprentice worker profiles with Labour Act 2026 provident fund and salary compensation.',
                    'শ্রম আইন ২০২৬ অনুযায়ী শ্রমিক শ্রেণিবিন্যাস, পিএফ অংশগ্রহণ ও বেতন কাঠামো।',
                  )}
                </p>
              </div>
              {canManagePayroll && (
                <button type="button" onClick={openAddEmployeeModal} className="ql-btn ql-btn-primary ql-btn-sm">
                  <UserPlus size={14} aria-hidden /> {L('Add Employee', 'কর্মী যুক্ত করুন')}
                </button>
              )}
            </div>
          }
        >
          <table className="ql-table">
            <caption className="sr-only">
              {L('Employee Roster & Statutory Classifications', 'কর্মী রেজিস্টার ও সংবিধিবদ্ধ শ্রেণিবিন্যাস')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{L('Code', 'কোড')}</th>
                <th scope="col">{L('Name & Identifiers', 'নাম ও পরিচিতি')}</th>
                <th scope="col">{L('Classification', 'শ্রেণি')}</th>
                <th scope="col" className="text-right">
                  {L('Basic Salary', 'মূল বেতন')}
                </th>
                <th scope="col" className="text-right">
                  {L('HRA', 'বাড়ি ভাড়া')}
                </th>
                <th scope="col" className="text-right">
                  {L('Medical', 'চিকিৎসা')}
                </th>
                <th scope="col" className="text-right">
                  {L('Conveyance', 'যাতায়াত')}
                </th>
                <th scope="col" className="text-center">
                  {L('PF Enrolled', 'পিএফ')}
                </th>
                <th scope="col">{L('Payout Channel', 'বিতরণ মাধ্যম')}</th>
                <th scope="col" className="text-center">
                  {L('Status', 'অবস্থা')}
                </th>
                <th scope="col" className="text-right">
                  {L('Actions', 'পদক্ষেপ')}
                </th>
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-[13px] text-ql-ink-muted">
                    {L(
                      'No employees found. Add your first worker profile to begin.',
                      'কোনো কর্মী পাওয়া যায়নি। শুরু করতে প্রথম কর্মী প্রোফাইল যুক্ত করুন।',
                    )}
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const rowRedacted = isPiiRedacted || Boolean(emp.piiRedacted);
                  const classInfo = WORKER_CLASS_LABELS[emp.workerClassification];
                  const ChannelIcon = CHANNEL_ICONS[emp.paymentChannel];
                  const redactedLabel = L('Redacted', 'গোপনীয়');

                  return (
                    <tr key={emp.id}>
                      <td className="ql-num font-semibold text-ql-ink">{emp.employeeCode}</td>
                      <td>
                        <div className="font-medium text-ql-ink">{emp.nameEn}</div>
                        <div className="text-[12px] text-ql-ink-muted">
                          {emp.nameBn ? `${emp.nameBn} · ` : ''}
                          <span className="ql-num">
                            {rowRedacted
                              ? redactedLabel
                              : emp.etin
                                ? `TIN: ${emp.etin}`
                                : L('No e-TIN', 'ই-টিআইএন নেই')}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className={`ql-badge ${classInfo.badge}`}>{L(classInfo.en, classInfo.bn)}</span>
                      </td>
                      <td className="ql-num font-medium text-ql-ink">
                        {rowRedacted ? redactedLabel : (emp.basicSalaryBdt ?? redactedLabel)}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : (emp.hraBdt ?? redactedLabel)}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : (emp.medicalBdt ?? redactedLabel)}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : (emp.conveyanceBdt ?? redactedLabel)}
                      </td>
                      <td className="text-center">
                        {emp.pfEnrolled ? (
                          <span className="ql-num inline-flex items-center gap-1 text-[12px] font-medium text-ql-info">
                            <CheckCircle2 size={13} aria-hidden /> {(emp.pfRateBps / 100).toFixed(0)}%
                          </span>
                        ) : (
                          <span className="text-[12px] text-ql-ink-subtle">—</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5 text-ql-ink">
                          <ChannelIcon size={13} aria-hidden className="text-ql-ink-muted" />
                          <span className="font-medium">
                            {CHANNEL_LABELS[emp.paymentChannel]
                              ? L(CHANNEL_LABELS[emp.paymentChannel].en, CHANNEL_LABELS[emp.paymentChannel].bn)
                              : humanizeEnumLabel(emp.paymentChannel, locale)}
                          </span>
                        </div>
                        <div className="ql-num text-[12px] text-ql-ink-muted">
                          {rowRedacted
                            ? redactedLabel
                            : emp.paymentChannel === 'BANK'
                              ? `${emp.bankName ?? '—'} · ${emp.bankAccountNumber ?? '—'}`
                              : (emp.mfsNumber ?? '—')}
                        </div>
                      </td>
                      <td className="text-center">
                        <span
                          className={`ql-badge ${emp.status === 'ACTIVE' ? 'ql-badge-success' : 'ql-badge-neutral'}`}
                        >
                          {humanizeEnumLabel(emp.status, locale)}
                        </span>
                      </td>
                      <td className="text-right">
                        {canManagePayroll && !rowRedacted ? (
                          <button
                            type="button"
                            onClick={() => openEditEmployeeModal(emp)}
                            className="ql-btn ql-btn-secondary ql-btn-sm"
                          >
                            {L('Edit', 'সম্পাদনা')}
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
          </table>
        </DataTableContainer>
      )}
    </>
  );
}
