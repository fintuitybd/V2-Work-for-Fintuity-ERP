import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronRight,
  Circle,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import { localized } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { usePreferences } from '../../preferences/AppPreferences';
import {
  ENTITY_TYPE_OPTIONS,
  INDUSTRY_OPTIONS,
  REPORTING_FRAMEWORK_OPTIONS,
  setupApi,
  type BankAccount,
  type CompanyProfile,
  type CompanySettings,
  type FiscalYear,
  type OnboardingStatus,
  type OpeningBatch,
  type SetupAccount,
} from '../../setup/api';
import CompanyProfileStep from './CompanyProfileStep';
import FiscalYearStep from './FiscalYearStep';
import { ChartOfAccountsStep } from './ChartOfAccountsStep';
import OpeningBalancesStep from './OpeningBalancesStep';
import BankAccountsStep from './BankAccountsStep';
import CompanySettingsStep from './CompanySettingsStep';
import { coordinateSetupExit, type SetupStepHandle } from './setupExit';
import {
  apiErrorMessage,
  ENTITY_TYPE_BN,
  ErrorBanner,
  Field,
  INDUSTRY_BN,
  INPUT_CLASS,
  localizedOption,
  localizedStepText,
  Notice,
  REPORTING_FRAMEWORK_BN,
  SELECT_CLASS,
  TEXTAREA_CLASS,
} from './setupUi';

const EMPTY_CREATE_FORM = {
  legalName: '',
  tradeName: '',
  entityType: 'PRIVATE_LIMITED',
  industry: 'TRADING_DISTRIBUTION',
  reportingFramework: 'IFRS_FOR_SMES_BFRS',
  tin: '',
  bin: '',
  rjscNo: '',
  address: '',
  phone: '',
  email: '',
  coaSetupMode: 'INDUSTRY_PACK' as 'INDUSTRY_PACK' | 'STANDARD_BD' | 'NONE',
  autoActivateTaxPolicy: true,
};

