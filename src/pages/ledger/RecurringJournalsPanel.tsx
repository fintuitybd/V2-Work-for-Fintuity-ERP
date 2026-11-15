import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Play, Plus, RotateCcw } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { SetupAccount } from '../../setup/api';
import {
  ledgerApi,
  type RecurringFrequency,
  type RecurringScheduleKind,
  type RecurringTemplate,
} from '../../ledger/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { formatDate, PoishaText } from './ledgerUi';

export function RecurringJournalsPanel({
  companyId,
  accounts,
  canPost,
  refreshToken,
  onOpenJournal,
  onChanged,
}: {
  companyId: string;
  accounts: SetupAccount[];
  canPost: boolean;
  refreshToken: number;
  onOpenJournal: (journalId: string) => void;
  onChanged: (message: string) => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [templates, setTemplates] = useState<RecurringTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);

  const [nameEn, setNameEn] = useState('');
  const [scheduleKind, setScheduleKind] = useState<RecurringScheduleKind>('PREPAYMENT_AMORTIZATION');
  const [frequency, setFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [totalOccurrences, setTotalOccurrences] = useState(12);
  const [totalAmountBdt, setTotalAmountBdt] = useState('');
  const [debitAccountId, setDebitAccountId] = useState('');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [autoReverseNextPeriod, setAutoReverseNextPeriod] = useState(false);
  const [memo, setMemo] = useState('');

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await ledgerApi.recurringTemplates(companyId);
      setTemplates(response.templates);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!nameEn.trim() || !totalAmountBdt.trim() || !debitAccountId || !creditAccountId) return;
    setSubmitting(true);
    setError(null);
    try {
      await ledgerApi.createRecurringTemplate(companyId, {
        nameEn: nameEn.trim(),
        scheduleKind,
        frequency,
        startDate,
        totalOccurrences,
        totalAmountBdt: totalAmountBdt.trim(),
        debitAccountId,
        creditAccountId,
        autoReverseNextPeriod,
        memo: memo.trim() || null,
      });
      setNameEn('');
      setTotalAmountBdt('');
      setMemo('');
      setShowCreate(false);
      await load();
      onChanged(L('Recurring / amortization schedule created.', 'পৌনঃপুনিক / অ্যামর্টাইজেশন তফসিল তৈরি হয়েছে।'));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecute = async (template: RecurringTemplate) => {
    setExecutingId(template.id);
    setError(null);
    try {
      const res = await ledgerApi.executeRecurringTemplate(
        companyId,
        template.id,
        { runDate: template.nextRunDate },
        `REC-EXEC-${template.id}-${template.completedOccurrences + 1}`,
      );
      await load();
      onChanged(
        L(
          `Posted installment ${template.completedOccurrences + 1}/${template.totalOccurrences} (${res.journalNumber ?? 'GL'}).`,
          `কিস্তি ${template.completedOccurrences + 1}/${template.totalOccurrences} পোস্ট হয়েছে (${res.journalNumber ?? 'GL'})।`,
        ),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setExecutingId(null);
    }
  };

  const kindLabel = (kind: RecurringScheduleKind) => {
    switch (kind) {
      case 'PREPAYMENT_AMORTIZATION':
        return L('Prepayment Amortization', 'অগ্রিম ব্যয় সমন্বয়');
      case 'ACCRUAL_PROVISION':
        return L('Month-End Accrual', 'মাস-শেষ বকেয়া প্রভিশন');
      case 'DEFERRED_REVENUE':
        return L('Deferred Revenue (IFRS 15)', 'অর্জিতব্য আয় (IFRS 15)');
      default:
        return L('Recurring Journal', 'পৌনঃপুনিক জার্নাল');
    }
  };

  const totalUnamortizedPoisha = templates
    .filter((t) => t.status === 'ACTIVE')
    .reduce((sum, t) => sum + BigInt(t.unamortizedAmountPoisha || '0'), 0n);

  const totalRecognizedPoisha = templates.reduce(
    (sum, t) => sum + BigInt(t.recognizedAmountPoisha || '0'),
    0n,
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="ql-stat-card">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Active schedules', 'সক্রিয় তফসিল')}</p>
          <p className="mt-1.5 ql-num text-[24px] font-bold tracking-tight text-ql-ink">
            {templates.filter((t) => t.status === 'ACTIVE').length}
          </p>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Prepayments, accruals & standing journals', 'অগ্রিম, বকেয়া ও স্থায়ী জার্নাল')}
          </p>
        </div>
        <div className="ql-stat-card">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Recognized to date', 'এ পর্যন্ত সমন্বিত')}</p>
          <p className="mt-1.5 ql-num text-[24px] font-bold tracking-tight text-ql-success">
            <PoishaText value={totalRecognizedPoisha.toString()} />
          </p>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Cumulative amortized / posted to GL', 'পুঞ্জীভূত অ্যামর্টাইজড ও জিএল-এ পোস্টকৃত')}
          </p>
        </div>
        <div className="ql-stat-card">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Unamortized balance', 'অসমন্বিত উদ্বৃত্ত')}</p>
          <p className="mt-1.5 ql-num text-[24px] font-bold tracking-tight text-ql-accent">
            <PoishaText value={totalUnamortizedPoisha.toString()} />
          </p>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Remaining future period recognition', 'ভবিষ্যৎ হিসাবকালে সমন্বয়যোগ্য')}
          </p>
        </div>
      </div>

      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-bold tracking-[-0.025em] text-ql-ink">
              {L('Recurring journals, prepayments & month-end accruals', 'পৌনঃপুনিক জার্নাল, অগ্রিম ব্যয় ও মাস-শেষ বকেয়া')}
            </h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Automate multi-period prepaid insurance/rent amortization, IFRS 15 deferred revenue recognition, and auto-reversing month-end accruals with exact poisha rounding.',
                'বহু-মেয়াদী অগ্রিম বীমা/ভাড়া সমন্বয়, IFRS 15 অর্জিতব্য আয় এবং স্বয়ংক্রিয় রিভার্সালসহ মাস-শেষ বকেয়া পয়সা নির্ভুলতায় পরিচালনা করুন।',
              )}
            </p>
          </div>
          {canPost ? (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              <Plus size={15} /> {showCreate ? L('Hide composer', 'ফর্ম লুকান') : L('New schedule', 'নতুন তফসিল')}
            </button>
          ) : null}
        </div>

        {error ? (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        ) : null}

        {showCreate && canPost ? (
          <form onSubmit={handleCreate} className="mt-5 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-4 sm:p-5">
            <h3 className="text-[15px] font-bold text-ql-ink">
              {L('Configure recurring or amortization schedule', 'পৌনঃপুনিক বা অ্যামর্টাইজেশন তফসিল তৈরি করুন')}
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Schedule name', 'তফসিলের নাম')} *
                <input
                  type="text"
                  required
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  placeholder="e.g. Annual Factory Fire Insurance Amortization"
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Schedule type', 'তফসিলের ধরন')} *
                <select
                  value={scheduleKind}
                  onChange={(e) => {
                    const next = e.target.value as RecurringScheduleKind;
                    setScheduleKind(next);
                    if (next === 'ACCRUAL_PROVISION') setAutoReverseNextPeriod(true);
                  }}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="PREPAYMENT_AMORTIZATION">{L('Prepayment Amortization (IAS 1)', 'অগ্রিম ব্যয় অ্যামর্টাইজেশন')}</option>
                  <option value="ACCRUAL_PROVISION">{L('Month-End Accrual Provision', 'মাস-শেষ বকেয়া প্রভিশন')}</option>
                  <option value="DEFERRED_REVENUE">{L('Deferred Revenue Recognition (IFRS 15)', 'অর্জিতব্য আয় সমন্বয় (IFRS 15)')}</option>
                  <option value="RECURRING_JOURNAL">{L('Standing Recurring Journal', 'সাধারণ পৌনঃপুনিক জার্নাল')}</option>
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Frequency', 'পুনরাবৃত্তির হার')} *
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="MONTHLY">{L('Monthly', 'মাসিক')}</option>
                  <option value="QUARTERLY">{L('Quarterly', 'ত্রৈমাসিক')}</option>
                  <option value="ANNUAL">{L('Annual', 'বার্ষিক')}</option>
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('First installment date', 'প্রথম কিস্তির তারিখ')} *
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Total occurrences / periods', 'মোট কিস্তির সংখ্যা')} *
                <input
                  type="number"
                  min={1}
                  max={120}
                  required
                  value={totalOccurrences}
                  onChange={(e) => setTotalOccurrences(Number(e.target.value) || 1)}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Total contract / schedule amount (BDT)', 'মোট তফসিল মূল্য (টাকা)')} *
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={totalAmountBdt}
                  onChange={(e) => setTotalAmountBdt(e.target.value)}
                  placeholder="120000.00"
                  className={`${INPUT_CLASS} mt-1 ql-num`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Debit GL account (e.g. Expense / Deferred Rev)', 'ডেবিট হিসাব')} *
                <select
                  required
                  value={debitAccountId}
                  onChange={(e) => setDebitAccountId(e.target.value)}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="">{L('Select debit account…', 'ডেবিট হিসাব নির্বাচন করুন…')}</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} · {acc.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Credit GL account (e.g. Prepaid Asset / Accrued Liab)', 'ক্রেডিট হিসাব')} *
                <select
                  required
                  value={creditAccountId}
                  onChange={(e) => setCreditAccountId(e.target.value)}
                  className="ql-select mt-1 min-h-10 w-full text-[13px]"
                >
                  <option value="">{L('Select credit account…', 'ক্রেডিট হিসাব নির্বাচন করুন…')}</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} · {acc.nameEn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Line memo / reference', 'বিবরণ / রেফারেন্স')}
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="Optional narration memo"
                  className={`${INPUT_CLASS} mt-1`}
                />
              </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-ql-ink-muted">
                <input
                  type="checkbox"
                  checked={autoReverseNextPeriod}
                  onChange={(e) => setAutoReverseNextPeriod(e.target.checked)}
                  className="h-4 w-4 rounded border-ql-border text-ql-accent"
                />
                {L(
                  'Auto-post reversing entry on the next period date (recommended for month-end accruals)',
                  'পরবর্তী মেয়াদের শুরুতে স্বয়ংক্রিয় রিভার্সাল জার্নাল পোস্ট করুন (মাস-শেষ বকেয়ার জন্য প্রযোজ্য)',
                )}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
                >
                  {L('Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="ql-btn ql-btn-primary min-h-10 text-[13px]"
                >
                  {submitting ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Create schedule', 'তফসিল সংরক্ষণ করুন')}
                </button>
              </div>
            </div>
          </form>
        ) : null}

        <DataTableContainer className="mt-5">
          <table className="ql-table w-full min-w-[960px] text-[13px]">
            <caption className="sr-only">{L('Recurring journal and amortization schedules', 'পৌনঃপুনিক জার্নাল ও অ্যামর্টাইজেশন তফসিল')}</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left">{L('Code & Name', 'কোড ও নাম')}</th>
                <th scope="col" className="text-left">{L('Kind', 'ধরন')}</th>
                <th scope="col" className="text-left">{L('Accounts (Dr / Cr)', 'হিসাব (ডেবিট / ক্রেডিট)')}</th>
                <th scope="col" className="text-left">{L('Progress', 'অগ্রগতি')}</th>
                <th scope="col" className="text-left">{L('Next Run', 'পরবর্তী তারিখ')}</th>
                <th scope="col" className="text-right">{L('Installment', 'কিস্তির পরিমাণ')}</th>
                <th scope="col" className="text-right">{L('Unamortized', 'অসমন্বিত ব্যালেন্স')}</th>
                <th scope="col" className="text-left">{L('Status', 'স্ট্যাটাস')}</th>
                <th scope="col" className="text-right">{L('Actions', 'কার্যক্রম')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && templates.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`skeleton-${idx}`}>
                    <td colSpan={9} className="py-3">
                      <div className="ql-skeleton h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : templates.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-ql-ink-muted">
                    {L(
                      'No recurring journal or amortization schedules configured yet.',
                      'এখনো কোনো পৌনঃপুনিক বা অ্যামর্টাইজেশন তফসিল তৈরি করা হয়নি।',
                    )}
                  </td>
                </tr>
              ) : (
                templates.map((item) => {
                  const drLine = item.lines.find((l) => BigInt(l.debitPoisha || '0') > 0n);
                  const crLine = item.lines.find((l) => BigInt(l.creditPoisha || '0') > 0n);
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="font-mono text-[12px] font-bold text-ql-accent">{item.templateCode}</div>
                        <div className="font-semibold text-ql-ink">{item.nameEn}</div>
                        {item.autoReverseNextPeriod ? (
                          <span className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-ql-warning">
                            <RotateCcw size={12} /> {L('Auto-reversing accrual', 'স্বয়ংক্রিয় রিভার্সাল')}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <span className="ql-badge ql-badge-neutral">{kindLabel(item.scheduleKind)}</span>
                        <div className="mt-0.5 text-[12px] text-ql-ink-muted">{humanizeEnumLabel(item.frequency, locale)}</div>
                      </td>
                      <td className="text-[12px]">
                        <div className="font-medium text-ql-ink">
                          Dr: {drLine?.accountCode ?? ''} {drLine?.accountNameEn ?? ''}
                        </div>
                        <div className="text-ql-ink-muted">
                          Cr: {crLine?.accountCode ?? ''} {crLine?.accountNameEn ?? ''}
                        </div>
                      </td>
                      <td>
                        <div className="ql-num font-semibold text-ql-ink">
                          {item.completedOccurrences} / {item.totalOccurrences}
                        </div>
                        <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full border border-ql-border bg-ql-surface-muted">
                          <div
                            className="h-full bg-ql-accent transition-all"
                            style={{
                              width: `${Math.min(100, Math.round((item.completedOccurrences / item.totalOccurrences) * 100))}%`,
                            }}
                          />
                        </div>
                      </td>
                      <td>{formatDate(item.nextRunDate, locale)}</td>
                      <td className="text-right font-semibold">
                        <PoishaText value={item.installmentAmountPoisha} />
                      </td>
                      <td className="text-right">
                        <PoishaText value={item.unamortizedAmountPoisha} />
                      </td>
                      <td>
                        {item.status === 'ACTIVE' ? (
                          <span className="ql-badge ql-badge-success">{L('Active', 'সক্রিয়')}</span>
                        ) : item.status === 'COMPLETED' ? (
                          <span className="ql-badge ql-badge-brand">
                            <CheckCircle2 size={12} /> {L('Completed', 'সম্পন্ন')}
                          </span>
                        ) : (
                          <span className="ql-badge ql-badge-neutral">{humanizeEnumLabel(item.status, locale)}</span>
                        )}
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {item.lastJournalId ? (
                            <button
                              type="button"
                              onClick={() => onOpenJournal(item.lastJournalId!)}
                              className="ql-btn ql-btn-ghost min-h-8 px-2.5 text-[12px]"
                            >
                              {L('Last GL', 'শেষ জার্নাল')}
                            </button>
                          ) : null}
                          {canPost && item.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              disabled={executingId === item.id}
                              onClick={() => void handleExecute(item)}
                              className="ql-btn ql-btn-secondary min-h-8 px-3 text-[12px]"
                            >
                              <Play size={12} />{' '}
                              {executingId === item.id
                                ? L('Posting…', 'পোস্ট হচ্ছে…')
                                : L('Post installment', 'কিস্তি পোস্ট করুন')}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </DataTableContainer>
      </section>
    </div>
  );
}
