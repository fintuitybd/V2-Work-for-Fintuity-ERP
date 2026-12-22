import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import { type OnboardingStatus } from '../../setup/api';

type Props = {
  L: (en: string, bn: string) => string;
  commitStepChange: (next: OnboardingStatus['currentStep']) => void;
  complete: () => Promise<void>;
  completing: boolean;
  confirmDiscardExitOpen: boolean;
  handleSwitchSaveAndContinue: () => Promise<void>;
  navigate: import('../../../node_modules/react-router-dom/dist/index').NavigateFunction;
  onboarding: OnboardingStatus;
  pendingSwitchStep: import('../../setup/api').OnboardingStepKey | null;
  setConfirmDiscardExitOpen: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  setPendingSwitchStep: import('react').Dispatch<
    import('react').SetStateAction<import('../../setup/api').OnboardingStepKey | null>
  >;
  setStepDirty: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  switchingWithSave: boolean;
  vault: import('../../preferences/AppPreferences').AppPreferencesValue;
};

export function SetupWizardActions({
  L,
  commitStepChange,
  complete,
  completing,
  confirmDiscardExitOpen,
  handleSwitchSaveAndContinue,
  navigate,
  onboarding,
  pendingSwitchStep,
  setConfirmDiscardExitOpen,
  setPendingSwitchStep,
  setStepDirty,
  switchingWithSave,
  vault,
}: Props) {
  return (
    <>
      <section className="ql-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="flex items-center gap-1.5 text-[14px] font-semibold text-ql-ink">
            <ShieldCheck size={16} className="text-ql-success" aria-hidden="true" />
            {onboarding.completedAt
              ? L('Onboarding completed', 'অনবোর্ডিং সম্পন্ন')
              : L('Complete the company setup', 'কোম্পানি সেটআপ সম্পূর্ণ করুন')}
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
            title={
              !onboarding.canComplete
                ? L('Finish all incomplete steps first.', 'প্রথমে অসম্পূর্ণ ধাপগুলো শেষ করুন।')
                : undefined
            }
          >
            {completing ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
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
    </>
  );
}
