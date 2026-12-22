import { RefreshCw } from 'lucide-react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { type CorporateTaxEntityProfile, type ReportCatalog } from '../../reports/api';
import { type SetupAccount } from '../../setup/api';
import { INPUT_CLASS } from '../setup/setupUi';
import { AS_OF_TABS, COMPARATIVE_TABS, presetLabel, WORKBENCH_TABS, type Preset, type TabKey } from './reportOptions';

type Props = {
  L: (en: string, bn: string) => string;
  accounts: SetupAccount[];
  asOf: string;
  branchId: string;
  branchScopeUnsupported: boolean;
  canLoadReport: boolean;
  catalog: ReportCatalog;
  comparativePeriodId: string;
  from: string;
  glAccountId: string;
  loadingReport: boolean;
  locale: import('../../core/i18n').Locale;
  periodId: string;
  preset: Preset;
  reloadReport: () => void;
  selectCustomRange: (nextFrom: string, nextTo: string) => void;
  selectPeriod: (nextPeriodId: string) => void;
  selectPreset: (nextPreset: Preset) => void;
  setAsOf: import('react').Dispatch<import('react').SetStateAction<string>>;
  setBranchId: import('react').Dispatch<import('react').SetStateAction<string>>;
  setComparativePeriodId: import('react').Dispatch<import('react').SetStateAction<string>>;
  setGlAccountId: import('react').Dispatch<import('react').SetStateAction<string>>;
  setPage: import('react').Dispatch<import('react').SetStateAction<number>>;
  setTaxEntityProfile: import('react').Dispatch<import('react').SetStateAction<CorporateTaxEntityProfile>>;
  tab: TabKey;
  taxEntityProfile: CorporateTaxEntityProfile;
  to: string;
};

