import { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Pencil, Printer, RotateCcw, Send, UploadCloud } from 'lucide-react';
import { localized, type Locale } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { FiscalPeriod } from '../../setup/api';
import { ledgerApi, type JournalDetail as JournalDetailType } from '../../ledger/api';
import { InstitutionalVoucherModal } from '../../components/print/InstitutionalVoucherModal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { poishaToWords, humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import {
  dateToday,
  formatDate,
  formatDateTime,
  newIdempotencyKey,
  poishaToBdtString,
  StatusChip,
} from './ledgerUi';

const SOURCE_LABELS: Record<string, { en: string; bn: string }> = {
  MANUAL_JOURNAL: { en: 'Manual journal', bn: 'ম্যানুয়াল জার্নাল' },
  OPENING_BALANCE: { en: 'Opening balances', bn: 'উদ্বোধনী ব্যালেন্স' },
  REVERSAL: { en: 'Reversal', bn: 'রিভার্সাল' },
  SALES: { en: 'Sales', bn: 'বিক্রয়' },
  PURCHASES: { en: 'Purchases', bn: 'ক্রয়' },
  BANK_MFS: { en: 'Bank / MFS', bn: 'ব্যাংক / এমএফএস' },
  PAYROLL_LITE: { en: 'Payroll', bn: 'পে-রোল' },
  IFRS_ADJUSTMENT: { en: 'IFRS adjustment', bn: 'আইএফআরএস সমন্বয়' },
  MASS_IMPORT: { en: 'Mass import', bn: 'বাল্ক ইমপোর্ট' },
};

function sourceLabel(source: string, locale: Locale): string {
  const meta = SOURCE_LABELS[source] ?? { en: source, bn: source };
  return localized(locale, meta.en, meta.bn);
}

