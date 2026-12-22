import { ArrowLeft, Building2, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { ENTITY_TYPE_OPTIONS, INDUSTRY_OPTIONS, REPORTING_FRAMEWORK_OPTIONS, setupApi } from '../../setup/api';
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

export function CreateCompanyPage({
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
        message: L(
          'Continue with the fiscal year, chart of accounts and opening balances.',
          'চলমান থাকুন অর্থবছর, হিসাবের চার্ট ও উদ্বোধনী ব্যালেন্স দিয়ে।',
        ),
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
            <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-ql-ink">
              {L('Set up your company', 'আপনার কোম্পানি তৈরি করুন')}
            </h1>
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
            <ArrowLeft size={15} aria-hidden="true" />{' '}
            {L('Back to current company setup', 'বর্তমান কোম্পানি সেটআপে ফিরুন')}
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
              <input
                className={INPUT_CLASS}
                value={form.legalName}
                onChange={(event) => set('legalName', event.target.value)}
                required
                maxLength={200}
                disabled={saving}
              />
            </Field>
            <Field label={L('Trade name', 'বাণিজ্যিক নাম')}>
              <input
                className={INPUT_CLASS}
                value={form.tradeName}
                onChange={(event) => set('tradeName', event.target.value)}
                maxLength={200}
                disabled={saving}
              />
            </Field>
            <Field label={L('Entity type', 'প্রতিষ্ঠানের ধরন')} required>
              <select
                className={SELECT_CLASS}
                value={form.entityType}
                onChange={(event) => set('entityType', event.target.value)}
                disabled={saving}
              >
                {ENTITY_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localizedOption(option.value, option.label, vault.locale, ENTITY_TYPE_BN)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Industry', 'খাত / শিল্প')} required>
              <select
                className={SELECT_CLASS}
                value={form.industry}
                onChange={(event) => set('industry', event.target.value)}
                disabled={saving}
              >
                {INDUSTRY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localizedOption(option.value, option.label, vault.locale, INDUSTRY_BN)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={L('Reporting framework', 'হিসাব প্রতিবেদন কাঠামো')} required>
              <select
                className={SELECT_CLASS}
                value={form.reportingFramework}
                onChange={(event) => set('reportingFramework', event.target.value)}
                disabled={saving}
              >
                {REPORTING_FRAMEWORK_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localizedOption(option.value, option.label, vault.locale, REPORTING_FRAMEWORK_BN)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={L('RJSC number', 'আরজেএসসি নিবন্ধন নম্বর')}
              hint={L('Optional if not registered yet.', 'নিবন্ধিত না হলে ঐচ্ছিক।')}
            >
              <input
                className={INPUT_CLASS}
                value={form.rjscNo}
                onChange={(event) => set('rjscNo', event.target.value)}
                maxLength={64}
                disabled={saving}
              />
            </Field>
            <Field
              label={L('TIN', 'টিআইএন (TIN)')}
              hint={L(
                'Optional if not registered yet. Format check helps catch entry typos.',
                'নিবন্ধিত না হলে ঐচ্ছিক। ফরম্যাট যাচাই ভুল এড়াতে সাহায্য করে।',
              )}
            >
              <input
                className={INPUT_CLASS}
                value={form.tin}
                onChange={(event) => set('tin', event.target.value)}
                maxLength={32}
                disabled={saving}
                inputMode="numeric"
              />
            </Field>
            <Field
              label={L('BIN', 'বিআইএন (VAT BIN)')}
              hint={L(
                'Optional if not registered yet. Format check helps catch entry typos.',
                'নিবন্ধিত না হলে ঐচ্ছিক। ফরম্যাট যাচাই ভুল এড়াতে সাহায্য করে।',
              )}
            >
              <input
                className={INPUT_CLASS}
                value={form.bin}
                onChange={(event) => set('bin', event.target.value)}
                maxLength={32}
                disabled={saving}
              />
            </Field>
            <Field label={L('Registered address', 'নিবন্ধিত ঠিকানা')} required>
              <textarea
                className={TEXTAREA_CLASS}
                value={form.address}
                onChange={(event) => set('address', event.target.value)}
                required
                maxLength={500}
                disabled={saving}
              />
            </Field>
            <div className="grid gap-4">
              <Field
                label={L('Contact phone', 'যোগাযোগের ফোন')}
                hint={L('At least one of phone or email is required.', 'ফোন বা ইমেইলের অন্তত একটি আবশ্যক।')}
              >
                <input
                  className={INPUT_CLASS}
                  value={form.phone}
                  onChange={(event) => set('phone', event.target.value)}
                  maxLength={32}
                  disabled={saving}
                />
              </Field>
              <Field label={L('Contact email', 'যোগাযোগের ইমেইল')}>
                <input
                  className={INPUT_CLASS}
                  type="email"
                  value={form.email}
                  onChange={(event) => set('email', event.target.value)}
                  maxLength={320}
                  disabled={saving}
                />
              </Field>
            </div>
            <Field
              label={L('Chart of Accounts starter pack', 'চার্ট অব অ্যাকাউন্টস স্টার্টার প্যাক')}
              hint={L(
                'You can edit any row or import your own CSV/XLSX later.',
                'পরে যেকোনো সারি পরিবর্তন বা নিজস্ব CSV/XLSX ইমপোর্ট করতে পারবেন।',
              )}
            >
              <select
                className={SELECT_CLASS}
                value={form.coaSetupMode}
                onChange={(event) =>
                  set('coaSetupMode', event.target.value as 'INDUSTRY_PACK' | 'STANDARD_BD' | 'NONE')
                }
                disabled={saving}
              >
                <option value="INDUSTRY_PACK">
                  {L(
                    'Pre-load industry-tailored Bangladesh IFRS + Mushak COA (Recommended)',
                    'খাত-অনুযায়ী বাংলাদেশ IFRS + মূসক COA প্রিলোড (সুপারিশকৃত)',
                  )}
                </option>
                <option value="STANDARD_BD">
                  {L('Pre-load Standard Core Bangladesh COA pack', 'স্ট্যান্ডার্ড বাংলাদেশ কোর COA প্রিলোড')}
                </option>
                <option value="NONE">
                  {L(
                    'Start empty (I will import my own CSV/XLSX chart of accounts)',
                    'খালি শুরু করুন (আমি নিজস্ব CSV/XLSX ইমপোর্ট করব)',
                  )}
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
                    {L(
                      'Auto-sync NBR Tax & VAT Rates (15%/7.5%/5% VAT, VDS & TDS)',
                      'সর্বশেষ এনবিআর কর ও ভ্যাট হার স্বয়ংক্রিয়ভাবে সক্রিয় করুন',
                    )}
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
            {saving ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Building2 size={16} aria-hidden="true" />
            )}
            {L('Create company and start onboarding', 'কোম্পানি তৈরি করুন ও অনবোর্ডিং শুরু করুন')}
          </button>
        </form>
      )}
    </div>
  );
}
