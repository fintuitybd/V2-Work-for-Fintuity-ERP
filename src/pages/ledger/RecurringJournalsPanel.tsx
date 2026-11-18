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
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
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
      <div className="grid gap-3.5 sm:grid-cols-3">
        <div className="ql-apple-card ql-card-pad">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Active schedules', 'সক্রিয় তফসিল')}</p>
          <p className="mt-1.5 ql-num text-[24px] font-bold tracking-tight text-ql-ink">
            {templates.filter((t) => t.status === 'ACTIVE').length}
          </p>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Prepayments, accruals & standing journals', 'অগ্রিম, বকেয়া ও স্থায়ী জার্নাল')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Recognized to date', 'এ পর্যন্ত সমন্বিত')}</p>
          <p className="mt-1.5 ql-num text-[24px] font-bold tracking-tight text-ql-success">
            <PoishaText value={totalRecognizedPoisha.toString()} />
          </p>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Cumulative amortized / posted to GL', 'পুঞ্জীভূত অ্যামর্টাইজড ও জিএল-এ পোস্টকৃত')}
          </p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Unamortized balance', 'অসমন্বিত উদ্বৃত্ত')}</p>
          <p className="mt-1.5 ql-num text-[24px] font-bold tracking-tight text-ql-accent">
            <PoishaText value={totalUnamortizedPoisha.toString()} />
          </p>
          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
            {L('Remaining future period recognition', 'ভবিষ্যৎ হিসাবকালে সমন্বয়যোগ্য')}
          </p>
        </div>
      </div>

      <section className="ql-apple-card p-4 sm:p-6">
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
          <form onSubmit={handleCreate} className="mt-5 space-y-3">
            <SpreadsheetGrid
              title={L('Quick Schedule Row Entry', 'দ্রুত তফসিল সারি এন্ট্রি')}
              locale={locale}
              toolbarRight={
                <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-ql-ink-muted">
                  <input
                    type="checkbox"
                    checked={autoReverseNextPeriod}
                    onChange={(e) => setAutoReverseNextPeriod(e.target.checked)}
                    className="h-4 w-4 rounded accent-ql-accent"
                  />
                  {L('Auto-reverse next period', 'পরবর্তী মেয়াদে অটো-রিভার্সাল')}
                </label>
              }
            >
              <table className="ql-sheet min-w-[1160px]">
                <caption className="sr-only">{L('Recurring journal schedule quick entry', 'পৌনঃপুনিক জার্নাল তফসিল এন্ট্রি')}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="min-w-[200px]">{L('Schedule Name', 'তফসিলের নাম')} *</th>
                    <th scope="col" className="w-44">{L('Type', 'ধরন')} *</th>
                    <th scope="col" className="w-28">{L('Frequency', 'পুনরাবৃত্তি')} *</th>
                    <th scope="col" className="w-36">{L('First Date', 'প্রথম তারিখ')} *</th>
                    <th scope="col" className="ql-sheet-num w-20">{L('Runs', 'কিস্তি')} *</th>
                    <th scope="col" className="ql-sheet-num w-32">{L('Total (BDT)', 'মোট (টাকা)')} *</th>
                    <th scope="col" className="min-w-[200px]">{L('Debit Account', 'ডেবিট হিসাব')} *</th>
                    <th scope="col" className="min-w-[200px]">{L('Credit Account', 'ক্রেডিট হিসাব')} *</th>
                    <th scope="col" className="min-w-[140px]">{L('Memo', 'মেমো')}</th>
                    <th scope="col" className="w-28 text-center">{L('Save', 'সংরক্ষণ')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <input
                        type="text"
                        required
                        value={nameEn}
                        onChange={(e) => setNameEn(e.target.value)}
                        placeholder="Factory Rent Amortization"
                        className="ql-sheet-input"
                      />
                    </td>
                    <td>
                      <select
                        value={scheduleKind}
                        onChange={(e) => {
                          const next = e.target.value as RecurringScheduleKind;
                          setScheduleKind(next);
                          if (next === 'ACCRUAL_PROVISION') setAutoReverseNextPeriod(true);
                        }}
                        className="ql-sheet-select"
                      >
                        <option value="PREPAYMENT_AMORTIZATION">{L('Prepayment Amortization', 'অগ্রিম ব্যয়')}</option>
                        <option value="ACCRUAL_PROVISION">{L('Month-End Accrual', 'মাস-শেষ বকেয়া')}</option>
                        <option value="DEFERRED_REVENUE">{L('Deferred Revenue', 'অর্জিতব্য আয়')}</option>
                        <option value="RECURRING_JOURNAL">{L('Standing Journal', 'পৌনঃপুনিক জার্নাল')}</option>
                      </select>
                    </td>
                    <td>
                      <select
                        value={frequency}
                        onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                        className="ql-sheet-select"
                      >
                        <option value="MONTHLY">{L('Monthly', 'মাসিক')}</option>
                        <option value="QUARTERLY">{L('Quarterly', 'ত্রৈমাসিক')}</option>
                        <option value="ANNUAL">{L('Annual', 'বার্ষিক')}</option>
                      </select>
                    </td>
                    <td>
                      <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="ql-sheet-input ql-num" />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        required
                        value={totalOccurrences}
                        onChange={(e) => setTotalOccurrences(Number(e.target.value) || 1)}
                        className="ql-sheet-input ql-num text-right"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={totalAmountBdt}
                        onChange={(e) => setTotalAmountBdt(e.target.value)}
                        placeholder="120000"
                        className="ql-sheet-input ql-num text-right font-semibold"
                      />
                    </td>
                    <td>
                      <AccountCombobox
                        compact
                        accounts={accounts.filter((a) => a.isActive)}
                        value={debitAccountId}
                        onChange={setDebitAccountId}
                        placeholder={L('Debit GL…', 'ডেবিট হিসাব…')}
                      />
                    </td>
                    <td>
                      <AccountCombobox
                        compact
                        accounts={accounts.filter((a) => a.isActive)}
                        value={creditAccountId}
                        onChange={setCreditAccountId}
                        placeholder={L('Credit GL…', 'ক্রেডিট হিসাব…')}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        value={memo}
                        onChange={(e) => setMemo(e.target.value)}
                        placeholder={L('Memo…', 'মেমো…')}
                        className="ql-sheet-input"
                      />
                    </td>
                    <td className="ql-sheet-cell-pad text-center">
                      <button type="submit" disabled={submitting} className="ql-btn ql-btn-primary px-3 py-1.5 text-[12.5px]">
                        {submitting ? '…' : L('Save', 'সংরক্ষণ')}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </SpreadsheetGrid>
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
                        <div className="ql-num text-[12px] font-bold text-ql-accent">{item.templateCode}</div>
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