export function JournalDetail({
  companyId,
  journal,
  periods,
  canPost,
  canApprove,
  canReverse,
  onUpdated,
  onEdit,
  onBack,
  onOpenJournal,
}: {
  companyId: string;
  journal: JournalDetailType;
  periods: FiscalPeriod[];
  canPost: boolean;
  canApprove: boolean;
  canReverse: boolean;
  onUpdated: (message: string) => Promise<void> | void;
  onEdit: () => void;
  onBack: () => void;
  onOpenJournal: (journalId: string) => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [reversalOpen, setReversalOpen] = useState(false);
  const [reversalReason, setReversalReason] = useState('');
  const [printVoucherOpen, setPrintVoucherOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<'submit' | 'approve' | 'post' | 'reverse' | null>(null);
  const [reversalDate, setReversalDate] = useState(() => {
    const today = dateToday();
    const open = periods.find((period) => period.status === 'OPEN' && today >= period.startDate && today <= period.endDate);
    return open ? today : (periods.find((period) => period.status === 'OPEN')?.startDate ?? today);
  });

  const totalDebit = useMemo(() => BigInt(journal.totalDebitPoisha), [journal.totalDebitPoisha]);
  const totalCredit = useMemo(() => BigInt(journal.totalCreditPoisha), [journal.totalCreditPoisha]);

  const act = async (label: string, operation: () => Promise<string>): Promise<void> => {
    setBusy(label);
    setError(null);
    setDetails(undefined);
    try {
      const message = await operation();
      await onUpdated(message);
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setBusy(null);
    }
  };

  const submit = (): void => {
    setPendingConfirm('submit');
  };

  const approve = (): void => {
    setPendingConfirm('approve');
  };

  const post = (): void => {
    setPendingConfirm('post');
  };

  const reverse = (): void => {
    const reason = reversalReason.trim();
    if (reason.length < 3) {
      setError(L('Enter a reversal reason of at least three characters.', 'অন্তত তিন অক্ষরের রিভার্সাল কারণ লিখুন।'));
      return;
    }
    setPendingConfirm('reverse');
  };

  const executeConfirm = (): void => {
    const action = pendingConfirm;
    setPendingConfirm(null);
    if (!action) return;
    if (action === 'submit') {
      void act('submit', async () => {
        await ledgerApi.submitJournal(companyId, journal.id);
        return L('Journal submitted.', 'জার্নাল জমা হয়েছে।');
      });
    } else if (action === 'approve') {
      void act('approve', async () => {
        await ledgerApi.approveJournal(companyId, journal.id);
        return L('Journal approved.', 'জার্নাল অনুমোদিত হয়েছে।');
      });
    } else if (action === 'post') {
      void act('post', async () => {
        const result = await ledgerApi.postJournal(companyId, journal.id, newIdempotencyKey());
        return result.replayed
          ? L('This journal was already posted; the original result was returned.', 'এই জার্নাল ইতিমধ্যে পোস্ট হয়েছে; মূল ফলাফল ফেরত দেওয়া হয়েছে।')
          : L(`Journal ${result.journal.journalNumber ?? ''} posted.`, `জার্নাল ${result.journal.journalNumber ?? ''} পোস্ট হয়েছে।`);
      });
    } else if (action === 'reverse') {
      const reason = reversalReason.trim();
      void act('reverse', async () => {
        const result = await ledgerApi.reverseJournal(companyId, journal.id, { date: reversalDate, reason });
        setReversalOpen(false);
        setReversalReason('');
        return L(`Reversal ${result.reversal.journalNumber ?? ''} posted.`, `রিভার্সাল ${result.reversal.journalNumber ?? ''} পোস্ট হয়েছে।`);
      });
    }
  };

  const canEditDraft = journal.status === 'DRAFT' && canPost;
  const canSubmitJournal = journal.status === 'DRAFT' && canPost;
  const canApproveJournal = journal.status === 'SUBMITTED' && canApprove;
  const canPostJournal = (journal.status === 'DRAFT' || journal.status === 'SUBMITTED' || journal.status === 'APPROVED') && canPost;
  const canReverseJournal = journal.status === 'POSTED' && canReverse && !journal.reversalOfJournalId;

  return (
    <section className="ql-apple-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-[12px] font-semibold text-ql-accent hover:underline">
            <ArrowLeft size={13} aria-hidden="true" /> {L('Close inspector', 'পরিদর্শক বন্ধ করুন')}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="ql-num text-[22px] font-semibold tracking-[-0.02em] text-ql-ink">
              {journal.journalNumber ?? L('Unnumbered draft', 'সংখ্যাহীন খসড়া')}
            </h2>
            <StatusChip status={journal.status} />
            {journal.reversalOfJournalId ? (
              <span className="ql-badge ql-badge-danger">{L('Reversal journal', 'রিভার্সাল জার্নাল')}</span>
            ) : null}
          </div>
          <p className="mt-1.5 text-[14px] leading-relaxed text-ql-ink-muted">{journal.narrationEn}</p>
          {journal.narrationBn ? <p className="mt-0.5 text-[13px] text-ql-ink-muted">{journal.narrationBn}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPrintVoucherOpen(true)}
            className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
            data-testid="print-journal-voucher-btn"
          >
            <Printer size={14} aria-hidden="true" /> {L('Print Journal Voucher', 'জার্নাল ভাউচার প্রিন্ট')}
          </button>
          {canEditDraft ? (
            <button type="button" onClick={onEdit} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
              <Pencil size={14} aria-hidden="true" /> {L('Edit draft', 'খসড়া সম্পাদনা')}
            </button>
          ) : null}
          {canSubmitJournal ? (
            <button type="button" onClick={submit} disabled={busy !== null} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
              <Send size={14} aria-hidden="true" /> {busy === 'submit' ? L('Submitting…', 'জমা হচ্ছে…') : L('Submit', 'জমা দিন')}
            </button>
          ) : null}
          {canApproveJournal ? (
            <button type="button" onClick={approve} disabled={busy !== null} className="ql-btn ql-btn-accent min-h-11 text-[13px]">
              <CheckCircle2 size={14} aria-hidden="true" /> {busy === 'approve' ? L('Approving…', 'অনুমোদন হচ্ছে…') : L('Approve', 'অনুমোদন')}
            </button>
          ) : null}
          {canPostJournal ? (
            <button type="button" onClick={post} disabled={busy !== null} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
              <UploadCloud size={14} aria-hidden="true" /> {busy === 'post' ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post to ledger', 'লেজারে পোস্ট')}
            </button>
          ) : null}
          {canReverseJournal ? (
            <button type="button" onClick={() => setReversalOpen((open) => !open)} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
              <RotateCcw size={14} aria-hidden="true" /> {L('Reverse', 'রিভার্স')}
            </button>
          ) : null}
        </div>
      </div>

      {journal.status === 'SUBMITTED' && !canApprove ? (
        <div className="mt-4">
          <Notice message={L('This journal is awaiting a different controller or administrator to approve it.', 'এই জার্নালটি একজন ভিন্ন কন্ট্রোলার বা প্রশাসকের অনুমোদনের অপেক্ষায় আছে।')} tone="warning" />
        </div>
      ) : null}
      {journal.status === 'POSTED' && !journal.reversalOfJournalId ? (
        <div className="mt-4">
          <Notice message={L('Posted to the ledger. To make a correction, post a linked reversal so both entries remain visible.', 'লেজারে পোস্ট হয়েছে। সংশোধনের জন্য লিংকড রিভার্সাল ব্যবহার করুন যাতে উভয় এন্ট্রি স্পষ্ট থাকে।')} tone="success" />
        </div>
      ) : null}
      {error ? <div className="mt-4"><ErrorBanner message={error} details={details} /></div> : null}

      <dl className="mt-5 grid gap-3 rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Posting date', 'পোস্টিং তারিখ')}</dt>
          <dd className="ql-num mt-1 font-medium text-ql-ink">{formatDate(journal.postingDate, locale)}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Period', 'হিসাবকাল')}</dt>
          <dd className="ql-num mt-1 font-medium text-ql-ink">{journal.periodCode}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Source', 'উৎস')}</dt>
          <dd className="mt-1 font-medium text-ql-ink">{sourceLabel(journal.sourceModule, locale)}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Evidence reference', 'প্রমাণের রেফারেন্স')}</dt>
          <dd className="ql-num mt-1 break-words text-ql-ink">{journal.attachmentReference ?? journal.sourceDocRef ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Created by', 'তৈরি করেছেন')}</dt>
          <dd className="mt-1 text-ql-ink">{journal.createdByName} · <span className="ql-num">{formatDateTime(journal.createdAt, locale)}</span></dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Submitted by', 'জমা দিয়েছেন')}</dt>
          <dd className="mt-1 text-ql-ink">{journal.submittedByName ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Approved by', 'অনুমোদন করেছেন')}</dt>
          <dd className="mt-1 text-ql-ink">{journal.approvedByName ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Posted by', 'পোস্ট করেছেন')}</dt>
          <dd className="mt-1 text-ql-ink">{journal.postedByName ?? '—'}</dd>
        </div>
      </dl>

      {journal.reversedByJournalId ? (
        <div className="mt-4 rounded-xl border border-ql-danger/30 bg-ql-danger-soft px-3 py-2.5 text-[13px] text-ql-danger">
          {L('Reversed', 'বাতিল')} <span className="ql-num">{journal.reversalJournalNumber ?? ''}</span> · {journal.reversalReason ?? ''}{' '}
          <button type="button" onClick={() => onOpenJournal(journal.reversedByJournalId!)} className="font-semibold underline">
            {L('Open reversal', 'রিভার্সাল খুলুন')}
          </button>
        </div>
      ) : null}
      {journal.reversalOfJournalId ? (
        <div className="mt-4 rounded-xl border border-ql-border bg-ql-surface-muted px-3 py-2.5 text-[13px] text-ql-ink-muted">
          {L('Reversal of', 'রিভার্সাল')}{' '}
          <button type="button" onClick={() => onOpenJournal(journal.reversalOfJournalId!)} className="ql-num font-semibold text-ql-accent underline">
            {journal.originalJournalNumber ?? journal.reversalOfJournalId}
          </button>
          {journal.reversalReason ? ` · ${journal.reversalReason}` : ''}
        </div>
      ) : null}

      {reversalOpen ? (
        <div className="mt-5 rounded-xl border border-ql-warning/40 bg-ql-warning-soft p-4">
          <h3 className="text-[15px] font-semibold text-ql-ink">{L('Linked reversal', 'লিংকড রিভার্সাল')}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'The reversal mirrors every line on a new posting date while preserving the original entry in your audit history.',
              'রিভার্সাল নতুন পোস্টিং তারিখে প্রতিটি লাইনের বিপরীত এন্ট্রি তৈরি করে এবং মূল জার্নালটি অডিট ইতিহাসে সংরক্ষিত রাখে।',
            )}
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,2fr)]">
            <Field label={L('Reversal date', 'রিভার্সাল তারিখ')} required>
              <input type="date" value={reversalDate} onChange={(event) => setReversalDate(event.target.value)} className={INPUT_CLASS} />
            </Field>
            <Field label={L('Reason', 'কারণ')} required hint={L('Stored permanently on both journals and in the audit log.', 'উভয় জার্নাল এবং অডিট লগে স্থায়ীভাবে সংরক্ষিত হবে।')}>
              <input value={reversalReason} onChange={(event) => setReversalReason(event.target.value)} className={INPUT_CLASS} maxLength={500} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={reverse} disabled={busy !== null} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
              <RotateCcw size={14} aria-hidden="true" /> {busy === 'reverse' ? L('Reversing…', 'রিভার্স হচ্ছে…') : L('Post reversal', 'রিভার্সাল পোস্ট')}
            </button>
            <button type="button" onClick={() => setReversalOpen(false)} disabled={busy !== null} className="ql-btn ql-btn-ghost min-h-11 text-[13px]">
              {L('Cancel', 'বাতিল')}
            </button>
          </div>
        </div>
      ) : null}

      <DataTableContainer className="mt-5">
        <table className="ql-table w-full min-w-[640px] text-[13px]">
          <caption className="sr-only">{L('Journal lines', 'জার্নাল লাইন')}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">{L('Line', 'লাইন')}</th>
              <th scope="col" className="text-left">{L('Account', 'হিসাব')}</th>
              <th scope="col" className="text-left">{L('Analysis / memo', 'বিশ্লেষণ / মেমো')}</th>
              <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
              <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
            </tr>
          </thead>
          <tbody>
            {journal.lines.map((line) => (
              <tr key={line.id}>
                <td className="align-top ql-num text-ql-ink-muted">{line.lineNo}</td>
                <td className="align-top">
                  <span className="ql-num font-medium text-ql-ink-muted">{line.accountCode}</span>
                  <span className="ml-2 font-medium text-ql-ink">{line.accountNameEn}</span>
                </td>
                <td className="align-top text-ql-ink-muted">
                  {[line.partyName, line.partyReference, line.costCenter, line.projectCode, line.memo].filter(Boolean).join(' · ') || '—'}
                </td>
                <td className="align-top text-right ql-num font-medium">{line.debitBdt === '0.00' ? '—' : line.debitBdt}</td>
                <td className="align-top text-right ql-num font-medium">{line.creditBdt === '0.00' ? '—' : line.creditBdt}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-ql-surface-muted/40">
              <th scope="row" colSpan={3} className="text-right text-[12px] font-semibold text-ql-ink-muted">{L('Totals', 'মোট')}</th>
              <td className="text-right ql-num font-semibold text-ql-ink">{poishaToBdtString(totalDebit)}</td>
              <td className="text-right ql-num font-semibold text-ql-ink">{poishaToBdtString(totalCredit)}</td>
            </tr>
            <tr>
              <td colSpan={5} className="border-t border-ql-border pt-2 text-[12px] text-ql-ink-muted">
                <strong className="text-ql-ink">{L('Amount in words:', 'কথায় পরিমাণ:')}</strong>{' '}
                {poishaToWords(totalDebit, locale)}
              </td>
            </tr>
          </tfoot>
        </table>
      </DataTableContainer>

      <InstitutionalVoucherModal
        open={printVoucherOpen}
        onClose={() => setPrintVoucherOpen(false)}
        locale={locale}
        voucher={{
          kind: 'JOURNAL_VOUCHER',
          voucherNo: journal.journalNumber ?? 'DRAFT',
          date: journal.postingDate,
          status: journal.status,
          narration: journal.narrationBn
            ? `${journal.narrationEn} (${journal.narrationBn})`
            : journal.narrationEn,
          metadata: [
            { labelEn: 'Accounting Period', labelBn: 'হিসাবকাল', value: journal.periodCode },
            { labelEn: 'Source Module', labelBn: 'উৎস মডিউল', value: sourceLabel(journal.sourceModule, locale) },
            {
              labelEn: 'Evidence Ref',
              labelBn: 'প্রমাণের রেফারেন্স',
              value: journal.attachmentReference ?? journal.sourceDocRef ?? '—',
            },
          ],
          glLines: journal.lines.map((line) => ({
            accountCode: line.accountCode,
            accountName:
              locale === 'bn-BD' && line.accountNameBn ? line.accountNameBn : line.accountNameEn,
            memo:
              [
                line.partyName,
                line.costCenter ? `CC:${line.costCenter}` : null,
                line.projectCode ? `PRJ:${line.projectCode}` : null,
                line.memo,
              ]
                .filter(Boolean)
                .join(' · ') || null,
            debitPoisha: line.debitPoisha,
            creditPoisha: line.creditPoisha,
          })),
          totalPoisha: totalDebit,
          preparedBy: journal.createdByName,
          checkedBy: journal.submittedByName ?? journal.approvedByName ?? null,
          approvedBy: journal.postedByName ?? journal.approvedByName ?? null,
        }}
      />

      <div className="mt-6">
        <h3 className="text-[15px] font-semibold text-ql-ink">{L('Audit trail', 'অডিট ট্রেইল')}</h3>
        {journal.auditTrail.length === 0 ? (
          <p className="mt-2 text-[13px] text-ql-ink-muted">{L('No audit events recorded.', 'কোনো অডিট ইভেন্ট নেই।')}</p>
        ) : (
          <ol className="mt-3 space-y-2">
            {journal.auditTrail.map((event) => (
              <li key={event.id} className="rounded-lg border border-ql-border bg-ql-surface-muted px-3 py-2 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ql-ink">{humanizeEnumLabel(event.action, locale)}</span>
                  <span className="text-ql-ink-subtle">{formatDateTime(event.createdAt, locale)}</span>
                </div>
                <div className="mt-0.5 text-ql-ink-muted">
                  {event.actorName ?? L('System', 'সিস্টেম')}
                  {event.reason ? ` · ${event.reason}` : ''}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <ConfirmDialog
        open={pendingConfirm !== null}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={executeConfirm}
        locale={locale}
        loading={busy !== null}
        tone={pendingConfirm === 'reverse' ? 'danger' : pendingConfirm === 'post' ? 'brand' : 'warning'}
        title={
          pendingConfirm === 'submit'
            ? L('Submit journal for approval?', 'অনুমোদনের জন্য জার্নাল জমা দেবেন?')
            : pendingConfirm === 'approve'
              ? L('Approve this journal?', 'এই জার্নালটি অনুমোদন করবেন?')
              : pendingConfirm === 'post'
                ? L('Post journal to ledger?', 'লেজারে জার্নাল পোস্ট করবেন?')
                : L('Create linked reversal?', 'লিংকড রিভার্সাল তৈরি করবেন?')
        }
        description={
          pendingConfirm === 'submit'
            ? L('Submit this journal for approval? Its content will be locked.', 'এই জার্নালটি অনুমোদনের জন্য জমা দেবেন? এর বিষয়বস্তু লক হবে।')
            : pendingConfirm === 'approve'
              ? L('Approve this journal? You must be a different user from the maker.', 'এই জার্নালটি অনুমোদন করবেন? আপনাকে প্রস্তুতকারকের থেকে ভিন্ন ব্যবহারকারী হতে হবে।')
              : pendingConfirm === 'post'
                ? L(
                    'Post this journal to the ledger? Posted journals cannot be edited or deleted; corrections require a linked reversal.',
                    'এই জার্নালটি লেজারে পোস্ট করবেন? পোস্ট করা জার্নাল সম্পাদনা বা মুছে ফেলা যাবে না; সংশোধনের জন্য লিংকড রিভার্সাল প্রয়োজন।',
                  )
                : L(
                    'Create a linked reversal? The original journal stays in the ledger and both entries will appear in reports. A reversal cannot be reversed.',
                    'একটি লিংকড রিভার্সাল তৈরি করবেন? মূল জার্নাল লেজারে থাকবে এবং উভয় এন্ট্রি রিপোর্টে দেখা যাবে। রিভার্সালকে আবার রিভার্স করা যাবে না।',
                  )
        }
        confirmLabel={
          pendingConfirm === 'submit'
            ? L('Submit', 'জমা দিন')
            : pendingConfirm === 'approve'
              ? L('Approve', 'অনুমোদন')
              : pendingConfirm === 'post'
                ? L('Post to ledger', 'লেজারে পোস্ট')
                : L('Post reversal', 'রিভার্সাল পোস্ট')
        }
      />
    </section>
  );
}

export default JournalDetail;
