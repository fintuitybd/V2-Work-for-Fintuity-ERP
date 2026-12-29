import { Calculator, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { InstitutionalVoucherModal } from '../../components/print/InstitutionalVoucherModal';
import { PageHeader } from '../../shell/PageHeader';
import { ErrorBanner } from '../setup/setupUi';
import { EmployeeEditor } from './EmployeeEditor';
import { EmployeeRoster } from './EmployeeRoster';
import { PayrollPostingReview } from './PayrollPostingReview';
import { PayrollProvisions } from './PayrollProvisions';
import { PayrollRunControls } from './PayrollRunControls';
import { PayrollRunList } from './PayrollRunList';
import { PayrollSalaryGrid } from './PayrollSalaryGrid';
import { PayrollSettlementDialog } from './PayrollSettlementDialog';
import { SRO_REFERENCE, usePayroll } from './usePayroll';

export default function PayrollPage() {
  const { pathname } = useLocation();
  return <PayrollWorkstation key={pathname} />;
}

function PayrollWorkstation() {
  const model = usePayroll();
  const {
    L,
    canManagePayroll,
    locale,
    isPiiRedacted,
    activeTab,
    employees,
    openAddEmployeeModal,
    setActiveTab,
    loadData,
    loadError,
    loading,
    runs,
    showComposer,
    activeVoucher,
    setActiveVoucher,
  } = model;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={L('People & Statutory Compensation', 'কর্মী ও সংবিধিবদ্ধ বেতন-ভাতা')}
        title={L('Payroll', 'পে-রোল')}
        description={L(
          'Prepare monthly salary runs with automatic Section 108 overtime, Section 264 provident fund matching, Section 86 salary TDS withholding, and ready-to-upload BEFTN, bKash, and Nagad payout sheets.',
          'মাসিক বেতন-ভাতা পরিচালনা করুন—স্বয়ংক্রিয় ধারা ১০৮ ওভারটাইম, ধারা ২৬৪ প্রভিডেন্ট ফান্ড, ধারা ৮৬ বেতন টিডিএস কর্তন এবং বিইএফটিএন, বিকাশ ও নগদ পে-আউট ফাইলসহ।',
        )}
        meta={
          <span className="ql-badge ql-badge-success">
            <ShieldCheck size={13} aria-hidden /> {SRO_REFERENCE}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="ql-seg" role="tablist" aria-label={L('Payroll workspace views', 'পে-রোল বিভাগ')}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'RUNS'}
                data-active={activeTab === 'RUNS' ? 'true' : undefined}
                onClick={() => setActiveTab('RUNS')}
                className="ql-seg-item"
              >
                <Calculator size={14} aria-hidden /> {L('Payroll Runs', 'বেতন প্রক্রিয়াকরণ')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'EMPLOYEES'}
                data-active={activeTab === 'EMPLOYEES' ? 'true' : undefined}
                onClick={() => setActiveTab('EMPLOYEES')}
                className="ql-seg-item"
              >
                <Users size={14} aria-hidden /> {L('Employee Roster', 'কর্মী রেজিস্টার')} ({employees.length})
              </button>
            </div>

            {canManagePayroll && !isPiiRedacted && activeTab === 'RUNS' ? (
              <Link className="ql-btn ql-btn-primary ql-btn-sm" to="/app/payroll/new">
                {L('New payroll run', 'নতুন পে-রোল রান')}
              </Link>
            ) : null}
            {canManagePayroll && activeTab === 'EMPLOYEES' && (
              <button type="button" onClick={openAddEmployeeModal} className="ql-btn ql-btn-primary ql-btn-sm">
                <UserPlus size={14} aria-hidden /> {L('Add Employee', 'কর্মী যুক্ত করুন')}
              </button>
            )}
          </div>
        }
      />

      {isPiiRedacted && (
        <div
          className="flex items-start gap-2.5 rounded-ql-control border border-ql-border bg-ql-surface-muted px-4 py-3 text-[13px] text-ql-ink-muted"
          role="note"
        >
          <ShieldCheck size={16} aria-hidden className="mt-0.5 shrink-0 text-ql-info" />
          <p className="leading-[1.6]">
            {L(
              'Individual salary breakdowns, NID, e-TIN, and bank/MFS account numbers are redacted for your role. Only Owners, Admins, Controllers, and Payroll Operators with statutory payroll access can view or export employee payout details.',
              'আপনার ভূমিকার জন্য কর্মীদের ব্যক্তিগত বেতন বিভাজন, এনআইডি, ই-টিআইএন এবং ব্যাংক/এমএফএস হিসাব নম্বর গোপন রাখা হয়েছে। শুধুমাত্র মালিক, প্রশাসক, নিয়ন্ত্রক এবং পে-রোল অপারেটররা কর্মীদের পে-আউট বিস্তারিত দেখতে ও রপ্তানি করতে পারবেন।',
            )}
          </p>
        </div>
      )}

      {loadError ? <ErrorBanner message={loadError} locale={locale} onRetry={() => void loadData()} /> : null}

      {loading && employees.length === 0 && runs.length === 0 ? (
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          aria-label={L('Loading payroll data', 'পে-রোল তথ্য লোড হচ্ছে')}
        >
          <div className="ql-card ql-card-pad space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-full" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="ql-skeleton h-16 w-full" />
              ))}
            </div>
          </div>
          <div className="ql-card ql-card-pad space-y-3">
            <div className="ql-skeleton h-6 w-64" />
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="ql-skeleton h-10 w-full" />
            ))}
          </div>
        </div>
      ) : null}

      {activeTab === 'RUNS' ? (
        <details className="ql-card px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">
            {L('Salary withholding calculation', 'বেতন উৎসে কর গণনা')}
          </summary>
          <p className="mt-2 text-ql-ink-muted">
            {L(
              'Section 86 TDS annualises recurring monthly pay (Basic + allowances) by 12x and adds marginal incremental tax on one-off overtime and festival bonus—never 12x annualising overtime.',
              'ধারা ৮৬ টিডিএস নিয়মিত মাসিক বেতন-ভাতা ১২ গুণ বার্ষিকীকরণ করে এবং এককালীন ওভারটাইম ও উৎসব বোনাসের উপর কেবল প্রান্তিক অতিরিক্ত কর যোগ করে।',
            )}
          </p>
        </details>
      ) : null}

      {!loading && !loadError && activeTab === 'RUNS' && !showComposer ? <PayrollRunList runs={runs} /> : null}
      {!loading && !loadError && activeTab === 'RUNS' && showComposer && (
        <div className="space-y-6">
          {/* Controls Bar: Period Selector, Date, Eid Bonus toggle, and Run Status */}
          <PayrollRunControls {...model} />

          {/* 3. High-Density Monthly Payroll Register Table */}
          <PayrollSalaryGrid {...model} />
          <PayrollPostingReview {...model} />

          {/* 4B. Bangladesh Labour Act 2006 — WPPF (5% Profit Participation: 80:10:10 Split) & Gratuity Panel */}
          <PayrollProvisions {...model} />
        </div>
      )}

      {/* 5. TAB: EMPLOYEE ROSTER */}
      {!loading && !loadError ? <EmployeeRoster {...model} /> : null}

      {/* 6. Employee Modal (Add / Edit) */}
      <EmployeeEditor {...model} />

      <PayrollSettlementDialog {...model} />

      <InstitutionalVoucherModal
        open={activeVoucher !== null}
        onClose={() => setActiveVoucher(null)}
        locale={locale}
        voucher={activeVoucher}
      />
    </div>
  );
}
