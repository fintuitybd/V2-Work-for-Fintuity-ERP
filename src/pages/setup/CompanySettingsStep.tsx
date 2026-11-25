import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Loader2, Save } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { NbrTaxScheduleSection } from '../../components/tax/NbrTaxScheduleSection';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import {
  DOCUMENT_TYPE_LABELS,
  REPORTING_FRAMEWORK_OPTIONS,
  setupApi,
  type CompanySettings,
  type FiscalYear,
} from '../../setup/api';
import {
  apiErrorMessage,
  DOCUMENT_TYPE_BN,
  ErrorBanner,
  Field,
  INPUT_CLASS,
  localizedOption,
  Notice,
  poishaToBdtString,
  REPORTING_FRAMEWORK_BN,
  SELECT_CLASS,
  TEXTAREA_CLASS,
} from './setupUi';
import type { SetupStepHandle } from './setupExit';

const VAT_STATUS_OPTIONS = [
  { value: '', labelEn: 'Not decided', labelBn: 'সিদ্ধান্ত হয়নি' },
  { value: 'VAT_REGISTERED_15', labelEn: 'VAT registered', labelBn: 'ভ্যাট নিবন্ধিত' },
  { value: 'TURNOVER_TAX_ENLISTED', labelEn: 'Turnover-tax enlisted', labelBn: 'টার্নওভার কর তালিকাভুক্ত' },
  { value: 'EXEMPT', labelEn: 'Exempt', labelBn: 'অব্যাহতিপ্রাপ্ত' },
  { value: 'STARTUP_RELIEF', labelEn: 'Startup relief', labelBn: 'স্টার্টআপ অব্যাহতি' },
  { value: 'NOT_REGISTERED', labelEn: 'Not registered yet', labelBn: 'এখনও নিবন্ধিত নয়' },
];

const FILING_FREQUENCY_OPTIONS = [
  { value: 'MONTHLY', labelEn: 'Monthly', labelBn: 'মাসিক' },
  { value: 'QUARTERLY', labelEn: 'Quarterly', labelBn: 'ত্রৈমাসিক' },
  { value: 'ANNUAL', labelEn: 'Annual', labelBn: 'বার্ষিক' },
  { value: 'NOT_APPLICABLE', labelEn: 'Not applicable / not decided', labelBn: 'প্রযোজ্য নয় / সিদ্ধান্ত হয়নি' },
];

const CompanySettingsStep = forwardRef<
  SetupStepHandle,
  {
    companyId: string;
    settings: CompanySettings;
    fiscalYears: FiscalYear[];
    canManage: boolean;
    onChanged: () => Promise<void>;
    onDirtyChange?: (dirty: boolean) => void;
  }
