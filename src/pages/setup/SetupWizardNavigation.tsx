import { Building2, CheckCircle2, ChevronRight, Circle, Loader2, LogOut } from 'lucide-react';
import { formatCount } from '../../core/money';
import {
  type BankAccount,
  type CompanyProfile,
  type CompanySettings,
  type FiscalYear,
  type OnboardingStatus,
  type OpeningBatch,
  type SetupAccount,
} from '../../setup/api';
import BankAccountsStep from './BankAccountsStep';
import { ChartOfAccountsStep } from './ChartOfAccountsStep';
import CompanyProfileStep from './CompanyProfileStep';
import CompanySettingsStep from './CompanySettingsStep';
import FiscalYearStep from './FiscalYearStep';
import OpeningBalancesStep from './OpeningBalancesStep';
import { type SetupStepHandle } from './setupExit';
import { ErrorBanner, localizedStepText } from './setupUi';

type Props = {
  L: (en: string, bn: string) => string;
  accounts: SetupAccount[];
  bankAccounts: BankAccount[];
  batches: OpeningBatch[];
  canManageMasters: boolean;
  canManageSettings: boolean;
  canPost: boolean;
  chooseStep: (next: OnboardingStatus['currentStep']) => void;
  completedStepsCount: number;
  error: string | null;
  exitBlockedError: boolean;
  exiting: boolean;
  fiscalYears: FiscalYear[];
  handleSaveAndExit: () => Promise<void>;
  onboarding: OnboardingStatus;
  percentText: string;
  periods: import('../../setup/api').FiscalPeriod[];
  profile: CompanyProfile;
  refresh: () => Promise<void>;
  searchParams: URLSearchParams;
  setConfirmDiscardExitOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  setStepDirty: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  settings: CompanySettings;
  step: import('../../setup/api').OnboardingStepKey;
  stepDirty: boolean;
  stepHandleRef: import('react').MutableRefObject<SetupStepHandle | null>;
  vault: import('../../preferences/AppPreferences').AppPreferencesValue;
};

