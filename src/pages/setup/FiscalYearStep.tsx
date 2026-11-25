import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { CalendarDays, CheckCircle2, Loader2, Plus, Search } from 'lucide-react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { localized } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { usePreferences } from '../../preferences/AppPreferences';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, setupEnumLabel } from './setupUi';
import { setupApi, type FiscalYear } from '../../setup/api';
import type { SetupStepHandle } from './setupExit';

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultRange(): { startDate: string; endDate: string } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 12, 0));
  return { startDate: iso(start), endDate: iso(end) };
}

const FiscalYearStep = forwardRef<
  SetupStepHandle,
  {
    companyId: string;
    fiscalYears: FiscalYear[];
    canManage: boolean;
    onChanged: () => Promise<void>;
    onDirtyChange?: (dirty: boolean) => void;
  }
>(function FiscalYearStep({ companyId, fiscalYears, canManage, onChanged, onDirtyChange }, ref) {
  const { locale, numeralScript } = usePreferences();
  const lookupDateId = useId();
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const [initialRange, setInitialRange] = useState(defaultRange);
  const [range, setRange] = useState(() => initialRange);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkDate, setCheckDate] = useState('');
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const nonJuly = range.startDate.slice(5, 7) !== '07';
  const isDirty =
    canManage &&
    (label.trim().length > 0 || range.startDate !== initialRange.startDate || range.endDate !== initialRange.endDate);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const persist = useCallback(async (): Promise<boolean> => {
    if (!canManage || !isDirty) return true;
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const result = await setupApi.createFiscalYear(companyId, {
        startDate: range.startDate,
        endDate: range.endDate,
        ...(label.trim() ? { label: label.trim() } : {}),
      });
      const countText = formatCount(result.fiscalYear.periods.length, numeralScript);
      setNotice(
        L(
          `${result.fiscalYear.label} created with ${countText} monthly OPEN periods.`,
          `${result.fiscalYear.label} ${countText}টি খোলা মাসিক সময়কালসহ তৈরি হয়েছে।`,
        ),
      );
      setLabel('');
      setInitialRange(range);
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
  }, [L, canManage, companyId, isDirty, label, locale, numeralScript, onChanged, range]);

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
    if (!canManage) return;
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const result = await setupApi.createFiscalYear(companyId, {
        startDate: range.startDate,
        endDate: range.endDate,
        ...(label.trim() ? { label: label.trim() } : {}),
      });
      const countText = formatCount(result.fiscalYear.periods.length, numeralScript);
      setNotice(
        L(
          `${result.fiscalYear.label} created with ${countText} monthly OPEN periods.`,
          `${result.fiscalYear.label} ${countText}টি খোলা মাসিক সময়কালসহ তৈরি হয়েছে।`,
        ),
      );
      setLabel('');
      setInitialRange(range);
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => errorBannerRef.current?.focus(), 0);
      }
    } finally {
      setSaving(false);
    }
  };

  const resolve = async (): Promise<void> => {
    if (!checkDate) return;
    setChecking(true);
    setCheckResult(null);
    try {
      const result = await setupApi.resolvePeriod(companyId, checkDate);
      setCheckResult(
        L(
          `${checkDate} falls in ${result.period.code} (${result.period.startDate} to ${result.period.endDate}) — ${setupEnumLabel(result.period.status, locale)}.`,
          `${checkDate} তারিখটি ${result.period.code} সময়কালের (${result.period.startDate} থেকে ${result.period.endDate}) অন্তর্ভুক্ত — ${setupEnumLabel(result.period.status, locale)}।`,
        ),
      );
    } catch (caught) {
      setCheckResult(apiErrorMessage(caught, locale));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
          {L('Fiscal year & monthly periods', 'অর্থবছর ও মাসিক সময়কাল')}
        </h2>
        <p className="mt-1 text-[13px] text-ql-ink-muted">
          {L(
            'Generate clean monthly periods (most Bangladesh companies run July to June, or pick any approved dates) so transactions always post into the right accounting month.',
            'মাসিক হিসাব সময়কাল তৈরি করুন (বাংলাদেশের অধিকাংশ কোম্পানি জুলাই থেকে জুন অনুসরণ করে, বা অনুমোদিত যেকোনো তারিখ দিন) যাতে লেনদেন সঠিক মাসে পোস্ট হয়।',
          )}
        </p>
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

      {canManage ? (
        <form onSubmit={submit} className="grid gap-4 rounded-ql border border-ql-border bg-ql-surface-muted p-4 md:grid-cols-4 md:items-end">
          <Field label={L('Fiscal year start', 'অর্থবছর শুরু')} required>
            <input className={INPUT_CLASS} type="date" value={range.startDate} onChange={(event) => setRange((current) => ({ ...current, startDate: event.target.value }))} required disabled={saving} />
          </Field>
          <Field label={L('Fiscal year end', 'অর্থবছর শেষ')} required>
            <input className={INPUT_CLASS} type="date" value={range.endDate} onChange={(event) => setRange((current) => ({ ...current, endDate: event.target.value }))} required disabled={saving} />
          </Field>
          <Field label={L('Label', 'নাম')} hint={L('Optional; generated from the dates when left blank.', 'ঐচ্ছিক; খালি রাখলে তারিখ থেকে স্বয়ংক্রিয়ভাবে তৈরি হবে।')}>
            <input className={INPUT_CLASS} value={label} onChange={(event) => setLabel(event.target.value)} maxLength={60} placeholder={L('Example: FY 2032-33', 'উদাহরণ: অর্থবছর ২০৩২-৩৩')} disabled={saving} />
          </Field>
          <button type="submit" disabled={saving} className="ql-btn ql-btn-primary min-h-11 text-[14px]">
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
            {L('Generate fiscal year', 'অর্থবছর তৈরি করুন')}
          </button>
          {nonJuly ? (
            <div className="md:col-span-4">
              <Notice
                tone="warning"
                message={L(
                  "This fiscal year does not start in July. A non-July start is supported, but confirm that it matches the company's approved accounting year before posting.",
                  'এই অর্থবছর জুলাইয়ে শুরু হয়নি। অন্য মাসের শুরু সমর্থিত, তবে পোস্টিংয়ের আগে এটি কোম্পানির অনুমোদিত হিসাব বছরের সাথে মিলে কিনা নিশ্চিত করুন।',
                )}
              />
            </div>
          ) : null}
        </form>
      ) : (
        <Notice
          message={L('You have view-only access to fiscal year settings.', 'আপনার শুধুমাত্র অর্থবছর সেটিংস দেখার অনুমতি রয়েছে।')}
          tone="warning"
        />
      )}

      {fiscalYears.length === 0 ? (
        <Notice
          message={L(
            'No fiscal year yet—choose your start and end dates above to generate open monthly periods.',
            'এখনও কোনো অর্থবছর নেই—খোলা মাসিক সময়কাল তৈরি করতে উপরে শুরুর ও শেষের তারিখ দিন।',
          )}
        />
      ) : (
        <div className="space-y-3">
          {fiscalYears.map((year) => {
            const periodCount = formatCount(year.periods.length, numeralScript);
            return (
              <DataTableContainer
                key={year.id}
                header={
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CalendarDays size={16} className="text-ql-brand" aria-hidden="true" />
                      <span className="text-[14px] font-semibold text-ql-ink">{year.label}</span>
                      <span className="ql-badge ql-badge-neutral">{setupEnumLabel(year.status, locale)}</span>
                    </div>
                    <span className="ql-num text-[12px] text-ql-ink-muted">
                      {year.startDate} – {year.endDate} · {periodCount} {L('periods', 'সময়কাল')}
                    </span>
                  </div>
                }
              >
                <table className="ql-table w-full min-w-[560px]">
                  <caption className="sr-only">{year.label}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Code', 'কোড')}</th>
                      <th scope="col">{L('Period', 'সময়কাল')}</th>
                      <th scope="col">{L('Start', 'শুরু')}</th>
                      <th scope="col">{L('End', 'শেষ')}</th>
                      <th scope="col">{L('Status', 'অবস্থা')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {year.periods.map((period) => (
                      <tr key={period.id}>
                        <td className="ql-num font-medium text-ql-ink">{period.code}</td>
                        <td className="text-ql-ink">{period.label}</td>
                        <td className="ql-num text-ql-ink-muted">{period.startDate}</td>
                        <td className="ql-num text-ql-ink-muted">{period.endDate}</td>
                        <td>
                          <span className={`ql-badge ${period.status === 'OPEN' ? 'ql-badge-success' : 'ql-badge-neutral'}`}>
                            {period.status === 'OPEN' ? <CheckCircle2 size={11} aria-hidden="true" /> : null}
                            {setupEnumLabel(period.status, locale)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTableContainer>
            );
          })}
        </div>
      )}

      <section className="rounded-ql border border-ql-border bg-ql-surface-muted p-4">
        <h3 className="text-[14px] font-semibold text-ql-ink">{L('Quick date lookup', 'তারিখ অনুযায়ী সময়কাল যাচাই')}</h3>
        <p className="mt-1 text-[12px] text-ql-ink-muted">
          {L(
            'Test any posting date to see which open monthly period it belongs to—helping keep entries out of closed months.',
            'যেকোনো পোস্টিং তারিখ পরীক্ষা করে দেখুন এটি কোন খোলা মাসিক সময়কালের অন্তর্ভুক্ত—যাতে বন্ধ মাসে এন্ট্রি না পড়ে।',
          )}
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="block">
            <label htmlFor={lookupDateId} className="mb-1 block text-[13px] font-semibold text-ql-ink">
              {L('Posting date', 'পোস্টিং তারিখ')}
            </label>
            <input id={lookupDateId} className={INPUT_CLASS} type="date" value={checkDate} onChange={(event) => setCheckDate(event.target.value)} />
          </div>
          <button type="button" onClick={() => void resolve()} disabled={checking || !checkDate} className="ql-btn ql-btn-secondary min-h-11 text-[14px]">
            {checking ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Search size={15} aria-hidden="true" />}
            {L('Check date', 'তারিখ দেখুন')}
          </button>
        </div>
        {checkResult ? <p role="status" className="mt-2 text-[12px] leading-relaxed text-ql-ink-muted">{checkResult}</p> : null}
      </section>
    </div>
  );
});

export default FiscalYearStep;