>(function CompanySettingsStep({ companyId, settings, fiscalYears, canManage, onChanged, onDirtyChange }, ref) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const latestFiscalYear = fiscalYears[0] ?? null;
  const sequencesForYear = useMemo(
    () => settings.numberSequences.filter((sequence) => sequence.fiscalYearId === latestFiscalYear?.id),
    [settings.numberSequences, latestFiscalYear?.id],
  );

  const baselineForm = useMemo(
    () => ({
      language: settings.language,
      reportingFramework: settings.reportingFramework ?? 'IFRS_FOR_SMES_BFRS',
      highValue: poishaToBdtString(settings.approvalThresholds.highValuePoisha),
      payment: poishaToBdtString(settings.approvalThresholds.paymentPoisha),
      vatStatus: settings.tax.vatStatus ?? '',
      filingFrequency: settings.tax.filingFrequency,
      withholdingEntity: settings.tax.withholdingEntity,
      notes: settings.tax.notes,
    }),
    [settings],
  );

  const baselineSequences = useMemo(
    () =>
      sequencesForYear.map((sequence) => ({
        docType: sequence.docType,
        prefix: sequence.prefix,
        nextValue: sequence.nextValue,
        pad: sequence.pad,
      })),
    [sequencesForYear],
  );

  const [form, setForm] = useState(baselineForm);
  const [sequences, setSequences] = useState(baselineSequences);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setForm(baselineForm);
    setSequences(baselineSequences);
  }, [baselineForm, baselineSequences]);

  const isDirty = useMemo(() => {
    if (!canManage) return false;
    if (
      form.language !== baselineForm.language ||
      form.reportingFramework !== baselineForm.reportingFramework ||
      form.highValue !== baselineForm.highValue ||
      form.payment !== baselineForm.payment ||
      form.vatStatus !== baselineForm.vatStatus ||
      form.filingFrequency !== baselineForm.filingFrequency ||
      form.withholdingEntity !== baselineForm.withholdingEntity ||
      form.notes !== baselineForm.notes
    ) {
      return true;
    }
    if (sequences.length !== baselineSequences.length) return true;
    return sequences.some((seq, index) => {
      const base = baselineSequences[index];
      return !base || seq.prefix !== base.prefix || seq.nextValue !== base.nextValue || seq.pad !== base.pad;
    });
  }, [baselineForm, baselineSequences, canManage, form, sequences]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const set = (key: keyof typeof form, value: string | boolean): void =>
    setForm((current) => ({ ...current, [key]: value }));

  const setSequence = (docType: string, field: 'prefix' | 'nextValue' | 'pad', value: string): void => {
    setSequences((current) =>
      current.map((sequence) =>
        sequence.docType === docType
          ? {
              ...sequence,
              [field]: field === 'pad' ? Number(value) : value,
            }
          : sequence,
      ),
    );
  };

  const persist = useCallback(async (): Promise<boolean> => {
    if (!canManage) return true;
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      await setupApi.updateSettings(companyId, {
        language: form.language as 'en-BD' | 'bn-BD',
        reportingFramework: form.reportingFramework,
        approvalThresholds: { highValue: form.highValue, payment: form.payment },
        tax: {
          vatStatus: form.vatStatus ? form.vatStatus : null,
          filingFrequency: form.filingFrequency,
          withholdingEntity: form.withholdingEntity,
          notes: form.notes,
        },
        ...(latestFiscalYear && sequences.length > 0
          ? { fiscalYearId: latestFiscalYear.id, numberSequences: sequences }
          : {}),
      });
      setNotice(L('Company settings saved.', 'কোম্পানি সেটিংস সংরক্ষিত হয়েছে।'));
      await onChanged();
      return true;
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => errorBannerRef.current?.focus(), 0);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, [L, canManage, companyId, form, latestFiscalYear, locale, onChanged, sequences]);

  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => isDirty,
      save: persist,
    }),
    [isDirty, persist],
  );

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await persist();
  };

  return (
    <div className="space-y-6">
      <NbrTaxScheduleSection companyId={companyId} canManage={canManage} onSynced={() => onChanged()} />

      <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
            {L('Company settings', 'কোম্পানি সেটিংস')}
          </h2>
          <p className="mt-1 text-[13px] text-ql-ink-muted">
            {L(
              'Language, approval thresholds, tax configuration and document numbering. Tax settings are accounting configuration only; rates and statutory filing rules require adviser review.',
              'ভাষা, অনুমোদন সীমা, কর বিন্যাস ও নথির নম্বর। কর সেটিংস শুধুমাত্র হিসাব কনফিগারেশন; হার ও বিধিবদ্ধ দাখিলের নিয়ম পরামর্শকের পর্যালোচনা সাপেক্ষ।',
            )}
          </p>
        </div>
        {!canManage ? (
          <Notice
            message={L('You have view-only access to company settings.', 'আপনার শুধুমাত্র কোম্পানি সেটিংস দেখার অনুমতি রয়েছে।')}
            tone="warning"
          />
        ) : null}
      </div>

      {error ? (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          className="rounded-ql outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
        >
          <ErrorBanner message={error} details={details} locale={locale} />
        </div>
      ) : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-4 rounded-ql border border-ql-border bg-ql-surface-muted p-4 md:grid-cols-3">
        <Field label={L('Default language', 'ডিফল্ট ভাষা')}>
          <select className={SELECT_CLASS} value={form.language} onChange={(event) => set('language', event.target.value)} disabled={!canManage || saving}>
            <option value="en-BD">English</option>
            <option value="bn-BD">বাংলা</option>
          </select>
        </Field>
        <Field label={L('Reporting framework', 'হিসাব প্রতিবেদন কাঠামো')}>
          <select className={SELECT_CLASS} value={form.reportingFramework} onChange={(event) => set('reportingFramework', event.target.value)} disabled={!canManage || saving}>
            {REPORTING_FRAMEWORK_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {localizedOption(option.value, option.label, locale, REPORTING_FRAMEWORK_BN)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={L('Time zone', 'সময় অঞ্চল')}>
          <input className={INPUT_CLASS} value="Asia/Dhaka" readOnly disabled />
        </Field>
        <Field label={L('Base currency', 'মূল মুদ্রা')}>
          <input className={INPUT_CLASS} value="BDT" readOnly disabled />
        </Field>
        <Field
          label={L('Document, journal and reversal approval threshold (BDT)', 'নথি, জার্নাল ও রিভার্সাল অনুমোদন সীমা (টাকা)')}
          hint={L('At or above this amount, a different controller must approve before posting or reversal.', 'এই পরিমাণ বা তার বেশি হলে পোস্টিং বা রিভার্সালের আগে ভিন্ন নিয়ন্ত্রকের অনুমোদন লাগবে।')}
        >
          <input className={`${INPUT_CLASS} ql-num`} value={form.highValue} onChange={(event) => set('highValue', event.target.value)} inputMode="decimal" disabled={!canManage || saving} />
        </Field>
        <Field
          label={L('Payment approval threshold (BDT)', 'পেমেন্ট অনুমোদন সীমা (টাকা)')}
          hint={L('At or above this amount, supplier payments require a different checker.', 'এই পরিমাণ বা তার বেশি হলে সরবরাহকারী পেমেন্টে ভিন্ন পরীক্ষকের অনুমোদন লাগবে।')}
        >
          <input className={`${INPUT_CLASS} ql-num`} value={form.payment} onChange={(event) => set('payment', event.target.value)} inputMode="decimal" disabled={!canManage || saving} />
        </Field>
      </div>

      <div className="grid gap-4 rounded-ql border border-ql-border bg-ql-surface-muted p-4 md:grid-cols-3">
        <Field
          label={L('VAT registration status', 'ভ্যাট নিবন্ধনের অবস্থা')}
          hint={L('Choose “Not registered yet” where legally acceptable; this is not a statutory validation.', 'আইনগতভাবে প্রযোজ্য হলে "এখনও নিবন্ধিত নয়" বেছে নিন; এটি কোনো বিধিবদ্ধ যাচাই নয়।')}
        >
          <select className={SELECT_CLASS} value={form.vatStatus} onChange={(event) => set('vatStatus', event.target.value)} disabled={!canManage || saving}>
            {VAT_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {L(option.labelEn, option.labelBn)}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={L('Filing frequency', 'রিটার্ন দাখিলের সময়কাল')}
          hint={L('Configuration only. Confirm the legal frequency with a tax adviser.', 'শুধু কনফিগারেশন। কর পরামর্শকের সাথে আইনি সময়কাল নিশ্চিত করুন।')}
        >
          <select className={SELECT_CLASS} value={form.filingFrequency} onChange={(event) => set('filingFrequency', event.target.value)} disabled={!canManage || saving}>
            {FILING_FREQUENCY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {L(option.labelEn, option.labelBn)}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex min-h-11 items-center gap-2 self-end text-[13px] text-ql-ink">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand"
            checked={form.withholdingEntity}
            onChange={(event) => set('withholdingEntity', event.target.checked)}
            disabled={!canManage || saving}
          />
          {L('Withholding entity', 'উৎসে কর কর্তনকারী সত্তা')}
        </label>
        <div className="md:col-span-3">
          <Field label={L('Tax notes', 'কর সংক্রান্ত মন্তব্য')}>
            <textarea className={TEXTAREA_CLASS} value={form.notes} onChange={(event) => set('notes', event.target.value)} maxLength={1000} disabled={!canManage || saving} />
          </Field>
        </div>
      </div>

      <section className="space-y-3 rounded-ql border border-ql-border bg-ql-surface-muted p-4">
        <div>
          <h3 className="text-[15px] font-semibold text-ql-ink">{L('Document numbering', 'নথির নম্বর বিন্যাস')}</h3>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L(
              'Prefixes and next numbers are configuration. The posting service allocates numbers inside the posting transaction. A voided or reversed document will never reuse a number.',
              'প্রিফিক্স ও পরবর্তী নম্বর হলো কনফিগারেশন। পোস্টিংয়ের সময় স্বয়ংক্রিয়ভাবে ক্রমিক বরাদ্দ হয়। বাতিল বা রিভার্সকৃত নথির নম্বর পুনরায় ব্যবহৃত হয় না।',
            )}
          </p>
        </div>
        {!latestFiscalYear ? (
          <Notice
            tone="warning"
            message={L('Create the fiscal year before configuring numbering sequences.', 'নম্বর ক্রমিক নির্ধারণের আগে অর্থবছর তৈরি করুন।')}
          />
        ) : sequences.length === 0 ? (
          <Notice message={L('No numbering sequences were found for the latest fiscal year.', 'সর্বশেষ অর্থবছরের জন্য কোনো নম্বর ক্রমিক পাওয়া যায়নি।')} />
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[620px]">
              <caption className="sr-only">{L('Document number sequences', 'নথির নম্বর ক্রমিক')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Document', 'নথি')}</th>
                  <th scope="col">{L('Prefix', 'প্রিফিক্স')}</th>
                  <th scope="col">{L('Next number', 'পরবর্তী নম্বর')}</th>
                  <th scope="col">{L('Padding', 'অঙ্ক দৈর্ঘ্য')}</th>
                </tr>
              </thead>
              <tbody>
                {sequences.map((sequence) => {
                  const docName = localizedOption(
                    sequence.docType,
                    DOCUMENT_TYPE_LABELS[sequence.docType] ?? sequence.docType,
                    locale,
                    DOCUMENT_TYPE_BN,
                  );
                  return (
                    <tr key={sequence.docType}>
                      <td className="font-medium text-ql-ink">{docName}</td>
                      <td>
                        <input
                          className={`${INPUT_CLASS} ql-num`}
                          value={sequence.prefix}
                          onChange={(event) => setSequence(sequence.docType, 'prefix', event.target.value)}
                          maxLength={20}
                          disabled={!canManage || saving}
                          aria-label={`${docName} ${L('prefix', 'প্রিফিক্স')}`}
                        />
                      </td>
                      <td>
                        <input
                          className={`${INPUT_CLASS} ql-num`}
                          value={sequence.nextValue}
                          onChange={(event) => setSequence(sequence.docType, 'nextValue', event.target.value)}
                          inputMode="numeric"
                          disabled={!canManage || saving}
                          aria-label={`${docName} ${L('next number', 'পরবর্তী নম্বর')}`}
                        />
                      </td>
                      <td>
                        <input
                          className={`${INPUT_CLASS} ql-num`}
                          value={String(sequence.pad)}
                          onChange={(event) => setSequence(sequence.docType, 'pad', event.target.value)}
                          inputMode="numeric"
                          disabled={!canManage || saving}
                          aria-label={`${docName} ${L('padding', 'অঙ্ক দৈর্ঘ্য')}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>

      {canManage ? (
        <button type="submit" disabled={saving} className="ql-btn ql-btn-primary min-h-11 text-[14px]">
          {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          {L('Save company settings', 'কোম্পানি সেটিংস সংরক্ষণ করুন')}
        </button>
      ) : null}
      </form>
    </div>
  );
});

export default CompanySettingsStep;
