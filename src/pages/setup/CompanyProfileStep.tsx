import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Save } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import {
  apiErrorMessage,
  ENTITY_TYPE_BN,
  ErrorBanner,
  Field,
  INDUSTRY_BN,
  INPUT_CLASS,
  localizedOption,
  Notice,
  REPORTING_FRAMEWORK_BN,
  SELECT_CLASS,
  setupEnumLabel,
  TEXTAREA_CLASS,
} from './setupUi';
import {
  ENTITY_TYPE_OPTIONS,
  INDUSTRY_OPTIONS,
  REPORTING_FRAMEWORK_OPTIONS,
  setupApi,
  type CompanyProfile,
} from '../../setup/api';

export default function CompanyProfileStep({
  profile,
  canManage,
  onSaved,
}: {
  profile: CompanyProfile;
  canManage: boolean;
  onSaved: () => Promise<void>;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);

  const [form, setForm] = useState({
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
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setForm({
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
    });
  }, [profile]);

  const set = (key: keyof typeof form, value: string): void => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canManage) return;
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      await setupApi.updateProfile(profile.id, {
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
      });
      setNotice(L('Company profile saved cleanly.', 'কোম্পানি প্রোফাইল সংরক্ষিত হয়েছে।'));
      await onSaved();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
            {L('Company profile', 'কোম্পানি প্রোফাইল')}
          </h2>
          <p className="mt-1 text-[13px] text-ql-ink-muted">
            {L(
              'Set up your company name, registration details, and accounting framework. You can update optional registration numbers anytime as your business grows.',
              'আপনার কোম্পানির নাম, নিবন্ধন তথ্য এবং হিসাব কাঠামো নির্ধারণ করুন। ব্যবসার প্রসারের সাথে ঐচ্ছিক নিবন্ধন নম্বর যেকোনো সময় আপডেট করা যাবে।',
            )}
          </p>
        </div>
        {!canManage ? (
          <Notice
            message={L('You have view-only access to company profile settings.', 'আপনার শুধুমাত্র কোম্পানি প্রোফাইল দেখার অনুমতি রয়েছে।')}
            tone="warning"
          />
        ) : null}
      </div>

      {error ? <ErrorBanner message={error} details={details} locale={locale} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Field label={L('Legal name', 'আইনি নাম')} required>
          <input className={INPUT_CLASS} value={form.legalName} onChange={(event) => set('legalName', event.target.value)} required disabled={!canManage || saving} maxLength={200} />
        </Field>
        <Field label={L('Trade name', 'বাণিজ্যিক নাম')}>
          <input className={INPUT_CLASS} value={form.tradeName} onChange={(event) => set('tradeName', event.target.value)} disabled={!canManage || saving} maxLength={200} />
        </Field>
        <Field label={L('Entity type', 'প্রতিষ্ঠানের ধরন')} required>
          <select className={SELECT_CLASS} value={form.entityType} onChange={(event) => set('entityType', event.target.value)} disabled={!canManage || saving}>
            {ENTITY_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {localizedOption(option.value, option.label, locale, ENTITY_TYPE_BN)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={L('Industry', 'খাত / শিল্প')} required>
          <select className={SELECT_CLASS} value={form.industry} onChange={(event) => set('industry', event.target.value)} disabled={!canManage || saving}>
            {INDUSTRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {localizedOption(option.value, option.label, locale, INDUSTRY_BN)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={L('Reporting framework', 'হিসাব প্রতিবেদন কাঠামো')} required>
          <select className={SELECT_CLASS} value={form.reportingFramework} onChange={(event) => set('reportingFramework', event.target.value)} disabled={!canManage || saving}>
            {REPORTING_FRAMEWORK_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {localizedOption(option.value, option.label, locale, REPORTING_FRAMEWORK_BN)}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={L('RJSC registration number', 'আরজেএসসি নিবন্ধন নম্বর')}
          hint={L('Optional. Leave blank if the company is not registered yet.', 'ঐচ্ছিক। কোম্পানি নিবন্ধিত না হলে খালি রাখুন।')}
        >
          <input className={INPUT_CLASS} value={form.rjscNo} onChange={(event) => set('rjscNo', event.target.value)} disabled={!canManage || saving} maxLength={64} />
        </Field>
        <Field
          label={L('TIN', 'টিআইএন (TIN)')}
          hint={L('Optional 9–12 digit tax identification number.', 'ঐচ্ছিক ৯–১২ সংখ্যার কর শনাক্তকরণ নম্বর।')}
        >
          <input className={INPUT_CLASS} value={form.tin} onChange={(event) => set('tin', event.target.value)} disabled={!canManage || saving} maxLength={32} inputMode="numeric" />
        </Field>
        <Field
          label={L('BIN', 'বিআইএন (VAT BIN)')}
          hint={L('Optional 9-digit VAT BIN (with optional 4-digit unit code).', 'ঐচ্ছিক ৯ সংখ্যার ভ্যাট বিআইএন (ঐচ্ছিক ৪ সংখ্যার ইউনিট কোডসহ)।')}
        >
          <input className={INPUT_CLASS} value={form.bin} onChange={(event) => set('bin', event.target.value)} disabled={!canManage || saving} maxLength={32} />
        </Field>
        <Field label={L('Registered address', 'নিবন্ধিত ঠিকানা')} required>
          <textarea className={TEXTAREA_CLASS} value={form.address} onChange={(event) => set('address', event.target.value)} required disabled={!canManage || saving} maxLength={500} />
        </Field>
        <div className="grid gap-4">
          <Field
            label={L('Contact phone', 'যোগাযোগের ফোন')}
            hint={L('At least one of phone or email is required.', 'ফোন বা ইমেইলের অন্তত একটি আবশ্যক।')}
          >
            <input className={INPUT_CLASS} value={form.phone} onChange={(event) => set('phone', event.target.value)} disabled={!canManage || saving} maxLength={32} />
          </Field>
          <Field label={L('Contact email', 'যোগাযোগের ইমেইল')}>
            <input className={INPUT_CLASS} type="email" value={form.email} onChange={(event) => set('email', event.target.value)} disabled={!canManage || saving} maxLength={320} />
          </Field>
        </div>
      </div>

      <dl className="grid gap-3 rounded-ql border border-ql-border bg-ql-surface-muted p-4 text-[13px] sm:grid-cols-3">
        <div>
          <dt className="text-ql-ink-muted">{L('Base currency', 'মূল মুদ্রা')}</dt>
          <dd className="mt-1 font-semibold text-ql-ink">{profile.baseCurrency}</dd>
        </div>
        <div>
          <dt className="text-ql-ink-muted">{L('Time zone', 'সময় অঞ্চল')}</dt>
          <dd className="mt-1 font-semibold text-ql-ink">{profile.timezone}</dd>
        </div>
        <div>
          <dt className="text-ql-ink-muted">{L('Status', 'অবস্থা')}</dt>
          <dd className="mt-1 font-semibold text-ql-ink">{setupEnumLabel(profile.status, locale)}</dd>
        </div>
      </dl>

      {canManage ? (
        <button type="submit" disabled={saving} className="ql-btn ql-btn-primary min-h-11 text-[14px]">
          {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          {L('Save company identity', 'কোম্পানি পরিচয় সংরক্ষণ করুন')}
        </button>
      ) : null}
    </form>
  );
}
