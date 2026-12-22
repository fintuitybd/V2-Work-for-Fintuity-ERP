import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { usePreferences } from '../../preferences/AppPreferences';
import { setupApi, type OnboardingStatus } from '../../setup/api';
import BankAccountsStep from './BankAccountsStep';
import CompanySettingsStep from './CompanySettingsStep';
import { CreateCompanyPage } from './CreateCompanyPage';
import { coordinateSetupExit, type SetupStepHandle } from './setupExit';
import { apiErrorMessage, ErrorBanner } from './setupUi';
import { SetupWizardActions } from './SetupWizardActions';
import { SetupWizardNavigation } from './SetupWizardNavigation';

export default function CompanySetupPage() {
  const auth = useAuth();
  const vault = usePreferences();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const taxView = pathname === '/app/settings/tax';
  const integrationsView = pathname === '/app/settings/integrations';
  const [searchParams] = useSearchParams();
  const L = useCallback((en: string, bn: string): string => localized(vault.locale, en, bn), [vault.locale]);
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const workspace = useQuery({
    queryKey: ['settings', companyId, 'company-setup'],
    enabled: !!companyId && !auth.demoMode,
    queryFn: async () => {
      const [onboarding, profile, fiscal, accounts, batches, bank, settings] = await Promise.all([
        setupApi.onboarding(companyId),
        setupApi.profile(companyId),
        setupApi.fiscalYears(companyId),
        setupApi.accounts(companyId, { includeInactive: true }),
        setupApi.openingBatches(companyId),
        setupApi.bankAccounts(companyId),
        setupApi.settings(companyId),
      ]);
      return {
        onboarding: onboarding.onboarding,
        profile: profile.company,
        fiscalYears: fiscal.fiscalYears,
        accounts: accounts.accounts,
        batches: batches.batches,
        bankAccounts: bank.bankAccounts,
        settings: settings.settings,
      };
    },
  });
  const {
    onboarding,
    profile,
    fiscalYears = [],
    accounts = [],
    batches = [],
    bankAccounts = [],
    settings,
  } = workspace.data ?? {};
  const loading = workspace.isPending;
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<OnboardingStatus['currentStep']>('COMPANY');
  const [completing, setCompleting] = useState(false);
  const stepHandleRef = useRef<SetupStepHandle | null>(null);
  const [stepDirty, setStepDirty] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [exitBlockedError, setExitBlockedError] = useState(false);
  const [confirmDiscardExitOpen, setConfirmDiscardExitOpen] = useState(false);
  const [pendingSwitchStep, setPendingSwitchStep] = useState<OnboardingStatus['currentStep'] | null>(null);
  const [switchingWithSave, setSwitchingWithSave] = useState(false);

  const initialStep = onboarding?.currentStep;
  const legacyStep = searchParams.get('step');
  useEffect(() => {
    const allowed = ['COMPANY', 'FISCAL_YEAR', 'CHART_OF_ACCOUNTS', 'OPENING_BALANCES', 'BANK_ACCOUNTS', 'SETTINGS'];
    if (taxView) setStep('SETTINGS');
    else if (integrationsView) setStep('BANK_ACCOUNTS');
    else if (legacyStep && allowed.includes(legacyStep)) setStep(legacyStep as OnboardingStatus['currentStep']);
    else if (initialStep) setStep(initialStep);
  }, [companyId, initialStep, integrationsView, legacyStep, taxView]);

  const refetch = workspace.refetch;
  const refresh = useCallback(async (): Promise<void> => {
    await refetch();
  }, [refetch]);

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
      fiscalYears.flatMap((year) => year.periods).sort((left, right) => left.startDate.localeCompare(right.startDate)),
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
      await setupApi.completeOnboarding(company.id);
      await refresh();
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
        <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">
          {L('Company setup', 'কোম্পানি সেটআপ')}
        </h2>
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
        {workspace.error ? (
          <div className="mt-3">
            <ErrorBanner message={apiErrorMessage(workspace.error, vault.locale)} locale={vault.locale} />
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => void refresh()}
          className="ql-btn ql-btn-secondary mt-4 min-h-11 text-[14px]"
        >
          <RefreshCw size={15} aria-hidden="true" /> {L('Try again', 'আবার চেষ্টা করুন')}
        </button>
      </section>
    );
  }

  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');
  if (taxView) {
    return (
      <section className="ql-card p-4">
        <CompanySettingsStep
          companyId={company.id}
          settings={settings}
          fiscalYears={fiscalYears}
          canManage={canManageSettings}
          onChanged={refresh}
          onDirtyChange={setStepDirty}
        />
      </section>
    );
  }
  if (integrationsView) {
    return (
      <section className="ql-card p-4">
        <BankAccountsStep
          companyId={company.id}
          accounts={accounts}
          bankAccounts={bankAccounts}
          canManage={canManageSettings}
          onChanged={refresh}
          onDirtyChange={setStepDirty}
        />
      </section>
    );
  }
  const canManageMasters = auth.hasCompanyPermission('MANAGE_MASTERS_AND_COA');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const percentText = formatCount(onboarding.percent, vault.numeralScript);

  const completedStepsCount = onboarding.steps.filter((s) => s.complete).length;

  return (
    <div className="space-y-5">
      <SetupWizardNavigation
        L={L}
        accounts={accounts}
        bankAccounts={bankAccounts}
        batches={batches}
        canManageMasters={canManageMasters}
        canManageSettings={canManageSettings}
        canPost={canPost}
        chooseStep={chooseStep}
        completedStepsCount={completedStepsCount}
        error={error}
        exitBlockedError={exitBlockedError}
        exiting={exiting}
        fiscalYears={fiscalYears}
        handleSaveAndExit={handleSaveAndExit}
        onboarding={onboarding}
        percentText={percentText}
        periods={periods}
        profile={profile}
        refresh={refresh}
        searchParams={searchParams}
        setConfirmDiscardExitOpen={setConfirmDiscardExitOpen}
        setStepDirty={setStepDirty}
        settings={settings}
        step={step}
        stepDirty={stepDirty}
        stepHandleRef={stepHandleRef}
        vault={vault}
      />

      <SetupWizardActions
        L={L}
        commitStepChange={commitStepChange}
        complete={complete}
        completing={completing}
        confirmDiscardExitOpen={confirmDiscardExitOpen}
        handleSwitchSaveAndContinue={handleSwitchSaveAndContinue}
        navigate={navigate}
        onboarding={onboarding}
        pendingSwitchStep={pendingSwitchStep}
        setConfirmDiscardExitOpen={setConfirmDiscardExitOpen}
        setPendingSwitchStep={setPendingSwitchStep}
        setStepDirty={setStepDirty}
        switchingWithSave={switchingWithSave}
        vault={vault}
      />
    </div>
  );
}