export default function CompanySetupPage() {
  const auth = useAuth();
  const vault = usePreferences();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const L = useCallback((en: string, bn: string): string => localized(vault.locale, en, bn), [vault.locale]);
  const company = auth.activeCompany;
  const activeCompanyIdRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingStatus | null>(null);
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [batches, setBatches] = useState<OpeningBatch[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [step, setStep] = useState<OnboardingStatus['currentStep']>('COMPANY');
  const [completing, setCompleting] = useState(false);
  const stepHandleRef = useRef<SetupStepHandle | null>(null);
  const [stepDirty, setStepDirty] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [exitBlockedError, setExitBlockedError] = useState(false);
  const [confirmDiscardExitOpen, setConfirmDiscardExitOpen] = useState(false);
  const [pendingSwitchStep, setPendingSwitchStep] = useState<OnboardingStatus['currentStep'] | null>(null);
  const [switchingWithSave, setSwitchingWithSave] = useState(false);

  const load = useCallback(
    async (initial: boolean): Promise<void> => {
      if (!company) {
        activeCompanyIdRef.current = null;
        setLoading(false);
        return;
      }
      const companyId = company.id;
      activeCompanyIdRef.current = companyId;
      setError(null);
      try {
        const [onboardingResponse, profileResponse, fiscalResponse, accountsResponse, batchResponse, bankResponse, settingsResponse] =
          await Promise.all([
            setupApi.onboarding(companyId),
            setupApi.profile(companyId),
            setupApi.fiscalYears(companyId),
            setupApi.accounts(companyId, { includeInactive: true }),
            setupApi.openingBatches(companyId),
            setupApi.bankAccounts(companyId),
            setupApi.settings(companyId),
          ]);
        // A company switch can complete a previous request after the newer one started. Never let
        // stale company data replace the currently selected company.
        if (activeCompanyIdRef.current !== companyId) return;
        setOnboarding(onboardingResponse.onboarding);
        setProfile(profileResponse.company);
        setFiscalYears(fiscalResponse.fiscalYears);
        setAccounts(accountsResponse.accounts);
        setBatches(batchResponse.batches);
        setBankAccounts(bankResponse.bankAccounts);
        setSettings(settingsResponse.settings);
        if (initial) {
          const requested = searchParams.get('step');
          const allowed: Array<OnboardingStatus['currentStep']> = [
            'COMPANY',
            'FISCAL_YEAR',
            'CHART_OF_ACCOUNTS',
            'OPENING_BALANCES',
            'BANK_ACCOUNTS',
            'SETTINGS',
          ];
          setStep(
            requested && (allowed as string[]).includes(requested)
              ? (requested as OnboardingStatus['currentStep'])
              : onboardingResponse.onboarding.currentStep,
          );
        }
      } catch (caught) {
        if (activeCompanyIdRef.current !== companyId) return;
        setError(apiErrorMessage(caught));
      } finally {
        if (activeCompanyIdRef.current === companyId) setLoading(false);
      }
    },
    [company, searchParams],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setOnboarding(null);
    setProfile(null);
    setFiscalYears([]);
    setAccounts([]);
    setBatches([]);
    setBankAccounts([]);
    setSettings(null);
    void (async () => {
      if (cancelled) return;
      await load(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const refresh = useCallback(async (): Promise<void> => {
    await load(false);
  }, [load]);

  useEffect(() => {
    setStepDirty(false);
    setExitBlockedError(false);
  }, [company?.id, step]);

  useEffect(() => {
    if (!stepDirty || typeof window === 'undefined') return undefined;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [stepDirty]);

  const periods = useMemo(
    () =>
      fiscalYears
        .flatMap((year) => year.periods)
        .sort((left, right) => left.startDate.localeCompare(right.startDate)),
    [fiscalYears],
  );

  const commitStepChange = useCallback(
    (next: OnboardingStatus['currentStep']): void => {
      setStep(next);
      setStepDirty(false);
      setExitBlockedError(false);
      if (!company) return;
      void setupApi.setOnboardingStep(company.id, next).catch((caught) => {
        vault.publishToast({
          tone: 'warning',
          title: L('Step not saved', 'ধাপ সংরক্ষিত হয়নি'),
          message: apiErrorMessage(caught, vault.locale),
        });
      });
    },
    [L, company, vault],
  );

  const chooseStep = (next: OnboardingStatus['currentStep']): void => {
    if (next === step) return;
    if (stepDirty) {
      setPendingSwitchStep(next);
      return;
    }
    commitStepChange(next);
  };

  const handleSaveAndExit = async (): Promise<void> => {
    if (exiting) return;
    setExiting(true);
    setExitBlockedError(false);
    try {
      const outcome = await coordinateSetupExit(stepHandleRef.current);
      if (outcome === 'EXITED_CLEAN') {
        navigate('/app');
        return;
      }
      if (outcome === 'SAVED_AND_EXITED') {
        vault.publishToast({
          tone: 'success',
          title: L('Changes saved', 'পরিবর্তন সংরক্ষিত হয়েছে'),
          message: L('Your company setup progress has been saved.', 'আপনার কোম্পানি সেটআপের অগ্রগতি সংরক্ষিত হয়েছে।'),
        });
        navigate('/app');
        return;
      }
      setExitBlockedError(true);
    } finally {
      setExiting(false);
    }
  };

  const handleSwitchSaveAndContinue = async (): Promise<void> => {
    if (!pendingSwitchStep || switchingWithSave) return;
    const target = pendingSwitchStep;
    setSwitchingWithSave(true);
    try {
      const saved = await (stepHandleRef.current?.save() ?? Promise.resolve(true));
      if (!saved) {
        setPendingSwitchStep(null);
        return;
      }
      setPendingSwitchStep(null);
      commitStepChange(target);
    } finally {
      setSwitchingWithSave(false);
    }
  };

  const complete = async (): Promise<void> => {
    if (!company) return;
    setCompleting(true);
    setError(null);
    try {
      const result = await setupApi.completeOnboarding(company.id);
      setOnboarding(result.onboarding);
      vault.publishToast({
        tone: 'success',
        title: L('Company setup complete', 'কোম্পানি সেটআপ সম্পন্ন'),
        message: L(
          'Your workspace is ready! Your balanced opening batch is queued for final approval and posting in the General Ledger.',
          'আপনার ওয়ার্কস্পেস প্রস্তুত! আপনার সুষম উদ্বোধনী ব্যাচটি লেজার ওয়ার্কস্পেসে চূড়ান্ত অনুমোদন ও পোস্টিংয়ের জন্য অপেক্ষমান রয়েছে।',
        ),
      });
    } catch (caught) {
      setError(apiErrorMessage(caught, vault.locale));
    } finally {
      setCompleting(false);
    }
  };

  if (auth.demoMode) {
    return (
      <section className="ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">{L('Company setup', 'কোম্পানি সেটআপ')}</h2>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L(
            'Explore and test freely in this guided preview workspace. Sign in with your live business account whenever you are ready to set up your company.',
            'এই প্রিভিউ ওয়ার্কস্পেসে নিশ্চিন্তে পরীক্ষা করে দেখুন। আপনার আসল কোম্পানির তথ্য সেটআপ করতে লাইভ অ্যাকাউন্ট দিয়ে সাইন ইন করুন।',
          )}
        </p>
      </section>
    );
  }

  if (!company) {
    return <CreateCompanyPage />;
  }

  if (searchParams.get('new') === '1' && auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG')) {
    return (
      <CreateCompanyPage
        onCreated={() => navigate('/app/setup', { replace: true })}
        onCancel={() => navigate('/app/setup', { replace: true })}
      />
    );
  }

  if (loading) {
    return (
      <section
        className="ql-card mx-auto mt-6 max-w-3xl space-y-3 p-6"
        role="status"
        aria-label={L('Loading company setup', 'কোম্পানি সেটআপ লোড হচ্ছে')}
      >
        <div className="ql-skeleton h-7 w-52" />
        <div className="ql-skeleton h-4 w-80 max-w-full" />
        <div className="ql-skeleton h-28 w-full" />
      </section>
    );
  }

  if (!onboarding || !profile || !settings) {
    return (
      <section className="ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[20px] font-semibold text-ql-ink">
          {L('Company setup could not be loaded', 'কোম্পানি সেটআপ লোড করা যায়নি')}
        </h2>
        {error ? <div className="mt-3"><ErrorBanner message={error} locale={vault.locale} /></div> : null}
        <button type="button" onClick={() => void refresh()} className="ql-btn ql-btn-secondary mt-4 min-h-11 text-[14px]">
          <RefreshCw size={15} aria-hidden="true" /> {L('Try again', 'আবার চেষ্টা করুন')}
        </button>
      </section>
    );
  }

  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');
  const canManageMasters = auth.hasCompanyPermission('MANAGE_MASTERS_AND_COA');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const percentText = formatCount(onboarding.percent, vault.numeralScript);

  const completedStepsCount = onboarding.steps.filter((s) => s.complete).length;

  return (
    <div className="space-y-5">
      <section className="ql-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-ql border border-ql-border bg-ql-brand-soft text-ql-brand">
              <Building2 size={22} aria-hidden="true" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="ql-terra-diamond" aria-hidden="true" />
                <span className="ql-terra-eyebrow">
                  {L('Workspace Setup Wizard', 'ওয়ার্কস্পেস সেটআপ উইজার্ড')}
                </span>
              </div>
              <h1 className="mt-1 text-[26px] font-bold tracking-[-0.03em] text-ql-ink sm:text-[28px]">
                {L('Company setup', 'কোম্পানি সেটআপ')}
              </h1>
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
              {stepDirty
                ? L('Unsaved changes', 'অসংরক্ষিত পরিবর্তন')
                : L('All changes saved', 'সব পরিবর্তন সংরক্ষিত')}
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
              {exiting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <LogOut size={15} aria-hidden="true" />}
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
          <div className="mt-4 flex flex-wrap gap-1.5" role="list" aria-label={L('Quick step jump', 'দ্রুত ধাপ নির্বাচন')}>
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
        <nav
          aria-label={L('Setup steps', 'সেটআপ ধাপ')}
          className="ql-card hidden h-fit p-3 xl:block"
        >
          <p className="ql-terra-eyebrow px-3 pb-2 pt-1">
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
                    className={`flex w-full items-start gap-3 rounded-ql-control px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                      active
                        ? 'bg-ql-brand text-ql-brand-ink shadow-sm'
                        : 'text-ql-ink hover:bg-ql-surface-muted'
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

      <section className="ql-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="flex items-center gap-1.5 text-[14px] font-semibold text-ql-ink">
            <ShieldCheck size={16} className="text-ql-success" aria-hidden="true" />
            {onboarding.completedAt ? L('Onboarding completed', 'অনবোর্ডিং সম্পন্ন') : L('Complete the company setup', 'কোম্পানি সেটআপ সম্পূর্ণ করুন')}
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {onboarding.completedAt
              ? L(
                  'Your workspace is good to go! A teammate with approval access can finalize and post your opening balances in the Ledger.',
                  'আপনার ওয়ার্কস্পেস সম্পূর্ণ প্রস্তুত! অনুমোদনকারী সহকর্মী লেজার থেকে উদ্বোধনী ব্যালেন্স পোস্ট করতে পারবেন।',
                )
              : L(
                  'Complete the steps on the left—profile, fiscal year, chart of accounts, opening balances, principal bank/MFS account, and settings—at your own pace.',
                  'বাম পাশের ধাপগুলো—প্রোফাইল, অর্থবছর, হিসাবের চার্ট, উদ্বোধনী ব্যালেন্স, প্রধান ব্যাংক/এমএফএস হিসাব এবং সেটিংস—ধাপে ধাপে সম্পন্ন করুন।',
                )}
          </p>
        </div>
        {!onboarding.completedAt ? (
          <button
            type="button"
            onClick={() => void complete()}
            disabled={!onboarding.canComplete || completing}
            className="ql-btn ql-btn-primary min-h-11 text-[14px]"
            title={!onboarding.canComplete ? L('Finish all incomplete steps first.', 'প্রথমে অসম্পূর্ণ ধাপগুলো শেষ করুন।') : undefined}
          >
            {completing ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
            {onboarding.canComplete
              ? L('Mark onboarding complete', 'অনবোর্ডিং সম্পন্ন করুন')
              : L('Complete the remaining steps first', 'আগে বাকি ধাপগুলো সম্পন্ন করুন')}
          </button>
        ) : null}
      </section>

      <Dialog
        open={pendingSwitchStep !== null}
        onClose={() => {
          if (!switchingWithSave) setPendingSwitchStep(null);
        }}
        title={L('Save changes before switching steps?', 'ধাপ পরিবর্তনের আগে তথ্য সংরক্ষণ করবেন?')}
        description={L(
          'You have unsaved edits in the current setup step. Save them, discard them, or continue editing.',
          'বর্তমান সেটআপ ধাপে অসংরক্ষিত পরিবর্তন রয়েছে। সেগুলো সংরক্ষণ করুন, বাতিল করুন, অথবা সম্পাদনা চালিয়ে যান।',
        )}
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={switchingWithSave}
              onClick={() => setPendingSwitchStep(null)}
              className="ql-btn ql-btn-secondary min-h-11 text-[13.5px]"
            >
              {L('Continue editing', 'সম্পাদনা চালিয়ে যান')}
            </button>
            <button
              type="button"
              disabled={switchingWithSave}
              onClick={() => {
                if (pendingSwitchStep) {
                  const target = pendingSwitchStep;
                  setPendingSwitchStep(null);
                  commitStepChange(target);
                }
              }}
              className="ql-btn ql-btn-ghost min-h-11 text-[13.5px] text-ql-danger"
            >
              {L('Discard changes', 'পরিবর্তন বাতিল করুন')}
            </button>
            <button
              type="button"
              disabled={switchingWithSave}
              onClick={() => void handleSwitchSaveAndContinue()}
              className="ql-btn ql-btn-primary min-h-11 text-[13.5px]"
            >
              {switchingWithSave ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              {L('Save and continue', 'সংরক্ষণ করে এগিয়ে যান')}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-ql-ink-muted">
          {L(
            'Saving checks your inputs and keeps your progress intact before moving to the next step.',
            'পরবর্তী ধাপে যাওয়ার আগে সংরক্ষণ করলে আপনার তথ্য যাচাই ও সুরক্ষিত থাকবে।',
          )}
        </p>
      </Dialog>

      <ConfirmDialog
        open={confirmDiscardExitOpen}
        locale={vault.locale}
        tone="warning"
        title={L('Exit setup without saving?', 'সংরক্ষণ না করে সেটআপ থেকে বের হবেন?')}
        description={L(
          'Your latest edits could not be saved. If you exit now, unsaved changes on this step will be lost.',
          'আপনার সাম্প্রতিক পরিবর্তনগুলো সংরক্ষণ করা যায়নি। এখন বের হলে এই ধাপের অসংরক্ষিত পরিবর্তন হারিয়ে যাবে।',
        )}
        confirmLabel={L('Discard and exit', 'বাতিল করে বের হন')}
        cancelLabel={L('Continue editing', 'সম্পাদনা চালিয়ে যান')}
        onCancel={() => setConfirmDiscardExitOpen(false)}
        onConfirm={() => {
          setConfirmDiscardExitOpen(false);
          setStepDirty(false);
          navigate('/app');
        }}
      />
    </div>
  );
}

function CreateCompanyPage({
  onCreated,
  onCancel,
}: {
  onCreated?: () => void;
  onCancel?: () => void;
} = {}) {
  const auth = useAuth();
  const vault = usePreferences();
  const L = (en: string, bn: string): string => localized(vault.locale, en, bn);
  const organisationId = auth.activeMembership?.organisationId ?? auth.memberships[0]?.organisationId;
  const canCreate =
    Boolean(organisationId) &&
    Boolean(auth.user?.emailVerified) &&
    auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') &&
    (auth.activeMembership?.role === 'OWNER' || auth.activeMembership?.role === 'ADMIN');
  const [form, setForm] = useState(EMPTY_CREATE_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]): void =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!organisationId || !canCreate) return;
    setSaving(true);
    setError(null);
    setDetails(undefined);
    try {
      const resolvedPreset =
        form.coaSetupMode === 'INDUSTRY_PACK'
          ? form.industry
          : form.coaSetupMode === 'STANDARD_BD'
            ? 'STANDARD_BD'
            : 'NONE';
      const result = await setupApi.createCompany(organisationId, {
        legalName: form.legalName,
        tradeName: form.tradeName || null,
        entityType: form.entityType,
        industry: form.industry,
        reportingFramework: form.reportingFramework,
        tin: form.tin || null,
        bin: form.bin || null,
        rjscNo: form.rjscNo || null,
        address: form.address,
        phone: form.phone || null,
        email: form.email || null,
        coaPreset: resolvedPreset,
        autoActivateTaxPolicy: form.autoActivateTaxPolicy && resolvedPreset !== 'NONE',
      });
      await auth.refresh();
      await auth.selectCompany(result.company.id);
      onCreated?.();
      vault.publishToast({
        tone: 'success',
        title: L('Company created', 'কোম্পানি তৈরি হয়েছে'),
        message: L('Continue with the fiscal year, chart of accounts and opening balances.', 'চলমান থাকুন অর্থবছর, হিসাবের চার্ট ও উদ্বোধনী ব্যালেন্স দিয়ে।'),
      });
    } catch (caught) {
      setError(apiErrorMessage(caught, vault.locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto mt-6 max-w-4xl space-y-4">
      <section className="ql-card p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-ql border border-ql-border bg-ql-brand-soft text-ql-brand">
            <Building2 size={22} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-ql-ink">{L('Set up your company', 'আপনার কোম্পানি তৈরি করুন')}</h1>
            <p className="mt-2 text-[14px] leading-relaxed text-ql-ink-muted">
              {L(
                'Enter your company profile, tax registrations, and base chart of accounts to begin onboarding.',
                'অনবোর্ডিং শুরু করতে কোম্পানির প্রোফাইল, কর নিবন্ধন ও প্রাথমিক হিসাবের তালিকা দিন।',
              )}
            </p>
          </div>
        </div>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="ql-btn ql-btn-secondary mt-5 min-h-10 text-[13px]">
            <ArrowLeft size={15} aria-hidden="true" /> {L('Back to current company setup', 'বর্তমান কোম্পানি সেটআপে ফিরুন')}
          </button>
        ) : null}
      </section>

      {!canCreate ? (
        <section className="ql-card p-6">
          <Notice
            tone="warning"
            message={L(
              'Only a verified organisation owner or administrator can create a company. Ask an owner to grant the required access.',
              'শুধুমাত্র যাচাইকৃত প্রতিষ্ঠানের মালিক বা প্রশাসক নতুন কোম্পানি তৈরি করতে পারেন। প্রয়োজনীয় অনুমতির জন্য মালিককে বলুন।',
            )}
          />
        </section>
      ) : (
        <form onSubmit={submit} className="ql-card space-y-4 p-6 sm:p-8">
          {error ? <ErrorBanner message={error} details={details} locale={vault.locale} /> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={L('Legal name', 'আইনি নাম')} required>
              <input className={INPUT_CLASS} value={form.legalName} onChange={(event) => set('legalName', event.target.value)} required maxLength={200} disabled={saving} />
            </Field>
            <Field label={L('Trade name', 'বাণিজ্যিক নাম')}>
              <input className={INPUT_CLASS} value={form.tradeName} onChange={(event) => set('tradeName', event.target.value)} maxLength={200} disabled={saving} />
            </Field>
            <Field label={L('Entity type', 'প্রতিষ্ঠানের ধরন')} required>
              <select className={SELECT_CLASS} value={form.entityType} onChange={(event) => set('entityType', event.target.value)} disabled={saving}>
                {ENTITY_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localizedOption(option.value, option.label, vault.locale, ENTITY_TYPE_BN)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Industry', 'খাত / শিল্প')} required>
              <select className={SELECT_CLASS} value={form.industry} onChange={(event) => set('industry', event.target.value)} disabled={saving}>
                {INDUSTRY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localizedOption(option.value, option.label, vault.locale, INDUSTRY_BN)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Reporting framework', 'হিসাব প্রতিবেদন কাঠামো')} required>
              <select className={SELECT_CLASS} value={form.reportingFramework} onChange={(event) => set('reportingFramework', event.target.value)} disabled={saving}>
                {REPORTING_FRAMEWORK_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localizedOption(option.value, option.label, vault.locale, REPORTING_FRAMEWORK_BN)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('RJSC number', 'আরজেএসসি নিবন্ধন নম্বর')} hint={L('Optional if not registered yet.', 'নিবন্ধিত না হলে ঐচ্ছিক।')}>
              <input className={INPUT_CLASS} value={form.rjscNo} onChange={(event) => set('rjscNo', event.target.value)} maxLength={64} disabled={saving} />
            </Field>
            <Field label={L('TIN', 'টিআইএন (TIN)')} hint={L('Optional if not registered yet. Format check helps catch entry typos.', 'নিবন্ধিত না হলে ঐচ্ছিক। ফরম্যাট যাচাই ভুল এড়াতে সাহায্য করে।')}>
              <input className={INPUT_CLASS} value={form.tin} onChange={(event) => set('tin', event.target.value)} maxLength={32} disabled={saving} inputMode="numeric" />
            </Field>
            <Field label={L('BIN', 'বিআইএন (VAT BIN)')} hint={L('Optional if not registered yet. Format check helps catch entry typos.', 'নিবন্ধিত না হলে ঐচ্ছিক। ফরম্যাট যাচাই ভুল এড়াতে সাহায্য করে।')}>
              <input className={INPUT_CLASS} value={form.bin} onChange={(event) => set('bin', event.target.value)} maxLength={32} disabled={saving} />
            </Field>
            <Field label={L('Registered address', 'নিবন্ধিত ঠিকানা')} required>
              <textarea className={TEXTAREA_CLASS} value={form.address} onChange={(event) => set('address', event.target.value)} required maxLength={500} disabled={saving} />
            </Field>
            <div className="grid gap-4">
              <Field label={L('Contact phone', 'যোগাযোগের ফোন')} hint={L('At least one of phone or email is required.', 'ফোন বা ইমেইলের অন্তত একটি আবশ্যক।')}>
                <input className={INPUT_CLASS} value={form.phone} onChange={(event) => set('phone', event.target.value)} maxLength={32} disabled={saving} />
              </Field>
              <Field label={L('Contact email', 'যোগাযোগের ইমেইল')}>
                <input className={INPUT_CLASS} type="email" value={form.email} onChange={(event) => set('email', event.target.value)} maxLength={320} disabled={saving} />
              </Field>
            </div>
            <Field
              label={L('Chart of Accounts starter pack', 'চার্ট অব অ্যাকাউন্টস স্টার্টার প্যাক')}
              hint={L('You can edit any row or import your own CSV/XLSX later.', 'পরে যেকোনো সারি পরিবর্তন বা নিজস্ব CSV/XLSX ইমপোর্ট করতে পারবেন।')}
            >
              <select
                className={SELECT_CLASS}
                value={form.coaSetupMode}
                onChange={(event) => set('coaSetupMode', event.target.value as 'INDUSTRY_PACK' | 'STANDARD_BD' | 'NONE')}
                disabled={saving}
              >
                <option value="INDUSTRY_PACK">
                  {L('Pre-load industry-tailored Bangladesh IFRS + Mushak COA (Recommended)', 'খাত-অনুযায়ী বাংলাদেশ IFRS + মূসক COA প্রিলোড (সুপারিশকৃত)')}
                </option>
                <option value="STANDARD_BD">
                  {L('Pre-load Standard Core Bangladesh COA pack', 'স্ট্যান্ডার্ড বাংলাদেশ কোর COA প্রিলোড')}
                </option>
                <option value="NONE">
                  {L('Start empty (I will import my own CSV/XLSX chart of accounts)', 'খালি শুরু করুন (আমি নিজস্ব CSV/XLSX ইমপোর্ট করব)')}
                </option>
              </select>
            </Field>
            <div className="flex items-end">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-3 text-[13px] text-ql-ink">
                <input
                  type="checkbox"
                  checked={form.autoActivateTaxPolicy && form.coaSetupMode !== 'NONE'}
                  disabled={saving || form.coaSetupMode === 'NONE'}
                  onChange={(event) => set('autoActivateTaxPolicy', event.target.checked)}
                  className="mt-1 h-4 w-4 accent-ql-brand"
                />
                <span>
                  <strong className="block font-semibold">
                    {L('Auto-sync NBR Tax & VAT Rates (15%/7.5%/5% VAT, VDS & TDS)', 'সর্বশেষ এনবিআর কর ও ভ্যাট হার স্বয়ংক্রিয়ভাবে সক্রিয় করুন')}
                  </strong>
                  <span className="mt-0.5 block text-[12px] text-ql-ink-muted">
                    {L(
                      'Links 1140 Input VAT, 2120 Output VAT, 2130 VDS & 2140 TDS automatically so invoicing works immediately.',
                      'ইনপুট/আউটপুট ভ্যাট, ভিডিএস ও টিডিএস হিসাব স্বয়ংক্রিয়ভাবে যুক্ত হয়ে তাৎক্ষণিক পোস্টিং প্রস্তুত থাকে।',
                    )}
                  </span>
                </span>
              </label>
            </div>
          </div>
          <Notice
            message={L(
              'Your workspace uses BDT as its base currency and Asia/Dhaka time zone. Registration IDs (TIN, BIN, RJSC) are checked for format to prevent typos.',
              'আপনার ওয়ার্কস্পেস মূল মুদ্রা হিসেবে BDT এবং সময় অঞ্চল Asia/Dhaka ব্যবহার করে। ভুল এড়াতে নিবন্ধন নম্বরগুলো (TIN, BIN, RJSC) যাচাই করা হয়।',
            )}
          />
          <button type="submit" disabled={saving} className="ql-btn ql-btn-primary min-h-11 text-[14px]">
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Building2 size={16} aria-hidden="true" />}
            {L('Create company and start onboarding', 'কোম্পানি তৈরি করুন ও অনবোর্ডিং শুরু করুন')}
          </button>
        </form>
      )}
    </div>
  );
}
