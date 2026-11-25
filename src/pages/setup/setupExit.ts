import { localized, type Locale } from '../../core/i18n';
import type { CompanyProfile } from '../../setup/api';

export interface SetupStepHandle {
  isDirty: () => boolean;
  save: () => Promise<boolean>;
}

export interface CompanyProfileFormState {
  legalName: string;
  tradeName: string;
  entityType: string;
  industry: string;
  reportingFramework: string;
  tin: string;
  bin: string;
  rjscNo: string;
  address: string;
  phone: string;
  email: string;
}

export type CompanyProfileFieldKey = 'legalName' | 'address' | 'phone' | 'email';

export interface CompanyProfileValidationResult {
  valid: boolean;
  firstInvalidField: CompanyProfileFieldKey | null;
  fieldErrors: Partial<Record<CompanyProfileFieldKey, string>>;
  summary: string | null;
}

export function profileToFormState(profile: CompanyProfile): CompanyProfileFormState {
  return {
    legalName: profile.legalName,
    tradeName: profile.tradeName ?? '',
    entityType: profile.entityType ?? 'PRIVATE_LIMITED',
    industry: profile.industry ?? 'TRADING_DISTRIBUTION',
    reportingFramework: profile.reportingFramework ?? 'IFRS_FOR_SMES_BFRS',
    tin: profile.tin ?? '',
    bin: profile.bin ?? '',
    rjscNo: profile.rjscNo ?? '',
    address: profile.address ?? '',
    phone: profile.phone ?? '',
    email: profile.email ?? '',
  };
}

export function isCompanyProfileDirty(
  profile: CompanyProfile,
  form: CompanyProfileFormState,
): boolean {
  const baseline = profileToFormState(profile);
  return (
    form.legalName !== baseline.legalName ||
    form.tradeName !== baseline.tradeName ||
    form.entityType !== baseline.entityType ||
    form.industry !== baseline.industry ||
    form.reportingFramework !== baseline.reportingFramework ||
    form.tin !== baseline.tin ||
    form.bin !== baseline.bin ||
    form.rjscNo !== baseline.rjscNo ||
    form.address !== baseline.address ||
    form.phone !== baseline.phone ||
    form.email !== baseline.email
  );
}

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCompanyProfileForm(
  form: CompanyProfileFormState,
  locale: Locale,
): CompanyProfileValidationResult {
  const fieldErrors: Partial<Record<CompanyProfileFieldKey, string>> = {};
  let firstInvalidField: CompanyProfileFieldKey | null = null;

  const recordError = (field: CompanyProfileFieldKey, en: string, bn: string): void => {
    if (!fieldErrors[field]) {
      fieldErrors[field] = localized(locale, en, bn);
    }
    if (!firstInvalidField) {
      firstInvalidField = field;
    }
  };

  if (!form.legalName.trim()) {
    recordError('legalName', 'Legal name is required.', 'আইনি নাম আবশ্যক।');
  }
  if (!form.address.trim()) {
    recordError('address', 'Registered address is required.', 'নিবন্ধিত ঠিকানা আবশ্যক।');
  }
  const hasPhone = form.phone.trim().length > 0;
  const trimmedEmail = form.email.trim();
  const hasEmail = trimmedEmail.length > 0;
  if (!hasPhone && !hasEmail) {
    recordError(
      'phone',
      'Enter at least a contact phone or email.',
      'যোগাযোগের ফোন বা ইমেইলের অন্তত একটি দিন।',
    );
  }
  if (hasEmail && !SIMPLE_EMAIL_PATTERN.test(trimmedEmail)) {
    recordError(
      'email',
      'Enter a valid contact email address.',
      'একটি বৈধ যোগাযোগের ইমেইল দিন।',
    );
  }

  if (!firstInvalidField) {
    return { valid: true, firstInvalidField: null, fieldErrors: {}, summary: null };
  }

  return {
    valid: false,
    firstInvalidField,
    fieldErrors,
    summary:
      fieldErrors[firstInvalidField] ??
      localized(
        locale,
        'Review the highlighted company profile fields before continuing.',
        'এগিয়ে যাওয়ার আগে চিহ্নিত কোম্পানির তথ্যগুলো যাচাই করুন।',
      ),
  };
}

export async function coordinateSetupExit(
  handle: SetupStepHandle | null,
): Promise<'EXITED_CLEAN' | 'SAVED_AND_EXITED' | 'BLOCKED'> {
  if (!handle || !handle.isDirty()) {
    return 'EXITED_CLEAN';
  }
  const saved = await handle.save();
  return saved ? 'SAVED_AND_EXITED' : 'BLOCKED';
}