export function StatementFilters({
  L,
  accounts,
  asOf,
  branchId,
  branchScopeUnsupported,
  canLoadReport,
  catalog,
  comparativePeriodId,
  from,
  glAccountId,
  loadingReport,
  locale,
  periodId,
  preset,
  reloadReport,
  selectCustomRange,
  selectPeriod,
  selectPreset,
  setAsOf,
  setBranchId,
  setComparativePeriodId,
  setGlAccountId,
  setPage,
  setTaxEntityProfile,
  tab,
  taxEntityProfile,
  to,
}: Props) {
  return (
    <>
      {tab !== 'SECTION_177_RETURN' ? (
        <section className="ql-card z-20 bg-ql-surface p-3 md:sticky md:top-12">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Branch dimension', 'শাখার পরিসর')}
              <select
                value={branchScopeUnsupported ? '' : branchId}
                disabled={branchScopeUnsupported}
                aria-describedby={branchScopeUnsupported ? 'report-branch-scope-note' : undefined}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  setPage(1);
                }}
                className="ql-select mt-1 min-h-11 w-full text-[13px] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="">{L('All branches', 'সব শাখা')}</option>
                <option value="UNASSIGNED">{L('Unassigned journals/documents', 'অনির্ধারিত জার্নাল/ডকুমেন্ট')}</option>
                {catalog.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.nameEn}
                  </option>
                ))}
              </select>
              {branchScopeUnsupported ? (
                <span id="report-branch-scope-note" className="mt-1 block text-[12px] font-normal text-ql-ink-muted">
                  {L(
                    'Company-wide consolidated return — branch filtering disabled.',
                    'কোম্পানি-ব্যাপী একীভূত রিটার্ন — শাখা ফিল্টারিং নিষ্ক্রিয়।',
                  )}
                </span>
              ) : null}
            </label>
            {tab !== 'QUARTERLY_TAX_RETURN' ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Accounting period', 'হিসাবকাল')}
                <select
                  value={periodId}
                  onChange={(event) => selectPeriod(event.target.value)}
                  className="ql-select mt-1 min-h-11 w-full text-[13px]"
                >
                  {catalog.periods.map((period) => (
                    <option key={period.id} value={period.id}>
                      {period.code} — {humanizeEnumLabel(period.status, locale)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {AS_OF_TABS.has(tab) ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('As-of date', 'তারিখ অনুযায়ী')}
                <input
                  type="date"
                  value={asOf}
                  onChange={(event) => setAsOf(event.target.value)}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
            ) : tab !== 'QUARTERLY_TAX_RETURN' ? (
              <>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Range preset', 'পরিসরের ধরন')}
                  <select
                    value={preset}
                    onChange={(event) => selectPreset(event.target.value as Preset)}
                    className="ql-select mt-1 min-h-11 w-full text-[13px]"
                  >
                    {(['MONTH', 'QUARTER', 'YTD', 'YEAR', 'CUSTOM'] as Preset[]).map((entry) => (
                      <option key={entry} value={entry}>
                        {presetLabel(entry, locale)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('From', 'থেকে')}
                  <input
                    type="date"
                    value={from}
                    onChange={(event) => selectCustomRange(event.target.value, to)}
                    className={`${INPUT_CLASS} mt-1`}
                  />
                </label>
                <label className="block text-[12px] font-semibold text-ql-ink-muted">
                  {L('To', 'পর্যন্ত')}
                  <input
                    type="date"
                    value={to}
                    onChange={(event) => selectCustomRange(from, event.target.value)}
                    className={`${INPUT_CLASS} mt-1`}
                  />
                </label>
              </>
            ) : null}
            {COMPARATIVE_TABS.has(tab) ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Comparative', 'তুলনামূলক')}
                <select
                  value={comparativePeriodId}
                  onChange={(event) => setComparativePeriodId(event.target.value)}
                  className="ql-select mt-1 min-h-11 w-full text-[13px]"
                >
                  <option value="">{L('Default comparative', 'ডিফল্ট তুলনামূলক সময়কাল')}</option>
                  {catalog.periods.map((period) => (
                    <option key={period.id} value={period.id}>
                      {period.code}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {tab === 'GENERAL_LEDGER' ? (
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Account', 'হিসাব')}
                <select
                  value={glAccountId}
                  onChange={(event) => setGlAccountId(event.target.value)}
                  className="ql-select mt-1 min-h-11 w-full text-[13px]"
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.code} — {account.nameEn}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {tab === 'CORPORATE_TAX' ? (
              <label
                className="block text-[12px] font-semibold text-ql-ink-muted"
                data-testid="corporate-tax-workbench-controls"
              >
                {L('Entity tax profile', 'করদাতা প্রতিষ্ঠানের শ্রেণি')}
                <select
                  value={taxEntityProfile}
                  onChange={(event) => setTaxEntityProfile(event.target.value as CorporateTaxEntityProfile)}
                  className="ql-select mt-1 min-h-11 w-full text-[13px]"
                  data-testid="corporate-tax-entity-profile"
                >
                  <option value="NON_PUBLIC_COMPANY">
                    {L('Non-listed private company', 'অতালিকাভুক্ত প্রাইভেট কোম্পানি')}
                  </option>
                  <option value="PUBLIC_LISTED">
                    {L('Publicly traded listed company', 'পুঁজিবাজারে তালিকাভুক্ত কোম্পানি')}
                  </option>
                  <option value="RMG_EXPORT">{L('Ready-made garments export sector', 'তৈরি পোশাক রপ্তানি খাত')}</option>
                </select>
              </label>
            ) : null}
          </div>

          {!WORKBENCH_TABS.has(tab) ? (
            <div className="mt-3">
              <button
                type="button"
                onClick={reloadReport}
                disabled={!canLoadReport || loadingReport}
                className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
              >
                <RefreshCw size={14} className={loadingReport ? 'animate-spin' : ''} />{' '}
                {L('Refresh report', 'রিপোর্ট রিফ্রেশ')}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