export function SetupWizardNavigation({
  L,
  accounts,
  bankAccounts,
  batches,
  canManageMasters,
  canManageSettings,
  canPost,
  chooseStep,
  completedStepsCount,
  error,
  exitBlockedError,
  exiting,
  fiscalYears,
  handleSaveAndExit,
  onboarding,
  percentText,
  periods,
  profile,
  refresh,
  searchParams,
  setConfirmDiscardExitOpen,
  setStepDirty,
  settings,
  step,
  stepDirty,
  stepHandleRef,
  vault,
}: Props) {
  return (
    <>
      <section className="ql-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-ql border border-ql-border bg-ql-brand-soft text-ql-brand">
              <Building2 size={22} aria-hidden="true" />
            </span>
            <div>
              <h1 className="mt-1 text-xl font-semibold text-ql-ink">{L('Company setup', 'কোম্পানি সেটআপ')}</h1>
              <p className="mt-1 text-[13px] font-medium text-ql-ink-muted">
                {profile.legalName} · {profile.baseCurrency} · {profile.timezone}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onboarding.completedAt ? (
              <span className="ql-badge ql-badge-accent">
                <CheckCircle2 size={12} aria-hidden="true" /> {L('Setup complete', 'সেটআপ সম্পন্ন')}
              </span>
            ) : (
              <span className="ql-badge ql-badge-warn">
                <Circle size={11} aria-hidden="true" /> {L('In progress', 'চলমান')}
              </span>
            )}
            <span
              role="status"
              aria-live="polite"
              className={`ql-badge ${stepDirty ? 'ql-badge-warn' : 'ql-badge-neutral'}`}
            >
              {stepDirty ? L('Unsaved changes', 'অসংরক্ষিত পরিবর্তন') : L('All changes saved', 'সব পরিবর্তন সংরক্ষিত')}
            </span>
            {exitBlockedError && stepDirty ? (
              <button
                type="button"
                onClick={() => setConfirmDiscardExitOpen(true)}
                disabled={exiting}
                className="ql-btn ql-btn-ghost min-h-10 text-[13px] text-ql-danger"
              >
                {L('Exit without saving', 'সংরক্ষণ না করে বের হন')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void handleSaveAndExit()}
              disabled={exiting}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              {exiting ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <LogOut size={15} aria-hidden="true" />
              )}
              {L('Save changes and exit setup', 'পরিবর্তন সংরক্ষণ করে সেটআপ থেকে বের হন')}
            </button>
          </div>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-ql-ink-muted">
            <span>{L('Onboarding progress', 'অনবোর্ডিং অগ্রগতি')}</span>
            <span className="ql-num text-[13px] font-bold text-ql-ink">
              {completedStepsCount}/{onboarding.steps.length} · {percentText}%
            </span>
          </div>
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full border border-ql-border bg-ql-surface-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={onboarding.percent}
            aria-label={L('Onboarding progress', 'অনবোর্ডিং অগ্রগতি')}
          >
            <div
              className="h-full rounded-full bg-ql-accent transition-all duration-300"
              style={{ width: `${onboarding.percent}%` }}
            />
          </div>

          {/* Segmented Horizontal Step Strip */}
          <div
            className="mt-4 flex flex-wrap gap-1.5"
            role="list"
            aria-label={L('Quick step jump', 'দ্রুত ধাপ নির্বাচন')}
          >
            {onboarding.steps.map((item, idx) => {
              const active = item.key === step;
              const copy = localizedStepText(item, vault.locale);
              return (
                <button
                  key={`seg-${item.key}`}
                  type="button"
                  onClick={() => chooseStep(item.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                    active
                      ? 'border-ql-brand bg-ql-brand text-ql-brand-ink'
                      : item.complete
                        ? 'border-ql-accent/35 bg-ql-accent-soft text-ql-accent hover:border-ql-accent'
                        : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:text-ql-ink'
                  }`}
                >
                  <span className="ql-num">{formatCount(idx + 1, vault.numeralScript)}.</span>
                  <span>{copy.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error ? (
          <div className="mt-4">
            <ErrorBanner message={error} locale={vault.locale} />
          </div>
        ) : null}
      </section>
      <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        <nav aria-label={L('Setup steps', 'সেটআপ ধাপ')} className="ql-card hidden h-fit p-3 xl:block">
          <p className="px-3 pb-2 pt-1 text-xs font-medium text-ql-ink-muted">
            {L('Setup checklist', 'সেটআপ চেকলিস্ট')}
          </p>
          <ol className="space-y-1.5">
            {onboarding.steps.map((item, index) => {
              const active = item.key === step;
              const copy = localizedStepText(item, vault.locale);
              const stepNum = formatCount(index + 1, vault.numeralScript);
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => chooseStep(item.key)}
                    aria-current={active ? 'step' : undefined}
                    className={`flex w-full items-start gap-3 rounded-ql-control px-3 py-2.5 text-start transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                      active ? 'bg-ql-brand text-ql-brand-ink shadow-sm' : 'text-ql-ink hover:bg-ql-surface-muted'
                    }`}
                  >
                    <span
                      className={`ql-num mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-bold ${
                        item.complete
                          ? active
                            ? 'bg-ql-brand-ink/20 text-ql-brand-ink'
                            : 'bg-ql-accent-soft text-ql-accent'
                          : active
                            ? 'border border-ql-brand-ink/40 bg-ql-brand-ink/15 text-ql-brand-ink'
                            : 'border border-ql-border-strong bg-ql-surface-muted text-ql-ink-muted'
                      }`}
                    >
                      {item.complete ? <CheckCircle2 size={14} aria-hidden="true" /> : stepNum}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1.5 text-[13px] font-semibold">
                        <span>{copy.title}</span>
                        {active ? <ChevronRight size={14} aria-hidden="true" /> : null}
                      </span>
                      <span
                        className={`mt-0.5 block text-[12px] leading-relaxed ${
                          active ? 'text-ql-brand-ink/85' : 'text-ql-ink-muted'
                        }`}
                      >
                        {copy.detail}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="ql-card min-w-0 p-5 sm:p-6">
          {step === 'COMPANY' ? (
            <CompanyProfileStep
              ref={stepHandleRef}
              profile={profile}
              canManage={canManageSettings}
              onSaved={refresh}
              onDirtyChange={setStepDirty}
            />
          ) : step === 'FISCAL_YEAR' ? (
            <FiscalYearStep
              ref={stepHandleRef}
              companyId={profile.id}
              fiscalYears={fiscalYears}
              canManage={canManageSettings}
              onChanged={refresh}
              onDirtyChange={setStepDirty}
            />
          ) : step === 'CHART_OF_ACCOUNTS' ? (
            <ChartOfAccountsStep
              ref={stepHandleRef}
              companyId={profile.id}
              accounts={accounts}
              canManage={canManageMasters}
              onChanged={refresh}
              initialSearch={searchParams.get('account') ?? ''}
              onDirtyChange={setStepDirty}
            />
          ) : step === 'OPENING_BALANCES' ? (
            <OpeningBalancesStep
              ref={stepHandleRef}
              key={`${profile.id}-opening-${batches[0]?.id ?? 'new'}`}
              companyId={profile.id}
              accounts={accounts}
              periods={periods}
              batches={batches}
              canDraft={canManageMasters}
              canSubmit={canPost}
              onChanged={refresh}
              onDirtyChange={setStepDirty}
            />
          ) : step === 'BANK_ACCOUNTS' ? (
            <BankAccountsStep
              ref={stepHandleRef}
              companyId={profile.id}
              accounts={accounts}
              bankAccounts={bankAccounts}
              canManage={canManageSettings}
              onChanged={refresh}
              onDirtyChange={setStepDirty}
            />
          ) : (
            <CompanySettingsStep
              ref={stepHandleRef}
              companyId={profile.id}
              settings={settings}
              fiscalYears={fiscalYears}
              canManage={canManageSettings}
              onChanged={refresh}
              onDirtyChange={setStepDirty}
            />
          )}
        </section>
      </div>
    </>
  );
}
